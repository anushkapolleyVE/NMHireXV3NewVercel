import secrets
import json
import logging
import os
import random
import re
from datetime import datetime, timedelta
from decimal import Decimal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

import urllib.error
import urllib.parse
import urllib.request

from sqlalchemy import or_, select, func, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .config import settings
from .models import (
    Requisition,
    User,
    Job,
    Candidate,
    JobCandidate,
    CandidateContact,
    RecruiterUpdate,
    CandidateClaim,
    ClaimTransfer,
    ClaimTransferItem,
    ist_now,
)

WHATSAPP_STAGE_NUMBERS = [
    "919883236730",
    "919064148052",
    "919999999999",
    "919330609485",
]


IST_ZONE = ZoneInfo("Asia/Kolkata")

def _to_naive_ist(dt: datetime) -> datetime:
    """Normalize a datetime to naive IST (Asia/Kolkata) wall-clock time."""
    if dt.tzinfo is not None:
        return dt.astimezone(IST_ZONE).replace(tzinfo=None)
    return dt


def _record_outreach_history(db: Session, phone: str, candidate_name: str | None = None):
    """Safely record or update candidate outreach event in reset_phone_history table."""
    if not phone:
        return
    try:
        from .contact_history import record_phone_history
        record_phone_history(
            db=db,
            phone_input=str(phone).strip(),
            candidate_name=candidate_name,
            status="OUTREACHED",
            is_reset=False,
        )
    except Exception as exc:
        print(f"[OutreachHistory] Warning: Could not record outreach history for {phone}: {exc}")


# ============================================================
# QUERY & DASHBOARD FUNCTIONS
# ============================================================

def get_job_candidates(
    db: Session,
    job_id: UUID,
    limit: int = 50,
) -> list[dict]:
    rows = db.execute(
        select(JobCandidate, Candidate)
        .join(
            Candidate,
            Candidate.id == JobCandidate.candidate_id,
        )
        .where(
            JobCandidate.job_id == job_id,
        )
        .order_by(
            JobCandidate.created_at.desc(),
        )
        .limit(limit)
    ).all()

    results = []
    for jc, candidate in rows:
        results.append({
            "job_candidate_id": str(jc.id),
            "candidate_id": str(candidate.id),
            "user_name": candidate.name or "",
            "name": candidate.name or "",
            "email": candidate.email or "",
            "phone_no": candidate.phone or "",
            "phone": candidate.phone or "",
            "current_company": candidate.current_company or "",
            "company": candidate.current_company or "",
            "job_role": candidate.current_role or "",
            "role": candidate.current_role or "",
            "experience": (
                float(candidate.total_experience_years)
                if candidate.total_experience_years is not None
                else None 
            ),
            "requisition_id": jc.requisition_id or candidate.requisition_id or "",
            "status": jc.recruitment_status,
            "recruitment_status": jc.recruitment_status,
            "interview_scheduled_at": (
                jc.interview_scheduled_at.isoformat()
                if jc.interview_scheduled_at
                else None
            ),
            "interview_link": jc.interview_link,
            "registration_url": jc.registration_url,
            "created_at": jc.created_at.isoformat() if jc.created_at else None,
        })

    return results

def get_user_jobs(db: Session, user_id: UUID) -> list[dict]:
    jobs = db.scalars(select(Job).where(Job.created_by == user_id).order_by(Job.created_at.desc())).all()
    return [{"job_id": str(j.id), "id": str(j.id), "title": j.title, "description": j.description, "location": j.location, "work_mode": j.work_mode, "file_name": None, "status": j.status,
             "created_at": j.created_at.isoformat() if j.created_at else None} for j in jobs]


def get_user_job_candidates(db: Session, user_id: UUID, job_id: UUID) -> list[dict]:
    if not db.scalar(select(Job.id).where(Job.id == job_id, Job.created_by == user_id)):
        raise PermissionError("Job does not belong to current user")
    return get_job_candidates(db, job_id, limit=50)


# Dashboard table order: scheduled, interested, awaiting reply, not interested, failed.
DASHBOARD_STATUS_PRIORITY = {
    "INTERVIEW_SCHEDULED": 0,
    "INTERVIEW": 0,
    "INTERVIEW_COMPLETED": 0,
    "INTERESTED": 1,
    "INTERVIEW_LINK_SENT": 1,
    "CONTACTED": 2,
    "NOT_INTERESTED": 3,
}
DASHBOARD_LOWEST_PRIORITY = 4  # Failed or skipped
DASHBOARD_BOTTOM_DELIVERY = {"FAILED", "INVALID_PHONE"}


def _dashboard_priority(status: str, delivery_status: str) -> int:
    """Rank by recruitment status; only failed or invalid-number messages go to the bottom.

    'SENT' (no delivery receipt yet) and 'NOT_ATTEMPTED' rank by the candidate's status,
    so a scheduled or awaiting candidate is not buried among the failed ones.
    """
    if delivery_status in DASHBOARD_BOTTOM_DELIVERY:
        return DASHBOARD_LOWEST_PRIORITY
    return DASHBOARD_STATUS_PRIORITY.get(status, DASHBOARD_LOWEST_PRIORITY)


def _interview_sort_key(scheduled_at: datetime | None) -> tuple[int, float]:
    """Today's and upcoming interviews first (soonest on top), then past ones (most recent on top)."""
    if scheduled_at is None:
        return (2, 0.0)
    today = datetime.now(IST_ZONE).replace(hour=0, minute=0, second=0, microsecond=0, tzinfo=None)
    offset = (_to_naive_ist(scheduled_at) - today).total_seconds()
    return (0, offset) if offset >= 0 else (1, -offset)


def _row_requisition_id(jc: JobCandidate, job: Job | None, cand: Candidate) -> str | None:
    """Requisition ID for this row's job; the candidate's own value is last as it can come from another JD."""
    for value in (jc.requisition_id, job.requisition_id if job else None, cand.requisition_id):
        if value and value.strip():
            return value.strip()
    return None


def _recorded_outreach_filter():
    return or_(
        CandidateContact.message.startswith("Shortlisting template sent:"),
        CandidateContact.message.startswith("Failed to send template "),
        CandidateContact.message == "Hi",
        CandidateContact.message.startswith("Hi | Delivery failed:"),
    )


def _legacy_outreach_receipt_filter():
    return or_(
        CandidateContact.message.startswith("Failed: "),
        CandidateContact.message == "Candidate outreach invitation",
        CandidateContact.message.startswith("Candidate outreach invitation | Delivery failed:"),
    )


def _outreach_contact_filter():
    return (
        (CandidateContact.channel == "WHATSAPP")
        & (CandidateContact.message_type == "OUTBOUND")
        & or_(_recorded_outreach_filter(), _legacy_outreach_receipt_filter())
    )


def _outreach_attempts(db: Session, job_candidate_ids: list[UUID]) -> dict[UUID, list[str]]:
    if not job_candidate_ids:
        return {}
    attempts: dict[UUID, list[str]] = {}
    legacy_status: dict[UUID, str] = {}
    rows = db.execute(
        select(CandidateContact.job_candidate_id, CandidateContact.status, _recorded_outreach_filter())
        .where(
            CandidateContact.job_candidate_id.in_(job_candidate_ids),
            _outreach_contact_filter(),
        )
        .order_by(CandidateContact.created_at, CandidateContact.id)
    )
    for jc_id, status, recorded_send in rows:
        if not status:
            continue
        outcome = "DELIVERED" if status == "READ" else status
        if recorded_send:
            attempts.setdefault(jc_id, []).append(outcome)
        elif jc_id not in attempts:
            # Older receipts share a candidate reference and cannot identify individual sends.
            legacy_status[jc_id] = outcome

    for jc_id, status in legacy_status.items():
        attempts[jc_id] = [status, *attempts.get(jc_id, [])]
    return attempts


def _last_outreach_dates(db: Session, job_candidate_ids: list[UUID]) -> dict[UUID, datetime]:
    """When the latest outreach message went out for each candidate-job record (IST)."""
    if not job_candidate_ids:
        return {}
    rows = db.execute(
        select(
            CandidateContact.job_candidate_id,
            func.max(func.coalesce(CandidateContact.sent_at, CandidateContact.created_at)),
        )
        .where(
            CandidateContact.job_candidate_id.in_(job_candidate_ids),
            _outreach_contact_filter(),
        )
        .group_by(CandidateContact.job_candidate_id)
    )
    return {jc_id: sent for jc_id, sent in rows if sent}


def _template_delivery_status(attempts: list[str], recruitment_status: str | None) -> str:
    if attempts:
        return attempts[-1]
    if recruitment_status in {"SKIPPED", "INVALID_PHONE", "SKIPPED_INVALID_PHONE"}:
        return "INVALID_PHONE"
    return "FAILED" if recruitment_status == "FAILED" else "NOT_ATTEMPTED"


def has_failed_outreach_template(db: Session, job_candidate: JobCandidate) -> bool:
    attempts = _outreach_attempts(db, [job_candidate.id]).get(job_candidate.id, [])
    return _template_delivery_status(attempts, job_candidate.recruitment_status) == "FAILED"


RECRUITER_UPDATE_STATUS_MAX = 100
RECRUITER_UPDATE_NOTE_MAX = 1000


def _recruiter_update_histories(db: Session, job_candidate_ids: list[UUID]) -> dict[UUID, list[dict]]:
    """All recruiter updates per candidate-job record, newest first, with each recruiter's name."""
    if not job_candidate_ids:
        return {}
    rows = db.execute(
        select(
            RecruiterUpdate.job_candidate_id,
            RecruiterUpdate.user_id,
            RecruiterUpdate.status,
            RecruiterUpdate.note,
            RecruiterUpdate.created_at,
            User.name,
        )
        .outerjoin(User, User.id == RecruiterUpdate.user_id)
        .where(RecruiterUpdate.job_candidate_id.in_(job_candidate_ids))
        .order_by(RecruiterUpdate.created_at.desc(), RecruiterUpdate.id.desc())
    )
    histories: dict[UUID, list[dict]] = {}
    for row in rows:
        histories.setdefault(row.job_candidate_id, []).append(_recruiter_update_dict(row))
    return histories


def _recruiter_update_dict(row) -> dict:
    return {
        "status": row.status or "",
        "note": row.note or "",
        "updated_by": row.name or "Unknown recruiter",
        "updated_by_id": str(row.user_id) if row.user_id else None,
        "updated_at": row.created_at.strftime("%Y-%m-%dT%H:%M:%S") if row.created_at else None,
    }


def add_recruiter_update(db: Session, user: User, job_candidate_id: UUID, status: str, note: str) -> dict:
    """Save a recruiter's task update for one candidate-job record and return it."""
    status = (status or "").strip()
    note = (note or "").strip()
    if not status and not note:
        raise ValueError("Choose an update or write one")
    if len(status) > RECRUITER_UPDATE_STATUS_MAX:
        raise ValueError(f"Update must be at most {RECRUITER_UPDATE_STATUS_MAX} characters")
    if len(note) > RECRUITER_UPDATE_NOTE_MAX:
        raise ValueError(f"Note must be at most {RECRUITER_UPDATE_NOTE_MAX} characters")
    if not db.get(JobCandidate, job_candidate_id):
        raise LookupError("Candidate not found")

    update = RecruiterUpdate(
        job_candidate_id=job_candidate_id,
        user_id=user.id,
        status=status or None,
        note=note or None,
    )
    db.add(update)
    db.commit()
    db.refresh(update)
    return {
        "job_candidate_id": str(job_candidate_id),
        "status": update.status or "",
        "note": update.note or "",
        "updated_by": user.name,
        "updated_by_id": str(user.id),
        "updated_at": update.created_at.strftime("%Y-%m-%dT%H:%M:%S"),
    }


# A candidate can be claimed once they reply interested (and stays claimable after scheduling)
CLAIMABLE_STATUSES = ("INTERESTED", "INTERVIEW_LINK_SENT", "INTERVIEW_SCHEDULED", "INTERVIEW")
CLAIMABLE_LIST_LIMIT = 50
# Fresh "interested" replies ring an alert; scheduled ones only wait in the bell list
ALERT_STATUSES = ("INTERESTED", "INTERVIEW_LINK_SENT")
ALERT_WINDOW = timedelta(hours=6)
# Interested candidates who have not booked get one reminder every 24 hours for this many days
SCHEDULE_REMINDER_DAYS = 7
SCHEDULE_REMINDER_STATUSES = ("INTERESTED", "INTERVIEW_LINK_SENT")

# Stages before a candidate replies interested: any claim stored for them is from an earlier round
UNCLAIMED_STAGE_STATUSES = {"NEW", "CONTACTED", "FAILED", "SKIPPED", "INVALID_PHONE", "SKIPPED_INVALID_PHONE", "PENDING_OUTREACH", "SHORTLISTED"}


def _interest_times(db: Session, job_candidate_ids: list[UUID]) -> dict[UUID, datetime]:
    """When each candidate-job record last replied "interested" (their latest inbound INTERESTED message)."""
    if not job_candidate_ids:
        return {}
    rows = db.execute(
        select(CandidateContact.job_candidate_id, func.max(CandidateContact.created_at))
        .where(
            CandidateContact.job_candidate_id.in_(job_candidate_ids),
            CandidateContact.message_type == "INBOUND",
            CandidateContact.response_intent == "INTERESTED",
        )
        .group_by(CandidateContact.job_candidate_id)
    ).all()
    return {job_candidate_id: _to_naive_ist(at) for job_candidate_id, at in rows if at}


def _claim_is_current(claim: CandidateClaim, interested_at: datetime | None) -> bool:
    """A claim covers the reply it was made for; a newer "interested" reply needs a new claim."""
    if interested_at is None or claim.claimed_at is None:
        return True
    return _to_naive_ist(claim.claimed_at) >= interested_at


def _claims_for(db: Session, job_candidate_ids: list[UUID]) -> dict[UUID, dict]:
    """Current claim per candidate-job record, with the claiming recruiter's name."""
    if not job_candidate_ids:
        return {}
    rows = db.execute(
        select(CandidateClaim, User.name)
        .outerjoin(User, User.id == CandidateClaim.user_id)
        .where(CandidateClaim.job_candidate_id.in_(job_candidate_ids))
    ).all()
    if not rows:
        return {}
    interest = _interest_times(db, [claim.job_candidate_id for claim, _ in rows])
    return {
        claim.job_candidate_id: _claim_dict(claim, name)
        for claim, name in rows
        if _claim_is_current(claim, interest.get(claim.job_candidate_id))
    }


def _claim_dict(claim: CandidateClaim, name: str | None) -> dict:
    return {
        "claimed_by": name or "Unknown recruiter",
        "claimed_by_id": str(claim.user_id) if claim.user_id else None,
        "claimed_at": claim.claimed_at.strftime("%Y-%m-%dT%H:%M:%S") if claim.claimed_at else None,
    }


def hidden_from_recruiter(db: Session, user: User) -> set[str]:
    """IDs of candidate-job records another recruiter has claimed; a recruiter must not see these.

    Admins see everyone.
    """
    if (user.role or "").upper() == "ADMIN":
        return set()
    rows = db.execute(
        select(CandidateClaim.job_candidate_id, JobCandidate.recruitment_status)
        .join(JobCandidate, JobCandidate.id == CandidateClaim.job_candidate_id)
    ).all()
    claims = _claims_for(db, [jc_id for jc_id, status in rows if status not in UNCLAIMED_STAGE_STATUSES])
    return {
        str(jc_id)
        for jc_id, claim in claims.items()
        if claim["claimed_by_id"] != str(user.id)
    }


class ClaimConflict(Exception):
    """The candidate was already claimed by another recruiter."""

    def __init__(self, claim: dict):
        super().__init__(f"Already claimed by {claim['claimed_by']}")
        self.claim = claim


def claim_candidate(db: Session, user: User, job_candidate_id: UUID) -> dict:
    """Claim an interested candidate for this recruiter; first come first served."""
    jc = db.get(JobCandidate, job_candidate_id)
    if not jc:
        raise LookupError("Candidate not found")
    existing = _claims_for(db, [job_candidate_id]).get(job_candidate_id)
    if existing:
        if existing["claimed_by_id"] == str(user.id):
            return {"job_candidate_id": str(job_candidate_id), **existing}
        raise ClaimConflict(existing)
    if jc.recruitment_status not in CLAIMABLE_STATUSES:
        raise ValueError("Only candidates who replied interested can be claimed")

    stale = db.scalar(select(CandidateClaim).where(CandidateClaim.job_candidate_id == job_candidate_id))
    if stale:
        # Claimed for an earlier reply: take it over, unless another recruiter does so at the same moment
        result = db.execute(
            update(CandidateClaim)
            .where(CandidateClaim.id == stale.id, CandidateClaim.claimed_at == stale.claimed_at)
            .values(user_id=user.id, claimed_at=ist_now())
        )
        db.commit()
        if result.rowcount == 0:
            raise ClaimConflict(_claims_for(db, [job_candidate_id])[job_candidate_id])
        db.refresh(stale)
        return {"job_candidate_id": str(job_candidate_id), **_claim_dict(stale, user.name)}

    claim = CandidateClaim(job_candidate_id=job_candidate_id, user_id=user.id)
    db.add(claim)
    try:
        db.commit()
    except IntegrityError:
        # Another recruiter claimed it at the same moment
        db.rollback()
        raise ClaimConflict(_claims_for(db, [job_candidate_id])[job_candidate_id])
    db.refresh(claim)
    return {"job_candidate_id": str(job_candidate_id), **_claim_dict(claim, user.name)}


def get_unclaimed_candidates(db: Session) -> dict:
    """Interested candidates without a current claim, newest reply first (polled for notifications)."""
    rows = db.execute(
        select(JobCandidate, Candidate, Job)
        .join(Candidate, Candidate.id == JobCandidate.candidate_id)
        .join(Job, Job.id == JobCandidate.job_id)
        .where(JobCandidate.recruitment_status.in_(CLAIMABLE_STATUSES))
    ).all()
    ids = [jc.id for jc, _, _ in rows]
    claims = _claims_for(db, ids)
    interest = _interest_times(db, ids)
    alert_since = ist_now() - ALERT_WINDOW

    waiting = []
    for jc, cand, job in rows:
        if jc.id in claims:
            continue
        interested_at = interest.get(jc.id) or (_to_naive_ist(jc.updated_at) if jc.updated_at else None)
        interested_str = interested_at.strftime("%Y-%m-%dT%H:%M:%S") if interested_at else None
        waiting.append((interested_at or datetime.min, {
            "job_candidate_id": str(jc.id),
            "name": cand.name or "Unnamed",
            "role": cand.current_role or job.title or "Position",
            "requisition_id": _row_requisition_id(jc, job, cand),
            "phone": cand.phone or "",
            "status": jc.recruitment_status,
            "interview_scheduled_at": (
                _to_naive_ist(jc.interview_scheduled_at).strftime("%Y-%m-%dT%H:%M:%S")
                if jc.interview_scheduled_at else None
            ),
            "updated_at": interested_str,
            # One alert per "interested" reply: a later reply from the same candidate alerts again
            "alert_key": f"{jc.id}:{interested_str}",
            "alert": jc.recruitment_status in ALERT_STATUSES
            and interested_at is not None
            and interested_at >= alert_since,
        }))
    waiting.sort(key=lambda item: item[0], reverse=True)
    return {"total": len(waiting), "candidates": [row for _, row in waiting[:CLAIMABLE_LIST_LIMIT]]}


# ============================================================
# CLAIM TRANSFER (admin moves claimed candidates to another recruiter)
# ============================================================
NO_REQUISITION = "No requisition ID"
RECENT_TRANSFERS_LIMIT = 50


def _fmt_time(value: datetime | None) -> str | None:
    return _to_naive_ist(value).strftime("%Y-%m-%dT%H:%M:%S") if value else None


def _is_recruiter(user: User | None) -> bool:
    return bool(user) and (user.role or "").upper() == "RECRUITER"


def list_claim_recruiters(db: Session) -> list[dict]:
    """Active recruiter accounts, for the admin's "from" and "to" pickers."""
    users = db.scalars(
        select(User)
        .where(func.upper(User.role) == "RECRUITER", User.is_active.is_(True), User.status != "SUSPENDED")
        .order_by(func.lower(User.name))
    ).all()
    return [{"id": str(u.id), "name": u.name, "email": u.email} for u in users]


def _held_claims(db: Session, user_id: UUID) -> list[tuple[CandidateClaim, JobCandidate, Candidate, Job]]:
    """Claims this recruiter currently holds, the same ones that hide the candidates from others."""
    rows = db.execute(
        select(CandidateClaim, JobCandidate, Candidate, Job)
        .join(JobCandidate, JobCandidate.id == CandidateClaim.job_candidate_id)
        .join(Candidate, Candidate.id == JobCandidate.candidate_id)
        .join(Job, Job.id == JobCandidate.job_id)
        .where(CandidateClaim.user_id == user_id)
    ).all()
    rows = [row for row in rows if row[1].recruitment_status not in UNCLAIMED_STAGE_STATUSES]
    current = _claims_for(db, [claim.job_candidate_id for claim, _, _, _ in rows])
    return [row for row in rows if row[0].job_candidate_id in current]


def get_recruiter_claims(db: Session, user_id: UUID) -> dict:
    """A recruiter's current claims, grouped by requisition ID, for the admin's transfer modal."""
    if not _is_recruiter(db.get(User, user_id)):
        raise LookupError("Recruiter not found")
    groups: dict[str, list[dict]] = {}
    for claim, jc, cand, job in _held_claims(db, user_id):
        req = _row_requisition_id(jc, job, cand) or NO_REQUISITION
        groups.setdefault(req, []).append({
            "job_candidate_id": str(jc.id),
            "name": cand.name or "Unnamed",
            "phone": cand.phone or "",
            "role": cand.current_role or job.title or "Position",
            "status": jc.recruitment_status,
            "claimed_at": _fmt_time(claim.claimed_at),
        })
    requisitions = [
        {
            "requisition_id": req,
            "claimed": len(items),
            "candidates": sorted(items, key=lambda item: (item["name"] or "").lower()),
        }
        for req, items in groups.items()
    ]
    # Requisitions without an ID go last; the rest in natural order (1168 before 1307)
    requisitions.sort(key=lambda r: (r["requisition_id"] == NO_REQUISITION, len(r["requisition_id"]), r["requisition_id"]))
    return {"total": sum(r["claimed"] for r in requisitions), "requisitions": requisitions}


class TransferConflict(Exception):
    """Some claims changed hands while the admin was transferring them."""


def transfer_claims(
    db: Session, admin: User, from_user_id: UUID, to_user_id: UUID, job_candidate_ids: list[UUID],
) -> dict:
    """Move the chosen claims of one recruiter to another, all or nothing, and log the transfer.

    Only claims the "from" recruiter currently holds move. `claimed_at` is kept, so the claim
    still covers the reply it was made for and the candidate does not show up as unclaimed again.
    """
    if from_user_id == to_user_id:
        raise ValueError("Pick a different recruiter to transfer to")
    ids = list(dict.fromkeys(job_candidate_ids))
    if not ids:
        raise ValueError("Select at least one candidate to transfer")
    from_user = db.get(User, from_user_id)
    to_user = db.get(User, to_user_id)
    if not _is_recruiter(from_user):
        raise LookupError("Recruiter to transfer from not found")
    if not _is_recruiter(to_user) or not to_user.is_active or to_user.status == "SUSPENDED":
        raise LookupError("Recruiter to transfer to not found or not active")

    held = {claim.job_candidate_id: (claim, jc, cand, job) for claim, jc, cand, job in _held_claims(db, from_user_id)}
    chosen = [held[jc_id] for jc_id in ids if jc_id in held]
    skipped = [str(jc_id) for jc_id in ids if jc_id not in held]
    if not chosen:
        raise ValueError(f"None of the selected candidates are claimed by {from_user.name} any more")

    claim_ids = [claim.id for claim, _, _, _ in chosen]
    result = db.execute(
        update(CandidateClaim)
        .where(CandidateClaim.id.in_(claim_ids), CandidateClaim.user_id == from_user_id)
        .values(user_id=to_user_id)
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != len(claim_ids):
        db.rollback()
        raise TransferConflict("Some of these claims changed while you were transferring. Refresh and try again.")

    transfer = ClaimTransfer(
        admin_id=admin.id, from_user_id=from_user_id, to_user_id=to_user_id, candidate_count=len(chosen),
    )
    db.add(transfer)
    db.flush()
    db.add_all([
        ClaimTransferItem(
            transfer_id=transfer.id,
            job_candidate_id=jc.id,
            requisition_id=_row_requisition_id(jc, job, cand),
            candidate_name=cand.name,
            previous_claimed_at=claim.claimed_at,
        )
        for claim, jc, cand, job in chosen
    ])
    db.commit()
    return {
        "transfer_id": str(transfer.id),
        "transferred": len(chosen),
        "requisitions": len({_row_requisition_id(jc, job, cand) for _, jc, cand, job in chosen}),
        "to": to_user.name,
        "skipped": skipped,
    }


def _transfer_items(db: Session, transfer_ids: list[UUID]) -> dict[UUID, list[dict]]:
    """Candidates moved in each transfer, with their current details where the record still exists."""
    if not transfer_ids:
        return {}
    rows = db.execute(
        select(ClaimTransferItem, JobCandidate, Candidate, Job)
        .outerjoin(JobCandidate, JobCandidate.id == ClaimTransferItem.job_candidate_id)
        .outerjoin(Candidate, Candidate.id == JobCandidate.candidate_id)
        .outerjoin(Job, Job.id == JobCandidate.job_id)
        .where(ClaimTransferItem.transfer_id.in_(transfer_ids))
    ).all()
    items: dict[UUID, list[dict]] = {}
    for item, jc, cand, job in rows:
        items.setdefault(item.transfer_id, []).append({
            "job_candidate_id": str(item.job_candidate_id) if item.job_candidate_id else None,
            "name": (cand.name if cand else None) or item.candidate_name or "Unnamed",
            "requisition_id": item.requisition_id,
            "role": (cand.current_role if cand else None) or (job.title if job else None) or "",
            "phone": (cand.phone if cand else None) or "",
            "status": jc.recruitment_status if jc else None,
        })
    for rows_for_transfer in items.values():
        rows_for_transfer.sort(key=lambda row: ((row["requisition_id"] or ""), (row["name"] or "").lower()))
    return items


def get_unseen_transfers(db: Session, user: User) -> list[dict]:
    """Transfers made to this recruiter that they haven't dismissed yet.

    Deliberately leaves out who held the claims before (and which admin moved them).
    """
    transfers = db.scalars(
        select(ClaimTransfer)
        .where(ClaimTransfer.to_user_id == user.id, ClaimTransfer.seen_at.is_(None))
        .order_by(ClaimTransfer.created_at.desc())
    ).all()
    items = _transfer_items(db, [t.id for t in transfers])
    return [
        {
            "id": str(t.id),
            "count": t.candidate_count,
            "created_at": _fmt_time(t.created_at),
            "candidates": items.get(t.id, []),
        }
        for t in transfers
    ]


def mark_transfer_seen(db: Session, user: User, transfer_id: UUID) -> dict:
    """The receiving recruiter dismissed the transfer notification."""
    result = db.execute(
        update(ClaimTransfer)
        .where(ClaimTransfer.id == transfer_id, ClaimTransfer.to_user_id == user.id)
        .values(seen_at=func.coalesce(ClaimTransfer.seen_at, ist_now()))
        .execution_options(synchronize_session=False)
    )
    db.commit()
    if result.rowcount == 0:
        raise LookupError("Transfer not found")
    return {"id": str(transfer_id), "seen": True}


def get_recent_transfers(db: Session, limit: int = RECENT_TRANSFERS_LIMIT) -> list[dict]:
    """Audit log for admins: latest transfers with who moved what from whom to whom."""
    transfers = db.scalars(
        select(ClaimTransfer).order_by(ClaimTransfer.created_at.desc()).limit(limit)
    ).all()
    user_ids = {uid for t in transfers for uid in (t.admin_id, t.from_user_id, t.to_user_id) if uid}
    names = dict(db.execute(select(User.id, User.name).where(User.id.in_(user_ids))).all()) if user_ids else {}
    items = _transfer_items(db, [t.id for t in transfers])
    return [
        {
            "id": str(t.id),
            "admin": names.get(t.admin_id, "Unknown admin"),
            "from": names.get(t.from_user_id, "Unknown recruiter"),
            "to": names.get(t.to_user_id, "Unknown recruiter"),
            "count": t.candidate_count,
            "created_at": _fmt_time(t.created_at),
            "seen_at": _fmt_time(t.seen_at),
            "candidates": items.get(t.id, []),
        }
        for t in transfers
    ]


def _api_result(
    status: str | None, http_status: int | None, error: str | None, attempted_at: datetime | None,
) -> dict | None:
    """Stored outcome of an external API call for the dashboard; None if no call was recorded."""
    if not status:
        return None
    return {
        "status": status,
        "http_status": http_status,
        "error": error,
        "attempted_at": attempted_at.strftime("%Y-%m-%dT%H:%M:%S") if attempted_at else None,
    }


# A retry still marked 'SENDING' after this long was interrupted (the send itself times out after 30s)
CTA_SENDING_TIMEOUT = timedelta(minutes=2)


def _cta_result(jc: JobCandidate) -> dict | None:
    """Outcome of the latest interview-link (CTA) send; an interrupted retry counts as failed."""
    result = _api_result(jc.cta_status, jc.cta_http_status, jc.cta_error, jc.cta_attempted_at)
    if (
        result
        and jc.cta_status == "SENDING"
        and (not jc.cta_attempted_at or jc.cta_attempted_at < ist_now() - CTA_SENDING_TIMEOUT)
    ):
        result["status"] = "FAILED"
        result["error"] = "The last retry did not finish"
    return result


def retry_cta_message(db: Session, job_candidate_id: UUID) -> dict:
    """Send the interview-link (CTA) message again after it failed, and store the new outcome.

    Only the CTA message is sent. Raises LookupError if the record does not exist and ValueError
    if there is nothing to retry (not interested any more, already sent, or being sent right now).
    """
    jc = db.get(JobCandidate, job_candidate_id)
    if not jc:
        raise LookupError("Candidate not found")
    if jc.recruitment_status not in SCHEDULE_REMINDER_STATUSES:
        raise ValueError("The interview link can only be sent again while the candidate is interested and has not booked")
    candidate = db.get(Candidate, jc.candidate_id)
    phone = candidate.phone if candidate else ""

    # ATOMIC CLAIM: if two people retry at the same moment, only one message goes out.
    # updated_at is kept as is: it decides which job an incoming reply is matched to.
    started_at = ist_now()
    claimed = db.execute(
        update(JobCandidate)
        .where(
            JobCandidate.id == job_candidate_id,
            JobCandidate.recruitment_status.in_(SCHEDULE_REMINDER_STATUSES),
            or_(
                JobCandidate.cta_status == "FAILED",
                (JobCandidate.cta_status == "SENDING")
                & (JobCandidate.cta_attempted_at < started_at - CTA_SENDING_TIMEOUT),
            ),
        )
        .values(
            cta_status="SENDING", cta_http_status=None, cta_error=None,
            cta_attempted_at=started_at, updated_at=JobCandidate.updated_at,
        )
        .execution_options(synchronize_session=False)
    ).rowcount
    db.commit()
    if not claimed:
        raise ValueError("The interview link was already sent, or is being sent right now")

    meta: dict = {}
    sent = _send_whatsapp_cta_message(raw_phone=phone, job_candidate_id=str(job_candidate_id), meta=meta)
    print(f"[CTA] Retry for {job_candidate_id}: sent = {sent}")

    # Skipped if a new "interested" reply stored its own CTA outcome meanwhile
    db.execute(
        update(JobCandidate)
        .where(
            JobCandidate.id == job_candidate_id,
            JobCandidate.cta_status == "SENDING",
            JobCandidate.cta_attempted_at == started_at,
        )
        .values(
            cta_status="SENT" if sent else "FAILED",
            cta_http_status=meta.get("http_status"),
            cta_error=None if sent else _api_error_text(meta.get("error")),
            cta_attempted_at=ist_now(),
            updated_at=JobCandidate.updated_at,
        )
        .execution_options(synchronize_session=False)
    )
    if sent:
        # Only from INTERESTED: the candidate may have booked or declined while this was sending
        db.execute(
            update(JobCandidate)
            .where(JobCandidate.id == job_candidate_id, JobCandidate.recruitment_status == "INTERESTED")
            .values(recruitment_status="INTERVIEW_LINK_SENT", updated_at=JobCandidate.updated_at)
            .execution_options(synchronize_session=False)
        )
        db.add(CandidateContact(
            job_candidate_id=job_candidate_id,
            channel="WHATSAPP",
            message_type="OUTBOUND",
            message="Interview scheduling link sent",
            provider="NMVE",
            status="SENT",
            sent_at=ist_now(),
        ))
    db.commit()
    db.expire_all()
    jc = db.get(JobCandidate, job_candidate_id)
    if not jc:
        raise LookupError("Candidate not found")
    return {
        "job_candidate_id": str(job_candidate_id),
        "sent": sent,
        "status": jc.recruitment_status,
        "cta_result": _cta_result(jc),
    }


def get_user_dashboard(db: Session, user_id: UUID) -> dict:
    user = db.get(User, user_id)
    if not user:
        raise ValueError("User not found")

    q = (
        select(JobCandidate, Candidate, Job)
        .join(Candidate, Candidate.id == JobCandidate.candidate_id)
        .join(Job, Job.id == JobCandidate.job_id)
    )

    all_jc = db.execute(q.order_by(JobCandidate.updated_at.desc(), JobCandidate.id)).all()
    attempts_by_candidate = _outreach_attempts(db, [jc.id for jc, _, _ in all_jc])
    recruiter_update_histories = _recruiter_update_histories(db, [jc.id for jc, _, _ in all_jc])
    outreach_dates = _last_outreach_dates(db, [jc.id for jc, _, _ in all_jc])
    claims = _claims_for(db, [jc.id for jc, _, _ in all_jc])

    # Imported jobs can share the same requisition ID. Keep the row with outreach
    # activity so its status, attempt history, and response link point to the same record.
    requisition_rows = {}
    for jc, cand, job in all_jc:
        requisition_id = _row_requisition_id(jc, job, cand)
        key = (cand.id, requisition_id.casefold() if requisition_id else job.id)
        attempts = attempts_by_candidate.get(jc.id, [])
        rank = (
            bool(attempts) or jc.recruitment_status == "FAILED",
            jc.interview_scheduled_at is not None,
        )
        previous = requisition_rows.get(key)
        if previous is None or rank > previous[0]:
            requisition_rows[key] = (rank, jc, cand, job, requisition_id)

    invites_sent = 0
    interested = 0
    meeting_scheduled = 0
    not_interested = 0
    awaiting = 0
    delivered_count = 0
    failed_count = 0
    skipped_count = 0

    prioritized = []

    for _, jc, cand, job, requisition_id in requisition_rows.values():
        status = jc.recruitment_status or "NEW"
        attempts = attempts_by_candidate.get(jc.id, [])
        if not attempts and status == "FAILED":
            attempts = ["FAILED"]
        delivery_status = _template_delivery_status(attempts, status)
        display_status = status
        has_outreach = bool(attempts) or status in {
            "CONTACTED",
            "INTERESTED",
            "INTERVIEW_LINK_SENT",
            "INTERVIEW_SCHEDULED",
            "INTERVIEW",
            "INTERVIEW_COMPLETED",
            "NOT_INTERESTED",
            "SKIPPED",
            "INVALID_PHONE",
            "SKIPPED_INVALID_PHONE",
            "FAILED",
        }

        if has_outreach:
            if delivery_status == "INVALID_PHONE":
                display_status = "SKIPPED"
                skipped_count += 1
            elif delivery_status == "FAILED":
                display_status = "FAILED"
                failed_count += 1
            elif delivery_status == "DELIVERED":
                delivered_count += 1

            if delivery_status in {"SENT", "DELIVERED", "FAILED"}:
                invites_sent += 1

            if status in {"INTERVIEW_SCHEDULED", "INTERVIEW", "INTERVIEW_COMPLETED"} or jc.interview_scheduled_at is not None:
                meeting_scheduled += 1
                interested += 1
            elif status in {"INTERESTED", "INTERVIEW_LINK_SENT"}:
                interested += 1
            elif status == "NOT_INTERESTED":
                not_interested += 1
            elif status == "CONTACTED":
                if delivery_status not in {"FAILED", "INVALID_PHONE"}:
                    awaiting += 1

        scheduled_str = (
            _to_naive_ist(jc.interview_scheduled_at).strftime("%Y-%m-%dT%H:%M:%S")
            if jc.interview_scheduled_at
            else None
        )
        priority = _dashboard_priority(status, delivery_status)
        is_scheduled_group = priority == DASHBOARD_STATUS_PRIORITY["INTERVIEW_SCHEDULED"]
        interview_key = _interview_sort_key(jc.interview_scheduled_at) if is_scheduled_group else (0, 0.0)
        prioritized.append(((priority, interview_key), {
            "id": str(cand.id),
            "job_candidate_id": str(jc.id),
            "job_id": str(job.id),
            "name": cand.name or "Unnamed",
            "role": jc.job_role or cand.current_role or job.title or "Position",
            "requisition_id": requisition_id,
            "phone": cand.phone or "",
            "email": cand.email or "",
            "status": display_status,
            "delivery_status": delivery_status,
            "outreach_attempts": attempts,
            "outreach_sent_at": (
                _to_naive_ist(outreach_dates[jc.id]).strftime("%Y-%m-%dT%H:%M:%S")
                if jc.id in outreach_dates
                else None
            ),
            "interview_scheduled_at": scheduled_str,
            "interview_link": jc.interview_link,
            "cv_link": jc.cv_link,
            "cta_result": _cta_result(jc),
            "gateway_result": _api_result(
                jc.add_candidate_status, jc.add_candidate_http_status,
                jc.add_candidate_error, jc.add_candidate_attempted_at,
            ),
            # Latest update kept separately so filters/exports keep working; history is newest first
            "recruiter_update": (recruiter_update_histories.get(jc.id) or [None])[0],
            "recruiter_update_history": recruiter_update_histories.get(jc.id, []),
            # A claim from before a reset or a fresh outreach is not shown
            "claim": claims.get(jc.id) if status not in UNCLAIMED_STAGE_STATUSES else None,
            "claimable": status in CLAIMABLE_STATUSES,
            "schedule_reminder_count": jc.schedule_reminder_count or 0,
            "schedule_reminder_limit": SCHEDULE_REMINDER_DAYS,
            "updated_at": jc.updated_at.isoformat() if jc.updated_at else None,
        }))

    # Scheduled rows are ordered by interview time; the stable sort keeps other groups newest-first
    prioritized.sort(key=lambda item: item[0])
    recent_candidates = [row for _, row in prioritized]

    return {
        "user_name": user.name,
        "metrics": {
            "invites_sent": invites_sent,
            "interested": interested,
            "meeting_scheduled": meeting_scheduled,
            "not_interested": not_interested,
            "awaiting": awaiting,
            "delivered": delivered_count,
            "failed": failed_count,
            "skipped": skipped_count,
            "invalid_phone": skipped_count,
            "total_outreach": delivered_count + failed_count + skipped_count,
            "delivery_rate": (
                round((delivered_count / (delivered_count + failed_count + skipped_count)) * 100)
                if (delivered_count + failed_count + skipped_count) > 0
                else 100
            ),
            "active_jobs": invites_sent,
            "candidates_screened": invites_sent,
            "strong_matches": interested,
            "whatsapp_outreach": invites_sent,
        },
        "recent_candidates": recent_candidates,
        "pipeline": recent_candidates,
    }

def _clean_whatsapp_phone(raw_phone: str | None) -> str:
    if not raw_phone:
        return ""

    clean_phone = "".join(filter(str.isdigit, str(raw_phone)))
    if clean_phone.startswith("0"):
        clean_phone = clean_phone.lstrip("0")
    if clean_phone.startswith("91"):
        if len(clean_phone) == 12 and clean_phone[2] in "6789":
            return clean_phone
        return ""
    if len(clean_phone) == 10 and clean_phone[0] in "6789":
        return "91" + clean_phone
    return ""


def _whatsapp_headers() -> dict:
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
    }
    api_key = (
        getattr(settings, "WHATSAPP_MESSAGE_API_KEY", "")
        or getattr(settings, "WHATSAPP_API_KEY", "")
        or os.getenv("WHATSAPP_MESSAGE_API_KEY", "")
        or os.getenv("WHATSAPP_API_KEY", "")
    )
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
        headers["api-key"] = api_key

    return headers


def _extract_provider_message_id(response_body: str | dict | None) -> str | None:
    if isinstance(response_body, dict):
        for key in (
            "messageId",
            "message_id",
            "externalMessageId",
            "external_message_id",
            "id",
        ):
            value = response_body.get(key)
            if value:
                return str(value)

        for nested_key in ("data", "result", "message"):
            nested = response_body.get(nested_key)
            if isinstance(nested, dict):
                nested_id = _extract_provider_message_id(nested)
                if nested_id:
                    return nested_id

    return None

API_ERROR_MAX = 1000


def _api_error_text(error: object) -> str | None:
    """Short, readable error text to store: HTML error pages are reduced to their text."""
    text = str(error or "").replace("\x00", "")
    if re.search(r"<html|<!doctype", text, re.IGNORECASE):
        text = re.sub(r"<[^>]*>", " ", text)
    return " ".join(text.split())[:API_ERROR_MAX] or None


def record_add_candidate_result(
    db: Session,
    job_candidate: JobCandidate,
    http_status: int | None,
    response: dict | None = None,
    error: Exception | None = None,
) -> None:
    """Store the outcome of a gateway add-candidate call on the candidate-job record.

    Never raises: failing to store the outcome must not stop the interview from being booked.
    """
    try:
        if error is not None:
            status = "FAILED"
            detail = _api_error_text(error) or type(error).__name__
        elif response and response.get("registrationUrl"):
            status, detail = "SUCCESS", None
        else:
            status = "NO_LINK"
            detail = _api_error_text(f"No registrationUrl in response: {json.dumps(response, default=str)}")
        job_candidate.add_candidate_status = status
        job_candidate.add_candidate_http_status = http_status
        job_candidate.add_candidate_error = detail
        job_candidate.add_candidate_attempted_at = datetime.now(IST_ZONE).replace(tzinfo=None)
        db.commit()
    except Exception as exc:
        db.rollback()
        print(f"[Gateway] Could not store add-candidate result: {exc}")


def _send_whatsapp_payload(
    payload: dict,
    meta: dict | None = None,
) -> tuple[bool, dict | None, str | None]:
    """Send a payload to the WhatsApp API.

    If `meta` is given it receives `http_status` (unset when there was no response) and,
    on failure, `error`.
    """
    meta = {} if meta is None else meta
    base_url = getattr(
        settings,
        "WHATSAPP_BASE_URL",
        "https://nmve.io/whatsapp/api/integrations/whatsapp/template-messages",
    )
    if payload.get("type") == "text" or "templateName" not in payload:
        url = base_url.replace("/template-messages", "/messages")
    else:
        url = base_url
    api_key = (
        getattr(settings, "WHATSAPP_MESSAGE_API_KEY", "")
        or getattr(settings, "WHATSAPP_API_KEY", "")
        or os.getenv("WHATSAPP_MESSAGE_API_KEY", "")
        or os.getenv("WHATSAPP_API_KEY", "")
    )
    if not api_key:
        print(
            "WHATSAPP_MESSAGE_API_KEY (or WHATSAPP_API_KEY) is not configured for sending messages."
        )
        meta["error"] = "WhatsApp API key is not configured"
        return False, None, None

    # --------------------------------------------------
    # WHATSAPP TEST MODE SAFETY OVERRIDE
    # --------------------------------------------------
    if getattr(
        settings,
        "WHATSAPP_TEST_MODE",
        False,
    ):
        test_number = getattr(
            settings,
            "WHATSAPP_TEST_NUMBER",
            "",
        )    
        if not test_number:
            print(
                "WHATSAPP TEST MODE is enabled but "
                "WHATSAPP_TEST_NUMBER is missing. "
                "BLOCKING WhatsApp send."
            )
            meta["error"] = "Test mode is on but WHATSAPP_TEST_NUMBER is missing"
            return False, None, None

        test_phone = _clean_whatsapp_phone(
            test_number
        )

        if not test_phone:
            print(
                "WHATSAPP_TEST_NUMBER is invalid. "
                "BLOCKING WhatsApp send."
            )
            meta["error"] = "Test mode is on but WHATSAPP_TEST_NUMBER is invalid"
            return False, None, None

        original_to = payload.get("to")
        payload["to"] = test_phone
        print(
            f"WHATSAPP TEST MODE: "
            f"{original_to} -> {test_phone}"
        )

    # --------------------------------------------------
    # SEND PAYLOAD
    # -----------------------------------------------    
    data = json.dumps(payload).encode(
        "utf-8"   
    )
    headers = _whatsapp_headers()
    print(f"[WhatsApp] Sending to {payload.get('to')} using messaging key: {api_key[:14]}... on {url}")
    request = urllib.request.Request(
        url,
        data=data,
        headers=headers,
        method="POST",
    )

    try:
        with urllib.request.urlopen(
            request,
            timeout=30,
        ) as response:
            meta["http_status"] = response.status
            body = response.read().decode(
                "utf-8",
                errors="replace",
            )
            print(
                f"WhatsApp API response status: "
                f"{response.status}"
            )
            parsed = None
            if body.strip():
                try:
                    parsed = json.loads(body)
                except json.JSONDecodeError:
                    parsed = {
                        "raw_response": body
                    }
            return (
                True,
                parsed,
                _extract_provider_message_id(
                    parsed
                ),
            )
    except urllib.error.HTTPError as http_err:
        try:
            error_body = (
                http_err.read()
                .decode(
                    "utf-8",
                    errors="replace",
                )
            )
        except Exception:
            error_body = str(
                http_err
            )
        print(
            f"WhatsApp API HTTP Error: "
            f"{http_err.code}"
        )

        print(
            f"Error Details: "
            f"{error_body}"
        )
        meta["http_status"] = http_err.code
        meta["error"] = error_body or str(http_err)
        return False, None, None
    except Exception as error:

        print(
            f"WhatsApp API Error: "
            f"{error}"
        )
        meta["error"] = str(error) or type(error).__name__

        return False, None, None

def _record_failed_outreach(
    db: Session, job_candidate: JobCandidate, attempt_id: UUID, template_name: str,
    error: dict | str | None,
) -> None:
    db.add(CandidateContact(
        id=attempt_id,
        job_candidate_id=job_candidate.id,
        channel="WHATSAPP",
        message_type="OUTBOUND",
        message=f"Failed to send template {template_name}: {error}",
        provider="NMVE",
        status="FAILED",
        sent_at=datetime.now(IST_ZONE).replace(tzinfo=None),
    ))
    job_candidate.recruitment_status = "FAILED"
    db.commit()


def _send_whatsapp_to_candidate(
    db: Session,
    job_id: UUID,
    candidate_id: UUID,
    target_phone: str | None = None,
):
    print(
        f"--- Attempting WhatsApp Integration for candidate "
        f"{candidate_id} ---"
    )
    try:
        candidate = db.query(Candidate).filter(
            Candidate.id == candidate_id
        ).first()
        if not candidate:
            print(
                "Candidate not found in DB."
            )
            return False

        job_candidate = db.scalar(
            select(JobCandidate).where(
                JobCandidate.job_id == job_id,
                JobCandidate.candidate_id == candidate_id,
            )
        )
        if not job_candidate:
            print(
                "JobCandidate not found."
            )
            return False

        raw_phone = target_phone
        if not raw_phone:
            raw_phone = random.choice(WHATSAPP_STAGE_NUMBERS) if WHATSAPP_STAGE_NUMBERS else candidate.phone
        clean_phone = _clean_whatsapp_phone(raw_phone)

        # --------------------------------------------------
        # CONFIGURATION
        # --------------------------------------------------

        callback_url = getattr(
            settings,
            "WHATSAPP_CALLBACK_URL",
            "https://nmhirexv3.onrender.com/api/webhooks/whatsapp",
        )

        template_name = getattr(
            settings,
            "WHATSAPP_TEMPLATE_NAME",
            "hello_world",
        )

        template_language = getattr(
            settings,
            "WHATSAPP_TEMPLATE_LANGUAGE",
            "en_US",
        )

        attempt_id = uuid4()
        reference_id = f"NMHireX-{job_candidate.id}:{attempt_id}"
        db.refresh(job_candidate, with_for_update=True)

        # --------------------------------------------------
        # WHATSAPP PAYLOAD
        # --------------------------------------------------

        job = db.get(Job, job_id)
        job_title = (job.title if job else None) or "the position"
        company_name = getattr(settings, "WHATSAPP_COMPANY_NAME", "the company")
        payload = {
            "to": clean_phone,
            "templateName": template_name,
            "bodyParams": [
                candidate.name or "Candidate",
                job_title,
                company_name,
                company_name,
            ],
            "languageCode": template_language,
            "referenceId": reference_id,
            "callbackUrl": callback_url,
        }

        print(
            f"Sending WhatsApp payload to "
            f"{clean_phone}..."
        )
        success, response_body, provider_message_id = (
            _send_whatsapp_payload(payload)
            if clean_phone or getattr(settings, "WHATSAPP_TEST_MODE", False)
            else (False, "Invalid phone number", None)
        )

        if not success:
            _record_failed_outreach(db, job_candidate, attempt_id, template_name, response_body)
            return False

        # --------------------------------------------------
        # SAVE OUTBOUND MESSAGE
        # --------------------------------------------------
        contact = CandidateContact(
            id=attempt_id,
            job_candidate_id=job_candidate.id,
            channel="WHATSAPP",
            message_type="OUTBOUND",
            message="Hi",
            provider="NMVE",
            external_message_id=provider_message_id,
            status="SENT",
            sent_at=datetime.now(ZoneInfo("Asia/Kolkata")).replace(tzinfo=None),
        )
        db.add(contact)

        # --------------------------------------------------
        # UPDATE RECRUITMENT STATUS
        # --------------------------------------------------

        if job_candidate.recruitment_status in {
            None,
            "NEW",
            "SHORTLISTED",
            "FAILED",
        }:
            job_candidate.recruitment_status = (
                "CONTACTED"
            )
        db.commit()
        _record_outreach_history(db, phone=candidate.phone if candidate else "", candidate_name=candidate.name if candidate else None)

        print(
            "WhatsApp message saved to "
            "candidate_contacts."
        )

        return True
    except Exception as error:
        db.rollback()
        print(
            f"Error in WhatsApp integration: "
            f"{error}"
        )

        return False


def _send_whatsapp_text_message(
    raw_phone: str,
    text_message: str,
    meta: dict | None = None,
):
    meta = {} if meta is None else meta
    try:

        clean_phone = _clean_whatsapp_phone(
            raw_phone
        )

        if not clean_phone:
            print(
                "No valid phone number supplied."
            )
            meta["error"] = "No valid phone number"
            return False

        payload = {
            "to": clean_phone,
            "type": "text",
            "text": {
                "body": text_message,
                "preview_url": True,
            },
        }

        success, _, _ = _send_whatsapp_payload(
            payload,
            meta=meta,
        )

        if success:
            print(
                f"WhatsApp text message sent to "
                f"{clean_phone}."
            )

        return success

    except Exception as error:

        print(
            f"Error sending WhatsApp text: "
            f"{error}"
        )
        meta["error"] = str(error) or type(error).__name__

        return False


def _send_whatsapp_cta_message(
    raw_phone: str,
    job_candidate_id: str,
    meta: dict | None = None,
):
    clean_phone = _clean_whatsapp_phone(
        raw_phone
    )

    if not clean_phone:
        print(
            "No valid phone number supplied."
        )
        if meta is not None:
            meta["error"] = "No valid phone number"
        return False

    frontend_url = getattr(
        settings,
        "FRONTEND_URL",
        "https://nmhirexv3.vestaging.in",
    ).rstrip("/")

    if not frontend_url or "localhost" in frontend_url or "127.0.0.1" in frontend_url:
        frontend_url = "https://nmhirexv3.vestaging.in"
    scheduling_link = (
        f"{frontend_url}/schedule/{job_candidate_id}"
    )

    text_message = (
        "Great news! 🎉 We'd love to move forward with your application.\n\n"
        "Please select your preferred date and time for the interview using the link below:\n\n"
        f"{scheduling_link}\n\n"
        "We look forward to connecting with you! 😊"
    )
    return _send_whatsapp_text_message(
        clean_phone,
        text_message,
        meta=meta,
    )


def _send_schedule_reminder_message(
    raw_phone: str,
    job_candidate_id: str,
):
    """Remind an interested candidate to pick an interview slot (same link as the CTA message)."""
    frontend_url = (getattr(settings, "FRONTEND_URL", "") or "").rstrip("/")
    if not frontend_url or "localhost" in frontend_url or "127.0.0.1" in frontend_url:
        frontend_url = "https://nmhirexv3.vestaging.in"
    return _send_whatsapp_text_message(
        raw_phone,
        "Hi! Just a friendly reminder that you haven't picked your interview slot yet. 😊\n\n"
        "Please select your preferred date and time using the link below:\n\n"
        f"{frontend_url}/schedule/{job_candidate_id}",
    )


CONTACTED_RECRUITMENT_STATUSES = {
    "CONTACTED",
    "INTERESTED",
    "INTERVIEW_LINK_SENT",
    "INTERVIEW_SCHEDULED",
    "INTERVIEW",
    "INTERVIEW_COMPLETED",
    "COMPLETED",
    "NOT_INTERESTED",
    "SKIPPED",
    "INVALID_PHONE",
    "SKIPPED_INVALID_PHONE",
    "FAILED",
}


def _phone_lookup_variants(
    raw_phone: str | None = None,
    clean_phone: str | None = None,
) -> list[str]:
    variants: list[str] = []
    seen: set[str] = set()
    def _add(val: str | None) -> None:
        s = (val or "").strip()
        if s and s not in seen:
            seen.add(s)
            variants.append(s)

    _add(clean_phone)
    _add(raw_phone)
    if clean_phone and clean_phone.startswith("91") and len(clean_phone) == 12:
        local_10 = clean_phone[2:]
        _add(local_10)
        _add(f"+{clean_phone}")
        _add(f"+91 {local_10}")

    if raw_phone:
        digits = "".join(filter(str.isdigit, str(raw_phone)))
        _add(digits)

    return variants

def _find_matching_candidates(#
    db: Session,
    raw_phone: str | None = None,
    clean_phone: str | None = None,
    email: str | None = None,
) -> list[Candidate]:
    phone_variants = _phone_lookup_variants(raw_phone, clean_phone)
    clean_email = email.strip().lower() if email and email.strip() else None
    conditions = []
    if phone_variants:
        conditions.append(Candidate.phone.in_(phone_variants))
    if clean_email:
        conditions.append(func.lower(func.trim(Candidate.email)) == clean_email)
    if not conditions:
        return []
    matches = list(db.scalars(select(Candidate).where(or_(*conditions))).all())
    if len(matches) <= 1 or not phone_variants:
        return matches
    phone_set = set(phone_variants)
    matches.sort(key=lambda c: 0 if (c.phone or "").strip() in phone_set else 1)
    return matches


def _candidates_have_contact_history(
    db: Session,
    candidate_ids: list[UUID],
    retry_job_candidate_id: UUID | None = None,
) -> bool:
    if not candidate_ids:
        return False

    has_contact_row = db.scalar(
        select(CandidateContact.id)
        .join(JobCandidate, JobCandidate.id == CandidateContact.job_candidate_id)
        .where(JobCandidate.candidate_id.in_(candidate_ids))
        .where(
            or_(JobCandidate.id != retry_job_candidate_id, ~_outreach_contact_filter())
            if retry_job_candidate_id else True
        )
        .limit(1)
    ) is not None
    if has_contact_row:
        return True

    has_contacted_status = db.scalar(
        select(JobCandidate.id)
        .where(
            JobCandidate.candidate_id.in_(candidate_ids),
            JobCandidate.id != retry_job_candidate_id if retry_job_candidate_id else True,
            func.upper(func.trim(JobCandidate.recruitment_status)).in_(
                CONTACTED_RECRUITMENT_STATUSES
            ),
        )
        .limit(1)
    ) is not None
    return has_contacted_status


def _candidate_has_contact_history(
    db: Session,
    candidate_id: UUID,
    retry_job_candidate_id: UUID | None = None,
) -> bool:
    candidate = db.get(Candidate, candidate_id)
    if not candidate:
        return False

    clean_phone = _clean_whatsapp_phone(candidate.phone)
    matching_candidates = _find_matching_candidates(
        db,
        raw_phone=candidate.phone,
        clean_phone=clean_phone,
        email=candidate.email,
    )
    candidate_ids = list({candidate.id, *(c.id for c in matching_candidates)})
    return _candidates_have_contact_history(db, candidate_ids, retry_job_candidate_id)


def _record_invalid_phone_contact(
    db: Session,
    job_candidate: JobCandidate,
) -> None:
    """Mark a JobCandidate as SKIPPED and log an INVALID_PHONE contact attempt in DB."""
    job_candidate.recruitment_status = "SKIPPED"
    db.add(
        CandidateContact(
            job_candidate_id=job_candidate.id,
            channel="WHATSAPP",
            message_type="OUTBOUND",
            message="Skipped: Invalid phone number (<10 digits or incomplete)",
            provider="NMVE",
            status="INVALID_PHONE",
            sent_at=datetime.now(ZoneInfo("Asia/Kolkata")).replace(tzinfo=None),
        )
    )
    db.commit()



def _upsert_candidate(
    db: Session,
    existing: Candidate | None,
    *,
    name: str,
    phone: str,
    role: str,
    email: str = "",
    company: str = "",
    parsed_exp: Decimal | None = None,
    requisition_id: str = "",
) -> Candidate:
    if existing is None:
        candidate = Candidate(
            name=name,
            phone=phone,
            current_role=role,
            email=email if email else None,
            current_company=company if company else None,
            total_experience_years=parsed_exp,
            requisition_id=requisition_id if requisition_id else None,
        )
        db.add(candidate)
        db.flush()
        return candidate

    if phone and not existing.phone:
        existing.phone = phone
    if email and not existing.email:
        existing.email = email
    if company and not existing.current_company:
        existing.current_company = company
    if role and not existing.current_role:
        existing.current_role = role
    if parsed_exp is not None and existing.total_experience_years is None:
        existing.total_experience_years = parsed_exp
    if requisition_id:
        existing.requisition_id = requisition_id
    db.flush()
    return existing


def _classify_whatsapp_response(message: str) -> str:
    text_value = (message or "").strip().lower()

    negative_patterns = [
        r"\bnot interested\b",
        r"\bno thanks\b",
        r"\bdo not want\b",
        r"\bdon't want\b",
        r"\bdecline\b",
        r"\bnot looking\b",
        r"\bno\b",    
    ]
    for pattern in negative_patterns:
        if re.search(pattern, text_value):
            return "NOT_INTERESTED"

    positive_patterns = [
        r"\byes\b",
        r"\binterested\b",
        r"\bsure\b",
        r"\bok\b",
        r"\bokay\b",
        r"\bproceed\b",
        r"\binterview\b",
        r"\bschedule\b",
    ]
    for pattern in positive_patterns:
        if re.search(pattern, text_value):
            return "INTERESTED"
    # if the reply doesn't belong to negative_patterns or positive_patterns the return unknown
    return "UNKNOWN"


def handle_whatsapp_webhook(
    db: Session,
    payload: dict,
) -> dict:
    def find_value(data, keys):
        if isinstance(data, dict):
            for key in keys:
                value = data.get(key)
                if isinstance(value, (str, int, float)) and str(value).strip():
                    return str(value).strip()
            for nested in data.values():
                if isinstance(nested, (dict, list)):
                    result = find_value(nested, keys)
                    if result:
                        return result
        elif isinstance(data, list):
            for nested in data:
                result = find_value(nested, keys)
                if result:
                    return result
        return None    

    phone = _clean_whatsapp_phone(
        find_value(
            payload,
            ["to", "from", "phone", "sender", "wa_id", "waId", "phoneNumber", "fromNumber", "recipient_id"],
        )    #extracts the text message from the payload
    )

    text_message = find_value(
        payload,
        [
            "text",
            "body",
            "messageText",
            "content",
            "button_text",
            "buttonText",
            "title",
            "button_payload",
            "buttonPayload",
            "selectedId",
        ],
    ) or ""
    #"" means that if find_value() returns None or another falsy value, use an empty string instead.
    #This extracts the reference ID associated with the WhatsApp message.
    reference_id = find_value(
        payload,
        ["referenceId", "reference_id", "reference"],
    )
    #This searches for the message ID assigned by NMVE or WhatsApp.
    provider_message_id = find_value(
        payload,
        ["messageId", "message_id", "externalMessageId", "external_message_id", "id"],
    )
    #Checks whether both the phone number and reference ID are missing.
    if not phone and not reference_id and text_message.strip():
        return {
            "status": "IGNORED",
            "reason": "Missing phone and reference ID",
        }

    if not text_message.strip():
        data = payload.get("data") if isinstance(payload.get("data"), dict) else payload
        event_id = payload.get("eventId")
        event_parts = event_id.split(":") if isinstance(event_id, str) else []
        status_event = len(event_parts) == 3 and event_parts[0].lower() == "status"
        status = str(
            data.get("status")
            or data.get("deliveryStatus")
            or data.get("messageStatus")
            or data.get("delivery_status")
            or payload.get("deliveryStatus")
            or payload.get("messageStatus")
            or ("failed" if data.get("errorCode") or data.get("errorMessage") or payload.get("errorCode") else None)
            or (event_parts[2] if status_event else "")
        ).strip().upper()
        if not status:
            return {"status": "IGNORED", "reason": "Empty message body or delivery status receipt"}

        # Event IDs and message IDs can differ. Only match on an actual message ID.
        receipt_message_id = find_value(
            payload, ["messageId", "message_id", "externalMessageId", "external_message_id"]
        ) or (event_parts[1] if status_event else None)
        if not receipt_message_id and provider_message_id and provider_message_id.startswith("wamid."):
            receipt_message_id = provider_message_id
        target_contact = None
        jc = None
        if reference_id and reference_id.startswith("NMHireX-"):
            jc_part, separator, attempt_part = reference_id[len("NMHireX-"):].partition(":")
            try:
                jc = db.get(JobCandidate, UUID(jc_part), with_for_update=True)
                if separator:
                    target_contact = db.get(CandidateContact, UUID(attempt_part))
            except ValueError:
                return {"status": "IGNORED", "reason": "Invalid outreach reference"}
            if not jc or (separator and (not target_contact or target_contact.job_candidate_id != jc.id)):
                return {"status": "IGNORED", "reason": "Unknown outreach attempt"}

        if not target_contact and receipt_message_id:
            query = select(CandidateContact).where(
                CandidateContact.external_message_id == receipt_message_id,
                CandidateContact.message_type == "OUTBOUND",
            )
            if jc:
                query = query.where(CandidateContact.job_candidate_id == jc.id)
            target_contact = db.scalar(query.order_by(CandidateContact.created_at.desc()).limit(1))

        if not target_contact and jc:
            latest_contact = db.scalar(
                select(CandidateContact)
                .where(CandidateContact.job_candidate_id == jc.id, _outreach_contact_filter())
                .order_by(CandidateContact.created_at.desc(), CandidateContact.id.desc())
                .limit(1)
            )
            if latest_contact:
                is_recorded_send = db.scalar(
                    select(_recorded_outreach_filter()).where(CandidateContact.id == latest_contact.id)
                )
                if is_recorded_send:
                    return {"status": "IGNORED", "reason": "Receipt could not be matched to the recorded send"}
                target_contact = latest_contact

        if not target_contact and not jc:
            return {"status": "IGNORED", "reason": "Unmatched delivery receipt"}

        is_failed = "FAIL" in status or "UNDELIVER" in status or data.get("errorCode") or payload.get("errorCode")
        now = datetime.now(IST_ZONE).replace(tzinfo=None)
        created = target_contact is None
        if created:
            target_contact = CandidateContact(
                job_candidate_id=jc.id,
                channel="WHATSAPP",
                message_type="OUTBOUND",
                message="Candidate outreach invitation",
                provider="NMVE",
                external_message_id=receipt_message_id,
                status="SENT",
                sent_at=now,
            )
            db.add(target_contact)
        else:
            if not jc:
                jc = db.get(JobCandidate, target_contact.job_candidate_id, with_for_update=True)
            db.refresh(target_contact)

        if is_failed:
            target_contact.status = "FAILED"
            reason = data.get("errorMessage") or data.get("error") or find_value(payload, ["errorMessage", "error", "error_message", "reason"]) or "Delivery failed"
            if target_contact.message:
                original = target_contact.message.split(" | Delivery failed:", 1)[0]
                target_contact.message = f"{original} | Delivery failed: {reason}"
        elif "DELIVER" in status:
            target_contact.status = "DELIVERED"
            target_contact.delivered_at = now
        elif "READ" in status:
            target_contact.status = "READ"
            target_contact.read_at = now
        elif "SENT" in status and target_contact.status not in {"DELIVERED", "READ", "FAILED"}:
            target_contact.status = "SENT"
            target_contact.sent_at = target_contact.sent_at or now

        db.flush()
        latest_attempt_id = db.scalar(
            select(CandidateContact.id)
            .where(CandidateContact.job_candidate_id == target_contact.job_candidate_id, _outreach_contact_filter())
            .order_by(CandidateContact.created_at.desc(), CandidateContact.id.desc())
            .limit(1)
        )
        if jc and latest_attempt_id == target_contact.id:
            if is_failed and jc.recruitment_status in {None, "NEW", "CONTACTED"}:
                jc.recruitment_status = "FAILED"
            elif not is_failed and target_contact.status in {"DELIVERED", "READ"} and jc.recruitment_status == "FAILED":
                jc.recruitment_status = "CONTACTED"
        db.commit()
        return {
            "status": "STATUS_CREATED" if created else "STATUS_UPDATED",
            "delivery_status": target_contact.status,
        }

    job_candidate = None
    if reference_id:
        candidate_prefix = "NMHireX-"
        if reference_id.startswith(candidate_prefix):
            candidate_job_id = reference_id[len(candidate_prefix):].split(":", 1)[0]
            try:
                job_candidate = db.get(JobCandidate, UUID(candidate_job_id))
            except (ValueError, TypeError):
                job_candidate = None

    print(f"WEBHOOK EXTRACTED PHONE: {phone}")
    print(f"WEBHOOK EXTRACTED TEXT: {text_message}")

    if job_candidate is None and phone:
        job_candidate = db.execute(
            select(JobCandidate)
            .join(Candidate, Candidate.id == JobCandidate.candidate_id)
            .where(
                Candidate.phone == phone,
                JobCandidate.recruitment_status.in_([
                    "CONTACTED",
                    "INTERESTED",
                    "INTERVIEW_LINK_SENT",
                ]),
            )
            .order_by(JobCandidate.updated_at.desc())
        ).scalars().first()
        
        if not job_candidate and phone.startswith("91"):
            alt_phone = phone[2:]
            print(f"WEBHOOK: Try fallback without country code: {alt_phone}")
            job_candidate = db.execute(
                select(JobCandidate)
                .join(Candidate, Candidate.id == JobCandidate.candidate_id)
                .where(
                    Candidate.phone == alt_phone,
                    JobCandidate.recruitment_status.in_([
                        "CONTACTED",
                        "INTERESTED",
                        "INTERVIEW_LINK_SENT",
                    ]),
                )
                .order_by(JobCandidate.updated_at.desc())
            ).scalars().first()

    if not job_candidate:
        print(f"WEBHOOK: No active JobCandidate found for phone {phone} (ignored)")
        return {
            "status": "IGNORED",
            "reason": "No active JobCandidate found",
        }

    if has_failed_outreach_template(db, job_candidate):
        return {"status": "IGNORED", "reason": "Outreach template failed"}

    if provider_message_id:
        duplicate = db.scalar(
            select(CandidateContact.id)
            .where(CandidateContact.external_message_id == provider_message_id)
            .limit(1)
        )
        if duplicate:
            return {
                "status": "DUPLICATE",
                "job_candidate_id": str(job_candidate.id),
            }

    inbound = CandidateContact(
        job_candidate_id=job_candidate.id,
        channel="WHATSAPP",
        message_type="INBOUND",
        message=text_message,
        response_text=text_message,
        provider="NMVE",
        external_message_id=provider_message_id,
        status="REPLIED",
        responded_at=datetime.now(ZoneInfo("Asia/Kolkata")).replace(tzinfo=None),
    )
    db.add(inbound)
    db.commit()

    intent = _classify_whatsapp_response(text_message)
    print(f"WEBHOOK: Intent detected = {intent} for message = '{text_message}'")
    inbound.response_intent = intent
    db.commit()

    target_phone = phone
    if not target_phone and job_candidate:
        cand = db.get(Candidate, job_candidate.candidate_id)
        if cand and cand.phone:
            target_phone = cand.phone

    if intent == "INTERESTED":
        print(f"WEBHOOK: Candidate is INTERESTED, updating status and sending CTA to {target_phone}...")
        job_candidate.recruitment_status = "INTERESTED"
        # A new "interested" reply starts a fresh 7-day reminder window
        job_candidate.schedule_reminder_count = 0
        job_candidate.last_schedule_reminder_at = None
        db.commit()

        cta_meta: dict = {}
        sent = _send_whatsapp_cta_message(
            raw_phone=target_phone,
            job_candidate_id=str(job_candidate.id),
            meta=cta_meta,
        )
        print(f"WEBHOOK: CTA send result = {sent}")

        job_candidate.cta_status = "SENT" if sent else "FAILED"
        job_candidate.cta_http_status = cta_meta.get("http_status")
        job_candidate.cta_error = None if sent else _api_error_text(cta_meta.get("error"))
        job_candidate.cta_attempted_at = datetime.now(IST_ZONE).replace(tzinfo=None)
        if sent:
            job_candidate.recruitment_status = "INTERVIEW_LINK_SENT"
            db.add(
                CandidateContact(
                    job_candidate_id=job_candidate.id,
                    channel="WHATSAPP",
                    message_type="OUTBOUND",
                    message="Interview scheduling link sent",
                    provider="NMVE",
                    status="SENT",
                    sent_at=datetime.now(ZoneInfo("Asia/Kolkata")).replace(tzinfo=None),
                )
            )
        db.commit()

    elif intent == "NOT_INTERESTED":
        job_candidate.recruitment_status = "NOT_INTERESTED"
        db.commit()

        ack_msg = (
            "Thank you for the update! 😊 We truly appreciate your time and consideration."
             "We will keep your profile on record for future opportunities that align with your experience and qualifications."
             "Wishing you continued success in your professional journey! 🌟"
        )
        sent = _send_whatsapp_text_message(
            raw_phone=target_phone,
            text_message=ack_msg,
        )
        db.add(
            CandidateContact(
                job_candidate_id=job_candidate.id,
                channel="WHATSAPP",
                message_type="OUTBOUND",
                message=ack_msg,
                provider="NMVE",
                status="SENT" if sent else "FAILED",
                sent_at=datetime.now(ZoneInfo("Asia/Kolkata")).replace(tzinfo=None) if sent else None,
            )
        )
        db.commit()

    else:
        clarification = (
            "Thank you for your response. Please reply YES if you are interested "
            "in proceeding with the opportunity, or NO if you are not interested."
        )
        sent = _send_whatsapp_text_message(
            raw_phone=target_phone,
            text_message=clarification,
        )
        db.add(
            CandidateContact(
                job_candidate_id=job_candidate.id,
                channel="WHATSAPP",
                message_type="OUTBOUND",
                message=clarification,
                provider="NMVE",
                status="SENT" if sent else "FAILED",
                sent_at=datetime.now(ZoneInfo("Asia/Kolkata")).replace(tzinfo=None) if sent else None,
            )
        )
        db.commit()

    candidate = db.get(Candidate, job_candidate.candidate_id)
    return {
        "status": intent,
        "job_candidate_id": str(job_candidate.id),
        "candidate_id": str(job_candidate.candidate_id),
        "candidate_name": candidate.name if candidate else "Unknown",
        "message": text_message,
    }


INTERVIEW_DURATION_MINUTES = 60


def add_to_calendar_link(scheduled_at: datetime, job_title: str | None, interview_link: str | None) -> str:
    """Google Calendar link that opens a ready-made event for the interview (time is IST)."""
    start = scheduled_at.strftime("%Y%m%dT%H%M%S")
    end = (scheduled_at + timedelta(minutes=INTERVIEW_DURATION_MINUTES)).strftime("%Y%m%dT%H%M%S")
    title = f"Interview - {job_title}" if job_title else "Interview"
    details = "Your interview with NM Interview System."
    if interview_link:
        details += f"\nJoin here: {interview_link}"
    query = urllib.parse.urlencode({
        "action": "TEMPLATE",
        "text": title,
        "dates": f"{start}/{end}",
        "ctz": "Asia/Kolkata",
        "details": details,
        "location": interview_link or "",
    })
    return f"https://calendar.google.com/calendar/render?{query}"


def schedule_candidate_interview(
    db: Session,
    job_candidate_id: UUID,
    scheduled_at: datetime,
    interview_link: str | None = None,
    is_reschedule: bool = False,
) -> dict:
    """Persist the selected interview appointment slot and dispatch WhatsApp confirmation.

    Detailed Functionality:
    1. Validation:
       - Verifies JobCandidate exists in database.
       - Disallows scheduling if candidate status is 'NOT_INTERESTED'.
    2. Reschedule Token Management:
       - If initial booking (`is_reschedule=False`), generates a secure UUID4 `reschedule_token`.
       - If rescheduling (`is_reschedule=True`), invalidates the token to enforce the business rule:
         candidates may only reschedule once.
    3. Interview State Persistence:
       - Stores `interview_scheduled_at` timestamp.
       - Sets interview link (sanitizing legacy Teams URLs to `https://interview.teckvalley.com/`).
       - Updates `recruitment_status = 'INTERVIEW_SCHEDULED'`.
       - Resets reminder flags: `reminder_24h_sent = False`, `reminder_1h_sent = False`.
    4. WhatsApp Confirmation Dispatch:
       - Formulates personalized confirmation message containing date, time, interview link,
         and one-click reschedule URL (`{FRONTEND_URL}/reschedule/{token}`).
       - Dispatches via `_send_whatsapp_text_message()`.
       - Records outbound entry in `candidate_contacts` table.

    Parameters:
        db (Session): Active SQLAlchemy database session.
        job_candidate_id (UUID): JobCandidate identifier.
        scheduled_at (datetime): Confirmed appointment datetime.
        interview_link (str | None): Candidate test URL (registrationUrl) or meeting link.
        is_reschedule (bool): True if triggered from the rescheduling portal.

    Returns:
        dict: Confirmation payload with scheduled timestamp, link, status, and delivery result.

    Raises:
        ValueError: If JobCandidate is not found or candidate previously declined ('NOT_INTERESTED').
    """
    job_candidate = db.get(JobCandidate, job_candidate_id)
    if not job_candidate:
        raise ValueError("JobCandidate not found")

    if has_failed_outreach_template(db, job_candidate):
        raise ValueError("Retry the failed outreach template before scheduling an interview.")

    if job_candidate.recruitment_status == "NOT_INTERESTED":
        raise ValueError("Candidate is not interested")

    # Always store and format interview_scheduled_at in IST (naive wall-clock time)
    scheduled_at = _to_naive_ist(scheduled_at)

    import uuid
    from .config import settings
    
    if not is_reschedule:
        if not job_candidate.reschedule_token:
            job_candidate.reschedule_token = str(uuid.uuid4())
    else:
        # Candidate can only reschedule once. Invalidate token so it cannot be used again
        job_candidate.reschedule_token = None
        
    job_candidate.interview_scheduled_at = scheduled_at
    if interview_link:
        if "teams.microsoft.com" not in interview_link:
            job_candidate.interview_link = interview_link
        else:
            job_candidate.interview_link = "https://interview.teckvalley.com/"
    elif not job_candidate.interview_link or "teams.microsoft.com" in (job_candidate.interview_link or ""):
        job_candidate.interview_link = "https://interview.teckvalley.com/"
    job_candidate.recruitment_status = "INTERVIEW_SCHEDULED"
    job_candidate.reminder_24h_sent = False
    job_candidate.reminder_1h_sent = False
    db.commit()

    candidate = db.get(Candidate, job_candidate.candidate_id)
    job = db.get(Job, job_candidate.job_id)
    calendar_link = add_to_calendar_link(
        scheduled_at, job.title if job else None, job_candidate.interview_link
    )

    date_text = scheduled_at.strftime("%d %b %Y, %I:%M %p")
    frontend_url = getattr(settings, 'FRONTEND_URL', 'https://nmhireapi.vestaging.in/').rstrip('/')
    if not frontend_url or "localhost" in frontend_url or "127.0.0.1" in frontend_url:
        frontend_url = "https://nmhireapi.vestaging.in/"
    
    if is_reschedule:
        message = (
            "Your interview has been rescheduled successfully! 🎉\n\n"
            f"📅 New Date & Time: {date_text}\n"
        )
        if job_candidate.interview_link:
            message += f"\n🔗 Interview Link:\n{job_candidate.interview_link}\n"
        message += f"\n🗓️ Add to Calendar:\n{calendar_link}\n"
        message += "\nPlease be available a few minutes before the scheduled time."
    else:
        reschedule_link = f"{frontend_url}/reschedule/{job_candidate.reschedule_token}"
        message = (
            "Your interview has been scheduled successfully! 🎉\n\n"
            f"📅 Date & Time: {date_text}\n"
        )
        if job_candidate.interview_link:
            message += f"\n🔗 Interview Link:\n{job_candidate.interview_link}\n"
        # message += f"\n🔄 Need to pick a new time? Reschedule here:\n{reschedule_link}\n"
        message += f"\n🗓️ Add to Calendar:\n{calendar_link}\n"
        message += "\nPlease be available a few minutes before the scheduled time."

    sent = _send_whatsapp_text_message(
        raw_phone=candidate.phone if candidate else "",
        text_message=message,
    )

    db.add(
        CandidateContact(
            job_candidate_id=job_candidate.id,
            channel="WHATSAPP",
            message_type="OUTBOUND",
            message=message,
            provider="NMVE",
            status="SENT" if sent else "FAILED",
            sent_at=datetime.now(ZoneInfo("Asia/Kolkata")).replace(tzinfo=None) if sent else None,
        )
    )
    db.commit()

    return {
        "job_candidate_id": str(job_candidate.id),
        "candidate_id": str(job_candidate.candidate_id),
        "scheduled_at": scheduled_at.strftime("%Y-%m-%dT%H:%M:%S"),
        "interview_link": interview_link,
        "status": job_candidate.recruitment_status,
        "confirmation_sent": sent,
    }


def get_outreach_candidates(
    db: Session,
    user_id: UUID,
    candidate_id: UUID | None = None,
) -> list[dict]:
    """Retrieve all candidates currently engaged in the WhatsApp outreach pipeline.

    Detailed Functionality:
    - Queries `job_candidates` joined with `jobs` and `candidates`.
    - Filters by active recruitment statuses ('CONTACTED', 'INTERESTED', 'NOT_INTERESTED',
      'INTERVIEW_LINK_SENT', 'INTERVIEW_SCHEDULED').
    - For each candidate:
      * Queries the latest inbound WhatsApp response from `candidate_contacts`.
      * Evaluates response intent (`_classify_whatsapp_response()`).
      * Queries the latest outbound delivery status (SENT, DELIVERED, FAILED).
      * Gathers interview schedule timestamps and meeting links.

    Parameters:
        db (Session): Active SQLAlchemy database session.
        user_id (UUID): Authenticated recruiter user ID.
        candidate_id (UUID | None): Optional filter for a specific candidate UUID.

    Returns:
        list[dict]: Array of pipeline candidate objects with comprehensive messaging and interview states.
    """
    q = (
        select(JobCandidate, Job, Candidate)
        .join(Job, Job.id == JobCandidate.job_id)
        .join(Candidate, Candidate.id == JobCandidate.candidate_id)
    )
    if candidate_id:
        q = q.where((Candidate.id == candidate_id) | (JobCandidate.id == candidate_id))
    else:
        q = q.where(
            JobCandidate.recruitment_status.in_([
                "CONTACTED",
                "INTERESTED",
                "NOT_INTERESTED",
                "INTERVIEW_LINK_SENT",
                "INTERVIEW_SCHEDULED",
            ])
        )

    rows = db.execute(q.order_by(JobCandidate.updated_at.desc())).all()

    attempts_by_candidate = _outreach_attempts(db, [jc.id for jc, _, _ in rows])
    results = []

    for jc, job, candidate in rows:
        latest_response = db.execute(
            select(CandidateContact)
            .where(
                CandidateContact.job_candidate_id == jc.id,
                CandidateContact.channel == "WHATSAPP",
                CandidateContact.message_type == "INBOUND",
            )
            .order_by(
                CandidateContact.created_at.desc()
            )
        ).scalars().first()

        response_text = (
            latest_response.response_text
            if latest_response
            else None
        )

        response_intent = (
            _classify_whatsapp_response(response_text)
            if response_text
            else None
        )

        responded_at = (
            latest_response.responded_at
            if latest_response
            else None
        )

        delivery_status = _template_delivery_status(
            attempts_by_candidate.get(jc.id, []), jc.recruitment_status
        )
        failure_message = None
        if delivery_status == "FAILED" and candidate_id:
            failure_message = db.scalar(
                select(CandidateContact.message)
                .where(
                    CandidateContact.job_candidate_id == jc.id,
                    CandidateContact.status == "FAILED",
                    _outreach_contact_filter(),
                )
                .order_by(CandidateContact.created_at.desc(), CandidateContact.id.desc())
                .limit(1)
            )

        # Exclude failed outreach invitations from default outreach list,
        # but allow viewing if specifically requested by candidate_id
        if delivery_status == "FAILED" and not candidate_id:
            continue

        results.append({
            "id": str(candidate.id),
            "job_id": str(job.id),
            "job_candidate_id": str(jc.id),
            "name": candidate.name or "Unnamed Candidate",
            "phone": candidate.phone or "",
            "job": job.title or "Unknown Role",
            "status": "FAILED" if delivery_status == "FAILED" else jc.recruitment_status,
            "delivery_status": delivery_status,
            "error_message": failure_message,
            "interview_scheduled_at": (
                _to_naive_ist(jc.interview_scheduled_at).strftime("%Y-%m-%dT%H:%M:%S")
                if jc.interview_scheduled_at
                else None
            ),
            "interview_link": jc.interview_link,
            "score": (
                float(jc.overall_score)
                if jc.overall_score is not None
                else None
            ),
            "rank": jc.ranking_position,
            "screening_status": jc.screening_status,
            "cv_link": jc.cv_link,
            "comments": jc.screening_comments,
            "response_text": response_text,
            "response_intent": response_intent,
            "responded_at": (
                responded_at.isoformat()
                if responded_at
                else None
            ),
        })

    return results


def update_candidate_status(
    db: Session,
    job_id: UUID,
    candidate_id: UUID,
    status: str,
    target_phone: str | None = None,
):
    """Update a candidate's recruitment lifecycle status and trigger outreach if transitioning to CONTACTED.

    Detailed Functionality:
    - Queries `JobCandidate` matching `job_id` and `candidate_id`.
    - Updates `recruitment_status` to the uppercase target status.
    - If status changes to 'CONTACTED' and previous status was not 'CONTACTED', automatically
      triggers initial WhatsApp template delivery via `_send_whatsapp_to_candidate()`.

    Parameters:
        db (Session): Active SQLAlchemy database session.
        job_id (UUID): Target job UUID.
        candidate_id (UUID): Target candidate UUID.
        status (str): New recruitment status (e.g. 'CONTACTED', 'REJECTED', 'SHORTLISTED').
        target_phone (str | None): Optional phone override.

    Returns:
        dict: Status update result containing old and new status.

    Raises:
        ValueError: If JobCandidate record is not found.
    """
    job_candidate = db.scalar(
        select(JobCandidate).where(
            JobCandidate.job_id == job_id,
            JobCandidate.candidate_id == candidate_id,
        )
    )

    if not job_candidate:
        raise ValueError("JobCandidate not found")

    old_status = job_candidate.recruitment_status
    job_candidate.recruitment_status = status.upper()
    db.commit()

    if status.upper() == "CONTACTED" and old_status != "CONTACTED":
        _send_whatsapp_to_candidate(
            db,
            job_id,
            candidate_id,
            target_phone,
        )

    return {
        "job_candidate_id": str(job_candidate.id),
        "candidate_id": str(candidate_id),
        "old_status": old_status,
        "status": job_candidate.recruitment_status,
    }


def bulk_update_candidate_status(
    db: Session,
    job_id: UUID,
    candidate_ids: list[UUID],
    status: str = "CONTACTED",
    target_phone: str | None = None,
) -> dict:
    """Batch-update recruitment status for a list of candidates and dispatch WhatsApp invites.

    Detailed Functionality:
    - Iterates over each candidate ID in `candidate_ids`.
    - Calls `update_candidate_status()` for each candidate.
    - Catches individual candidate failures gracefully so batch execution completes.
    - Aggregates success and failure counts.

    Parameters:
        db (Session): Active SQLAlchemy database session.
        job_id (UUID): Job requisition UUID.
        candidate_ids (list[UUID]): List of candidate UUIDs to update.
        status (str): Target status (default: 'CONTACTED').
        target_phone (str | None): Optional phone override for test runs.

    Returns:
        dict: Batch execution summary with total, sent, failed, and per-candidate results.
    """
    results = []
    sent_count = 0
    failed_count = 0

    for c_id in candidate_ids:
        try:
            res = update_candidate_status(
                db=db,
                job_id=job_id,
                candidate_id=c_id,
                status=status,
                target_phone=target_phone,
            )
            results.append({
                "candidate_id": str(c_id),
                "status": "SUCCESS",
                "detail": res,
            })
            sent_count += 1
        except Exception as exc:
            results.append({
                "candidate_id": str(c_id),
                "status": "FAILED",
                "error": str(exc),
            })
            failed_count += 1

    return {
        "job_id": str(job_id),
        "total": len(candidate_ids),
        "sent": sent_count,
        "failed": failed_count,
        "results": results,
    }


def get_all_candidates(db: Session, user_id: UUID) -> list[dict]:
    """Retrieve candidates who have a scheduled interview.

    Detailed Functionality:
    - Queries candidates in an active interview stage who have a confirmed interview date and time.
    - Sorts by interview time: today and upcoming (soonest first), then past (most recent first).
    - Returns one row per job, so a candidate with interviews for two jobs is listed twice.
    - Gathers interview appointment timestamps, test links, and contact history.

    Parameters:
        db (Session): Active SQLAlchemy database session.
        user_id (UUID): Authenticated recruiter user ID.

    Returns:
        list[dict]: Array of candidate profile dictionaries in interview stages.
    """
    rows = db.execute(
        select(Candidate, JobCandidate, Job)
        .join(
            JobCandidate,
            JobCandidate.candidate_id == Candidate.id,
        )
        .join(
            Job,
            Job.id == JobCandidate.job_id,
        )
        .where(
            JobCandidate.recruitment_status.in_([
                "INTERESTED",
                "INTERVIEW_LINK_SENT",
                "INTERVIEW",
                "INTERVIEW_SCHEDULED",
                "INTERVIEW_COMPLETED",
            ]),
            JobCandidate.interview_scheduled_at.is_not(None),
        )
        .order_by(
            Candidate.created_at.desc(),
            JobCandidate.created_at.desc(),
        )
    ).all()

    rows = sorted(rows, key=lambda row: _interview_sort_key(row[1].interview_scheduled_at))
    results = []

    for candidate, jc, job in rows:
        score = (
            float(jc.overall_score)
            if jc.overall_score is not None
            else 0
        )

        classification = (
            jc.classification
            or "External Match"
        )

        outbound_interview = (
            db.query(CandidateContact)
            .filter(
                CandidateContact.job_candidate_id == jc.id,
                CandidateContact.channel == "WHATSAPP",
                CandidateContact.message_type == "OUTBOUND",
                CandidateContact.message.contains(
                    "http"
                ),
            )
            .order_by(
                CandidateContact.created_at.desc()
            )
            .first()
        )

        interview_link = None
        if outbound_interview and outbound_interview.message:
            urls = re.findall(
                r"https?://\S+",
                outbound_interview.message,
            )
            if urls:
                interview_link = urls[0].rstrip(
                    "!.,)"
                )

        results.append({
            "id": str(candidate.id),
            "job_id": str(job.id),
            "job_candidate_id": str(jc.id),
            "requisition_id": _row_requisition_id(jc, job, candidate),
            "name": candidate.name or "Unnamed",
            "email": candidate.email,
            "phone": candidate.phone,
            "location": candidate.location or "-",
            "exp": (
                f"{candidate.total_experience_years} yrs"
                if candidate.total_experience_years
                else "-"
            ),
            "score": score,
            "scoreLabel": classification,
            "job": job.title,
            "skills": (
                ", ".join(
                    [
                        (
                            item.get("name")
                            or item.get("skill")
                            or item.get("skill_name")
                            or str(item)
                        )
                        if isinstance(item, dict)
                        else str(item)
                        for item in (
                            candidate.normalized_profile.get(
                                "skills", []
                            )
                            if candidate.normalized_profile
                            else []
                        )[:5]
                    ]
                )
                or "-"
            ),
            "stage": jc.recruitment_status,
            "interview_link": jc.interview_link or interview_link,
            "interview_scheduled_at": (
                _to_naive_ist(jc.interview_scheduled_at).strftime("%Y-%m-%dT%H:%M:%S")
                if jc.interview_scheduled_at
                else None
            ),
            "experience_details": (
                candidate.normalized_profile.get(
                    "experiences", []
                )
                if candidate.normalized_profile
                else []
            ),
            "all_skills": (
                candidate.normalized_profile.get(
                    "skills", []
                )
                if candidate.normalized_profile
                else []
            ),
        })

    return results


# def get_outreach_campaigns(
#     db: Session,
#     user_id: UUID,
# ) -> dict:
#     """Return campaign metrics based on external ranking, not local rescoring."""
#     jobs = db.execute(
#         select(Job)
#         .where(Job.created_by == user_id)
#         .order_by(Job.created_at.desc())
#     ).scalars().all()

#     campaigns = []
#     total_contacted = 0
#     total_pending = 0
#     total_interested = 0

#     for job in jobs:
#         rows = db.execute(
#             select(JobCandidate)
#             .where(JobCandidate.job_id == job.id)
#         ).scalars().all()

#         eligible = sum(
#             1
#             for jc in rows
#             if jc.is_shortlisted
#         )

#         contacted = sum(
#             1
#             for jc in rows
#             if jc.is_shortlisted
#             and jc.recruitment_status in {
#                 "CONTACTED",
#                 "INTERESTED",
#                 "INTERVIEW_LINK_SENT",
#                 "INTERVIEW",
#                 "INTERVIEW_SCHEDULED",
#                 "INTERVIEW_COMPLETED",
#             }
#         )

#         interested = sum(
#             1
#             for jc in rows
#             if jc.recruitment_status in {
#                 "INTERESTED",
#                 "INTERVIEW_LINK_SENT",
#                 "INTERVIEW",
#                 "INTERVIEW_SCHEDULED",
#                 "INTERVIEW_COMPLETED",
#             }
#         )

#         pending = max(eligible - contacted, 0)

#         if contacted == 0:
#             status = "Draft"
#         elif contacted >= eligible and eligible > 0:
#             status = "Completed"
#         else:
#             status = "Active"

#         campaigns.append({
#             "id": str(job.id),
#             "name": job.title,
#             "job": job.title,
#             "created": (
#                 job.created_at.strftime("%b %d, %Y")
#                 if job.created_at
#                 else ""
#             ),
#             "rule": f"Top {eligible} ranked candidates",
#             "eligible": eligible,
#             "contacted": contacted,
#             "interested": interested,
#             "status": status,
#             "searchStr": f"{job.title} {status}".lower(),
#         })

#         total_contacted += contacted
#         total_pending += pending
#         total_interested += interested

#     return {
#         "metrics": {
#             "contacted": total_contacted,
#             "pending": total_pending,
#             "interested": total_interested,
#             "tests_assigned": 0,
#         },
#         "campaigns": campaigns,
#     }


# ============================================================
# NAUKRI-STYLE CANDIDATE ARRAY OUTREACH
# Accepts a plain list of {no, name, role, phone} from the
# recruiter, creates Candidate + JobCandidate rows if they
# don't exist, sends the shortlisting WhatsApp template, and
# records every message in candidate_contacts.
# ============================================================

def _is_automate_yes(val) -> bool:
    """Evaluate whether the recruiter opted for automated WhatsApp message dispatch.

    Detailed Functionality:
    - Interprets the `automate` flag passed to `/api/outreach/send-array` or functions.
    - True/yes values: True, "yes", "y", "true", "1", "auto" -> triggers immediate WhatsApp sending.
    - False/no values: False, "no", "n", "false", "0" -> queues candidates as 'PENDING_OUTREACH'
      for manual recruiter review and batch selection on `/outreach/pending`.
    - Defaults to True if value is None.

    Parameters:
        val (Any): Input flag value (string, boolean, integer, or None).

    Returns:
        bool: True if automated sending is active, False if queued for manual review.
    """
    if val is None:
        return True
    if isinstance(val, bool):
        return val
    s = str(val).strip().lower()
    return s in ("yes", "y", "true", "1", "auto")


CV_MAX_BYTES = 20 * 1024 * 1024  # 20 MB


def fetch_candidate_cv(db: Session, job_candidate_id: UUID) -> tuple[bytes, str, str]:
    """Fetch a candidate's CV from its stored `cv_link` so the dashboard can offer it as a download.

    Returns (file bytes, content type, download filename such as 'Aman_Jain_CV.pdf').
    Raises LookupError when there is no CV link, ValueError when the file can't be fetched.
    """
    job_candidate = db.get(JobCandidate, job_candidate_id)
    cv_link = (job_candidate.cv_link or "").strip() if job_candidate else ""
    if not cv_link:
        raise LookupError("No CV link for this candidate")
    if urllib.parse.urlparse(cv_link).scheme not in {"http", "https"}:
        raise ValueError("The CV link is not a web address")

    request = urllib.request.Request(
        cv_link,
        # Free ngrok links otherwise answer with their 'browser warning' page instead of the file
        headers={"ngrok-skip-browser-warning": "true", "User-Agent": "NM-HireX"},
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            data = response.read(CV_MAX_BYTES + 1)
            content_type = response.headers.get_content_type()
    except Exception as exc:
        raise ValueError(f"Could not fetch the CV: {exc}") from exc
    if len(data) > CV_MAX_BYTES:
        raise ValueError("The CV file is larger than 20 MB")

    candidate = db.get(Candidate, job_candidate.candidate_id)
    name = re.sub(r"[^A-Za-z0-9]+", "_", candidate.name if candidate else "").strip("_") or "candidate"
    extension = re.sub(r"[^a-z0-9.]", "", os.path.splitext(urllib.parse.urlparse(cv_link).path)[1].lower())[:6]
    return data, content_type, f"{name}_CV{extension or '.pdf'}"


def _apply_screening_fields(job_candidate: JobCandidate, item: dict) -> None:
    """Copy the CV screening fields of one outreach payload item onto its JobCandidate.

    Payload keys: `status` ('OK' / 'Needs Review'), `cv_link`, `comments` (text or HTML), `score`.
    Only non-empty values are written, so a later payload without them keeps what is stored.
    """
    status = str(item.get("status") or "").strip()
    if status:
        # 'Needs Review', 'needs-review' and 'NEEDS_REVIEW' are all stored as 'NEEDS_REVIEW'
        job_candidate.screening_status = re.sub(r"[\s-]+", "_", status.upper())[:50]

    cv_link = str(item.get("cv_link") or "").strip()
    if cv_link:
        job_candidate.cv_link = cv_link

    comments = str(item.get("comments") or "").strip()
    if comments:
        job_candidate.screening_comments = comments

    # The role this send-array request is for; outreach and the dashboard use it
    job_role = str(item.get("job_role") or item.get("role") or "").strip()
    if job_role:
        job_candidate.job_role = job_role[:255]

    score = item.get("score")
    if score is not None and str(score).strip() != "":
        try:
            parsed_score = Decimal(str(score).strip())
        except Exception:
            parsed_score = None
        # overall_score is NUMERIC(5,2): keep only real percentages so a bad value can't fail the save
        if parsed_score is not None and 0 <= parsed_score <= 100:
            job_candidate.overall_score = parsed_score


def requisition_key(value) -> str:
    """Number that identifies a requisition, so 1326, '1326', 'VE1326' and 'VEREQ1326' all match."""
    text = str(value if value is not None else "").strip()
    digits = re.sub(r"\D", "", text)
    return str(int(digits)) if digits else text.upper()


def _flag(value) -> bool | None:
    """true/false from a payload value (true, 'true', 1, '1', 'yes'); None when not sent."""
    if value is None or str(value).strip() == "":
        return None
    if isinstance(value, bool):
        return value
    return str(value).strip().lower() in {"1", "true", "yes", "y"}


def _text(value, limit: int | None = None) -> str | None:
    if value is None:
        return None
    if isinstance(value, (list, dict)):
        value = ", ".join(str(v) for v in value) if isinstance(value, list) else json.dumps(value)
    text = str(value).strip()
    if not text:
        return None
    return text[:limit] if limit else text


def _int(value) -> int | None:
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        return None


# Payload key -> (Requisition column, converter)
_REQUISITION_FIELDS = {
    "jobTitle": ("job_title", lambda v: _text(v, 255)),
    "department": ("department", lambda v: _text(v, 255)),
    "jobDescription": ("job_description", _text),
    "keySkills": ("key_skills", _text),
    "location": ("location", lambda v: _text(v, 255)),
    "minimumExp": ("minimum_exp", lambda v: _text(v, 100)),
    "minimumQualification": ("minimum_qualification", lambda v: _text(v, 255)),
    "primaryRole": ("primary_role", lambda v: _text(v, 255)),
    "reqiredBy": ("required_by", lambda v: _text(v, 100)),
    "employmentType": ("employment_type", lambda v: _text(v, 100)),
    "shiftType": ("shift_type", lambda v: _text(v, 100)),
    "jobNatureType": ("job_nature_type", lambda v: _text(v, 100)),
    "requested_by": ("requested_by", lambda v: _text(v, 255)),
    "requested_by_email": ("requested_by_email", lambda v: _text(v, 255)),
    "status": ("status", lambda v: _text(v, 100)),
    "changeStatusBy": ("change_status_by", lambda v: _text(v, 255)),
    "changeStatusByEmail": ("change_status_by_email", lambda v: _text(v, 255)),
    "statusNote": ("status_note", _text),
    "budget": ("budget", lambda v: _text(v, 100)),
    "noOfPositions": ("no_of_positions", _int),
    "is_technical": ("is_technical", _flag),
    "template_Id": ("template_id", lambda v: _text(v, 100)),
    "createdAt": ("source_created_at", lambda v: _text(v, 64)),
    "updatedAt": ("source_updated_at", lambda v: _text(v, 64)),
    "approvalDate": ("approval_date", lambda v: _text(v, 64)),
    "is_private": ("is_private", _flag),
    "time_ago": ("time_ago", lambda v: _text(v, 100)),
}


def _requisition_blocks(value) -> list[dict]:
    """The `requisitions` value as a list of objects (it may be sent as one object or a list)."""
    if isinstance(value, dict):
        return [value]
    if isinstance(value, list):
        return [v for v in value if isinstance(v, dict)]
    return []


def save_requisitions(db: Session, requisitions, status_code=None, message=None) -> list[str]:
    """Insert or update requisition rows from a send-array `requisitions` block; returns their keys.

    Only fields present in the block are written, so a later, shorter payload keeps what is stored.
    """
    saved = []
    for block in _requisition_blocks(requisitions):
        raw_id = block.get("id") if block.get("id") is not None else block.get("requisition_id")
        key = requisition_key(raw_id)
        if not key:
            continue
        row = db.scalar(select(Requisition).where(Requisition.requisition_key == key))
        if row is None:
            row = Requisition(requisition_key=key)
            db.add(row)
        row.external_id = _text(raw_id, 100)
        for payload_key, (column, convert) in _REQUISITION_FIELDS.items():
            if payload_key in block:
                setattr(row, column, convert(block[payload_key]))
        if status_code is not None:
            row.status_code = _text(status_code, 50)
        if message is not None:
            row.message = _text(message)
        row.raw = json.loads(json.dumps(block, default=str))
        saved.append(key)
    if saved:
        db.flush()
    return saved


def technical_round_for(db: Session, requisition_id) -> int:
    """technical_round for /add-candidate from the requisition's is_technical (1 when unknown)."""
    key = requisition_key(requisition_id)
    if not key:
        return 1
    is_technical = db.scalar(select(Requisition.is_technical).where(Requisition.requisition_key == key))
    return 0 if is_technical is False else 1


def send_naukri_outreach_array( 
    db: Session,
    job_id: UUID | None = None,
    candidates: list[dict] | None = None,
    company_name: str | None = None,
    user_id: UUID | None = None,
    automate: str | bool | None = "yes",
    requisitions=None,
    status_code=None,
    message=None,
) -> dict:
    """Process an array of candidate records imported from Naukri, ATS, or recruiter spreadsheets.
    Detailed End-to-End Workflow:
    1. Requisition & Entity Upsert:
       - If `job_id` is provided, attaches candidates to that job; otherwise dynamically finds or
         creates a Job record matching each candidate's applied role title.
       - Matches candidates by phone or email to prevent duplicate candidate records.
       - Stores rich metadata: name, phone, email, current company, role, and experience years.
       - Upserts `JobCandidate` association record.
    2. Branching Logic based on `automate`:
       - If `automate="yes"` (or True):
         * Formulates WhatsApp template (`candidate_shortlisted_outreach`) with candidate name, role, and company.
         * Dispatches WhatsApp message immediately via Key 1 (`WHATSAPP_MESSAGE_API_KEY`).
         * On success: sets `recruitment_status = 'CONTACTED'` and logs outbound in `candidate_contacts`.
         * On failure: sets `recruitment_status = 'FAILED'`.
       - If `automate="no"` (or False):
         * Bypasses immediate WhatsApp dispatch.
         * Sets `recruitment_status = 'PENDING_OUTREACH'`.
         * Candidate appears on the `/outreach/pending` frontend page for recruiter selection.
    3. Resilient Error Handling:
       - Skips entries missing mandatory name or phone numbers.
       - Catches individual candidate exceptions without interrupting batch processing.
    4. Execution Summary:
       - Returns counts of sent, queued, skipped, and failed candidates along with per-candidate details.

    Parameters:
        db (Session): Active SQLAlchemy database session.
        job_id (UUID | None): Optional target job UUID.
        candidates (list[dict] | None): Array of candidate input dicts (keys: name, phone/no/contact_no, role, email, etc.).
        company_name (str | None): Recruiting company name displayed in template text.
        user_id (UUID | None): Authenticated recruiter user ID.
        automate (str | bool | None): 'yes' for instant WhatsApp send; 'no' for pending queue.

    Returns:
        dict: Execution summary containing counts (total, sent, queued, skipped, failed) and candidate items.
    """
    _company = company_name or getattr(settings, "WHATSAPP_COMPANY_NAME", "the company")

    job = db.get(Job, job_id) if job_id else None

    callback_url = getattr(
        settings,
        "WHATSAPP_CALLBACK_URL",
        "https://nmhirex.onrender.com/api/webhooks/whatsapp",
    )
    template_name = getattr(settings, "WHATSAPP_TEMPLATE_NAME", "candidate_shortlisted_outreach")
    template_language = getattr(settings, "WHATSAPP_TEMPLATE_LANGUAGE", "en")

    candidate_list = candidates or []

    # Requisition details: sent once for the batch and/or with each candidate; stored before the candidates
    saved_requisitions = save_requisitions(db, requisitions, status_code, message)
    for item in candidate_list:
        if isinstance(item, dict) and item.get("requisitions") is not None:
            saved_requisitions += save_requisitions(
                db, item.get("requisitions"), item.get("statusCode"), item.get("message"),
            )
    if saved_requisitions:
        db.commit()

    results = []
    sent_count = 0
    queued_count = 0
    failed_count = 0
    skipped_count = 0

    for idx, item in enumerate(candidate_list):
        name = str(item.get("user_name") or item.get("name") or "").strip()
        email = str(item.get("email") or "").strip()
        company = str(item.get("current_company") or item.get("company") or "").strip()
        role = str(item.get("job_role") or item.get("role") or (job.title if job else "")).strip()
        requisition_id = str(item.get("requisition_id") or (job.requisition_id if job and job.requisition_id else "") or "").strip()
        raw_exp = item.get("experience") or item.get("total_experience_years")
        parsed_exp = None
        if raw_exp is not None and str(raw_exp).strip() != "":
            try:
                parsed_exp = Decimal(str(raw_exp).strip())
            except Exception:
                parsed_exp = None

        # Phone can be provided as phone_no, "phone no", contact_no, phone, phone_number, mobile, or legacy 'no'
        raw_phone = str(
            item.get("phone_no")
            or item.get("phone no")
            or item.get("contact_no")
            or item.get("phone")
            or item.get("phone_number")
            or item.get("mobile")
            or ""
        ).strip()
        serial_no = item.get("no", idx + 1)
        if not raw_phone and item.get("no") is not None:
            raw_no = item.get("no")
            no_val = str(raw_no).strip()
            digits = "".join(filter(str.isdigit, no_val))
            if (isinstance(raw_no, str) and no_val) or len(digits) >= 4:
                raw_phone = no_val
                serial_no = idx + 1

        missing_fields = []
        if not name:
            missing_fields.append("user_name")
        if not email:
            missing_fields.append("email")
        if not raw_phone:
            missing_fields.append("phone_no")
        if not company:
            missing_fields.append("current_company")
        if not role:
            missing_fields.append("job_role")
        if not requisition_id:
            missing_fields.append("requisition_id")

        if missing_fields:
            results.append({
                "no": serial_no,
                "name": name,
                "phone": raw_phone,
                "status": "SKIPPED_MISSING_FIELDS",
                "missing_fields": missing_fields,
                "error": f"Missing mandatory fields: {', '.join(missing_fields)}",
            })
            skipped_count += 1
            continue

        # ----------------------------------------------------------------
        # Database-only global check by phone OR email (valid / failed / invalid)
        # ----------------------------------------------------------------
        clean_phone = _clean_whatsapp_phone(raw_phone)
        matching_candidates = _find_matching_candidates(
            db,
            raw_phone=raw_phone,
            clean_phone=clean_phone,
            email=email,
        )
        primary_match = matching_candidates[0] if matching_candidates else None

        if matching_candidates and _candidates_have_contact_history(
            db,
            [c.id for c in matching_candidates],
        ):
            results.append({
                "no": serial_no,
                "name": name or (primary_match.name if primary_match else ""),
                "phone": clean_phone or raw_phone or (primary_match.phone if primary_match else ""),
                "status": "SKIPPED_ALREADY_CONTACTED",
                "candidate_id": str(primary_match.id),
            })
            skipped_count += 1
            continue

        effective_raw_phone = raw_phone or (primary_match.phone if primary_match and primary_match.phone else "")
        clean_phone = _clean_whatsapp_phone(effective_raw_phone)

        # ----------------------------------------------------------------
        # Find or create Job for this candidate if job_id was not provided
        # ----------------------------------------------------------------
        current_job_id = job.id if job else None
        if not current_job_id:
            role_job = db.scalar(select(Job).where(Job.title == role).limit(1))
            if not role_job:
                creator_id = user_id
                if not creator_id:
                    u = db.scalar(select(User).limit(1))
                    if not u:
                        from .auth import hash_password
                        u = User(
                            name="NM-HireX Admin",
                            email="admin@nmhirex.com",
                            # Placeholder owner only: random password, nobody can log in with it
                            password_hash=hash_password(secrets.token_urlsafe(32)),
                            role="ADMIN",
                            status="APPROVED",
                            is_active=True,
                        )
                        db.add(u)
                        db.flush()
                    creator_id = u.id

                role_job = Job(
                    title=role,
                    status="ACTIVE",
                    created_by=creator_id,
                )
                db.add(role_job)
                db.flush()
            current_job_id = role_job.id

        if not clean_phone:
            # Persist candidate so they appear in Dashboard with Invalid Phone / Skipped status
            cand_skipped = _upsert_candidate(
                db,
                primary_match,
                name=name,
                phone=effective_raw_phone,
                role=role,
                email=email,
                company=company,
                parsed_exp=parsed_exp,
                requisition_id=requisition_id,
            )

            jc_skipped = db.scalar(
                select(JobCandidate).where(
                    JobCandidate.job_id == current_job_id,
                    JobCandidate.candidate_id == cand_skipped.id,
                )
            )
            if jc_skipped is None:
                jc_skipped = JobCandidate(
                    job_id=current_job_id,
                    candidate_id=cand_skipped.id,
                    is_shortlisted=True,
                    recruitment_status="SKIPPED",
                    requisition_id=requisition_id,
                )
                db.add(jc_skipped)
                db.flush()
            elif requisition_id and not jc_skipped.requisition_id:
                jc_skipped.requisition_id = requisition_id
            _apply_screening_fields(jc_skipped, item)

            _record_invalid_phone_contact(db, jc_skipped)

            results.append({
                "no": serial_no,
                "name": name,
                "phone": effective_raw_phone,
                "status": "SKIPPED_INVALID_PHONE",
                "candidate_id": str(cand_skipped.id),
                "job_candidate_id": str(jc_skipped.id),
            })
            skipped_count += 1
            continue


        # ----------------------------------------------------------------
        # Find or create Candidate (matched by phone or email; only 1 record)
        # ----------------------------------------------------------------
        candidate = _upsert_candidate(
            db,
            primary_match,
            name=name,
            phone=clean_phone,
            role=role,
            email=email,
            company=company,
            parsed_exp=parsed_exp,
            requisition_id=requisition_id,
        )

        # ----------------------------------------------------------------
        # Find or create JobCandidate
        # ----------------------------------------------------------------
        job_candidate = db.scalar(
            select(JobCandidate).where(
                JobCandidate.job_id == current_job_id,
                JobCandidate.candidate_id == candidate.id,
            )
        )
        if job_candidate is None:
            job_candidate = JobCandidate(
                job_id=current_job_id,
                candidate_id=candidate.id,
                is_shortlisted=True,
                recruitment_status="NEW",
                requisition_id=requisition_id,
            )
            db.add(job_candidate)
            db.flush()
        elif requisition_id:
            job_candidate.requisition_id = requisition_id

        _apply_screening_fields(job_candidate, item)

        # ----------------------------------------------------------------
        # Check automation setting ('automate': 'yes' | 'no')
        # If 'no': Candidate is stored in DB for manual review & outreach
        # on the Pending Outreach page. Do NOT send WhatsApp message now.
        # ----------------------------------------------------------------
        item_automate = item.get("automate", automate)
        if not _is_automate_yes(item_automate):
            job_candidate.recruitment_status = "PENDING_OUTREACH"
            db.commit()

            results.append({
                "no": serial_no,
                "name": name,
                "phone": clean_phone,
                "status": "QUEUED_MANUAL",
                "candidate_id": str(candidate.id),
                "job_candidate_id": str(job_candidate.id),
            })
            queued_count += 1
            continue

        attempt_id = uuid4()
        reference_id = f"NMHireX-{job_candidate.id}:{attempt_id}"
        db.flush()
        db.refresh(job_candidate, with_for_update=True)

        payload = {
            "to": clean_phone,
            "templateName": template_name,
            "bodyParams": [name, role, _company, _company],
            "languageCode": template_language,
            "referenceId": reference_id,
            "callbackUrl": callback_url,
        }

        print(f"[NaukriOutreach] Sending to {clean_phone} for candidate '{name}' ...")
        success, response_body, provider_message_id = _send_whatsapp_payload(payload)

        if not success:
            _record_failed_outreach(db, job_candidate, attempt_id, template_name, response_body)

            results.append({
                "no": serial_no,
                "name": name,
                "phone": clean_phone,
                "status": "FAILED_SEND",
                "candidate_id": str(candidate.id),
                "job_candidate_id": str(job_candidate.id),
            })
            failed_count += 1
            continue

        # ----------------------------------------------------------------
        # Persist the outbound message
        # ----------------------------------------------------------------
        contact = CandidateContact(
            id=attempt_id,
            job_candidate_id=job_candidate.id,
            channel="WHATSAPP",
            message_type="OUTBOUND",
            message=f"Shortlisting template sent: {template_name}",
            provider="NMVE",
            external_message_id=provider_message_id,
            status="DELIVERED",
            sent_at=datetime.now(ZoneInfo("Asia/Kolkata")).replace(tzinfo=None),
            delivered_at=datetime.now(ZoneInfo("Asia/Kolkata")).replace(tzinfo=None),
        )
        db.add(contact)

        if job_candidate.recruitment_status in {None, "NEW", "SHORTLISTED", "PENDING_OUTREACH", "FAILED", "SKIPPED"}:
            job_candidate.recruitment_status = "CONTACTED"

        db.commit()
        _record_outreach_history(db, phone=clean_phone or (candidate.phone if candidate else ""), candidate_name=name)

        results.append({
            "no": serial_no,
            "name": name,
            "phone": clean_phone,
            "status": "SENT",
            "candidate_id": str(candidate.id),
            "job_candidate_id": str(job_candidate.id),
        })
        sent_count += 1

    return {
        "job_id": str(job_id) if job_id else None,
        "total": len(candidate_list),
        "sent": sent_count,
        "queued": queued_count,
        "skipped": skipped_count,
        "failed": failed_count,
        "results": results,
    }


def get_outreach_queue(db: Session, queue_status: str) -> list[dict]:
    """Return candidates in the shared recruiter outreach queue."""
    query = (
        select(Candidate, JobCandidate, Job)
        .join(JobCandidate, JobCandidate.candidate_id == Candidate.id)
        .outerjoin(Job, Job.id == JobCandidate.job_id)
        .where(JobCandidate.recruitment_status == queue_status)
        .order_by(JobCandidate.created_at.desc(), Candidate.created_at.desc())
    )

    rows = db.execute(query).all()
    results = []
    attempts_by_candidate = (
        _outreach_attempts(db, [jc.id for _, jc, _ in rows])
        if queue_status == "FAILED" else {}
    )

    for candidate, jc, job in rows:
        if queue_status == "PENDING_OUTREACH" and _candidate_has_contact_history(db, candidate.id):
            continue

        results.append({
            "job_candidate_id": str(jc.id),
            "candidate_id": str(candidate.id),
            "job_id": str(job.id) if job else None,
            "name": candidate.name or "Unnamed Candidate",
            "phone": candidate.phone or "",
            "email": candidate.email or "",
            "company": candidate.current_company or "",
            "role": jc.job_role or candidate.current_role or (job.title if job else "No Need To Call"),
            "experience": float(candidate.total_experience_years) if candidate.total_experience_years is not None else None,
            "requisition_id": _row_requisition_id(jc, job, candidate),
            "status": jc.recruitment_status,
            "screening_status": jc.screening_status,
            "cv_link": jc.cv_link,
            "comments": jc.screening_comments,
            "attempt_count": len(attempts_by_candidate.get(jc.id, [])) or int(queue_status == "FAILED"),
            "created_at": jc.created_at.isoformat() if jc.created_at else None,
        })

    return results


def send_queued_outreach(
    db: Session,
    job_candidate_ids: list[UUID],
    queue_status: str,
) -> dict:
    """Send an invitation to each selected candidate still in the requested queue."""
    callback_url = getattr(
        settings,
        "WHATSAPP_CALLBACK_URL",
        "https://nmhirex.onrender.com/api/webhooks/whatsapp",
    )
    template_name = getattr(settings, "WHATSAPP_TEMPLATE_NAME", "candidate_shortlisted_outreach")
    template_language = getattr(settings, "WHATSAPP_TEMPLATE_LANGUAGE", "en")
    default_company = getattr(settings, "WHATSAPP_COMPANY_NAME", "the company")

    results = []
    sent_count = 0
    failed_count = 0
    skipped_count = 0

    unique_ids = dict.fromkeys(job_candidate_ids)
    for jc_id in unique_ids:
        jc = db.get(JobCandidate, jc_id, populate_existing=True, with_for_update=True)
        if not jc:
            results.append({
                "job_candidate_id": str(jc_id),
                "status": "NOT_FOUND",
                "error": "Job candidate record not found",
            })
            failed_count += 1
            continue

        if jc.recruitment_status != queue_status:
            results.append({"job_candidate_id": str(jc.id), "status": "SKIPPED_QUEUE_CHANGED"})
            skipped_count += 1
            db.commit()
            continue

        candidate = db.get(Candidate, jc.candidate_id)
        if not candidate:
            results.append({
                "job_candidate_id": str(jc_id),
                "status": "NOT_FOUND",
                "error": "Candidate record not found",
            })
            failed_count += 1
            continue

        job = db.get(Job, jc.job_id) if jc.job_id else None

        # Check if already contacted globally (by candidate ID, phone, or email)
        retry_id = jc.id if queue_status == "FAILED" else None
        if _candidate_has_contact_history(db, candidate.id, retry_id):
            results.append({
                "job_candidate_id": str(jc.id),
                "name": candidate.name,
                "phone": candidate.phone,
                "status": "SKIPPED_ALREADY_CONTACTED",
            })
            skipped_count += 1
            db.commit()
            continue

        clean_phone = _clean_whatsapp_phone(candidate.phone)
        if not clean_phone and not retry_id:
            _record_invalid_phone_contact(db, jc)
            results.append({
                "job_candidate_id": str(jc.id),
                "name": candidate.name,
                "phone": candidate.phone,
                "status": "INVALID_PHONE",
            })
            failed_count += 1
            continue

        if retry_id and not _outreach_attempts(db, [jc.id]):
            db.add(CandidateContact(
                job_candidate_id=jc.id,
                channel="WHATSAPP",
                message_type="OUTBOUND",
                message="Failed: Previous outreach attempt",
                provider="NMVE",
                status="FAILED",
                created_at=datetime.now(IST_ZONE).replace(tzinfo=None),
            ))
            db.flush()

        name = candidate.name or "Candidate"
        role = jc.job_role or candidate.current_role or (job.title if job else "the position")
        company = default_company or "Virtual Employee Pvt Ltd"

        attempt_id = uuid4()
        reference_id = f"NMHireX-{jc.id}:{attempt_id}"
        payload = {
            "to": clean_phone,
            "templateName": template_name,
            "bodyParams": [name, role, company, company],
            "languageCode": template_language,
            "referenceId": reference_id,
            "callbackUrl": callback_url,
        }

        success, response_body, provider_message_id = (
            _send_whatsapp_payload(payload) if clean_phone else (False, "Invalid phone number", None)
        )

        if not success:
            _record_failed_outreach(db, jc, attempt_id, template_name, response_body)

            results.append({
                "job_candidate_id": str(jc.id),
                "name": name,
                "phone": clean_phone,
                "status": "FAILED_SEND",
                "error": str(response_body),
            })
            failed_count += 1
            continue

        # Success: persist outbound contact
        contact = CandidateContact(
            id=attempt_id,
            job_candidate_id=jc.id,
            channel="WHATSAPP",
            message_type="OUTBOUND",
            message=f"Shortlisting template sent: {template_name}",
            provider="NMVE",
            external_message_id=provider_message_id,
            status="DELIVERED",
            sent_at=datetime.now(ZoneInfo("Asia/Kolkata")).replace(tzinfo=None),
            delivered_at=datetime.now(ZoneInfo("Asia/Kolkata")).replace(tzinfo=None),
        )
        db.add(contact)
        jc.recruitment_status = "CONTACTED"
        db.commit()
        _record_outreach_history(db, phone=clean_phone, candidate_name=name)

        results.append({
            "job_candidate_id": str(jc.id),
            "name": name,
            "phone": clean_phone,
            "status": "SENT",
        })
        sent_count += 1

    return {
        "total": len(unique_ids),
        "sent": sent_count,
        "failed": failed_count,
        "skipped": skipped_count,
        "results": results,
    }

