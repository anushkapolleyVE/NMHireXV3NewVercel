"""Interview results (Sheela rounds, tests) from the NMVE gateway for a date range.

Each result is trimmed to what the recruiter screen shows. Only candidates in our
database (same phone number or email) are kept, each linked to their HireX record.
"""

import re
from datetime import date
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from .config import settings
from .gateway_client import WhatsAppGatewayClient
from .gateway_service import fetch_interview_results
from .models import Candidate, Job, JobCandidate
from .tools_function import _row_requisition_id

MAX_RANGE_DAYS = 92
PAGE_SIZE = 100


def _text(value: Any) -> str:
    return str(value).strip() if value is not None else ""


def _number(value: Any) -> float | int | None:
    if value in (None, ""):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return int(number) if number.is_integer() else number


def _feedback_points(feedback: Any) -> list[str]:
    """The gateway sends feedback as one '- point' per line."""
    points = []
    for line in _text(feedback).splitlines():
        line = line.strip().lstrip("-•").strip()
        if line:
            points.append(line)
    return points


def _digits(value: Any) -> str:
    return re.sub(r"\D", "", _text(value))


def _phone_tail(phone: Any) -> str:
    digits = _digits(phone)
    return digits[-10:] if len(digits) >= 10 else ""


def _result_row(item: dict[str, Any]) -> dict[str, Any]:
    details = item.get("requisitionDetails") or {}
    return {
        "interview_id": item.get("interview_id"),
        "candidate_name": _text(item.get("candidate_name")) or "Unknown candidate",
        "candidate_email": _text(item.get("candidate_email")),
        "candidate_number": _text(item.get("candidate_number")),
        "experience": _text(item.get("candidate_experience")),
        "current_company": _text(item.get("candidate_current_company")),
        "job_status": _text(item.get("candidate_job_status")),
        "notice_period": _text(item.get("candidate_notice_period")),
        "key_skills": _text(item.get("candidate_key_skills")),
        "requisition_id": _text(item.get("requisition_id") or details.get("id")),
        "job_title": _text(details.get("jobTitle")),
        "department": _text(details.get("department")),
        "location": _text(details.get("location")),
        "round": _text(item.get("test_type_name")),
        "started_at": _text(item.get("test_starttime")),
        "ended_at": _text(item.get("test_endtime")),
        "questions_attempted": _number(item.get("ques_attempt")) or 0,
        "questions_assigned": _number(item.get("question_assigned")) or 0,
        "result": _text(item.get("result")),
        "score": _number(item.get("score")),
        "full_mark": _number(item.get("full_mark")),
        "score_percentage": _number(item.get("score_percentage")),
        "exit_reason": _text(item.get("exit_reason")),
        "added_by": _text(item.get("added_by_name")),
        "feedback": _feedback_points(item.get("feedback")),
        "hirex": None,
    }


def _link_hirex_candidates(db: Session, rows: list[dict[str, Any]]) -> None:
    """Link each result to the candidate in our database with the same phone number or email."""
    tails = {_phone_tail(row["candidate_number"]) for row in rows} - {""}
    emails = {row["candidate_email"].lower() for row in rows} - {""}
    if not tails and not emails:
        return
    variants = set()
    for tail in tails:
        variants.update({tail, f"91{tail}", f"+91{tail}"})

    records = db.execute(
        select(JobCandidate, Job, Candidate)
        .join(Candidate, Candidate.id == JobCandidate.candidate_id)
        .outerjoin(Job, Job.id == JobCandidate.job_id)
        .where(or_(Candidate.phone.in_(variants), func.lower(Candidate.email).in_(emails)))
        .order_by(JobCandidate.updated_at.desc())
    ).all()

    by_phone: dict[str, list[dict[str, Any]]] = {}
    by_email: dict[str, list[dict[str, Any]]] = {}
    for jc, job, candidate in records:
        match = {
            "job_candidate_id": str(jc.id),
            "requisition_id": _row_requisition_id(jc, job, candidate) or "",
            "status": jc.recruitment_status,
            "phone": candidate.phone,
        }
        tail = _phone_tail(candidate.phone)
        if tail:
            by_phone.setdefault(tail, []).append(match)
        email = _text(candidate.email).lower()
        if email:
            by_email.setdefault(email, []).append(match)

    for row in rows:
        matches = by_phone.get(_phone_tail(row["candidate_number"])) or by_email.get(row["candidate_email"].lower())
        if not matches:
            continue
        # HireX stores "VEREQ1190" where the gateway sends 1190
        wanted = _digits(row["requisition_id"])
        same_requisition = [m for m in matches if wanted and _digits(m["requisition_id"]) == wanted]
        row["hirex"] = (same_requisition or matches)[0]


def get_interview_results(db: Session, start: date, end: date) -> dict[str, Any]:
    if end < start:
        raise ValueError("The end date must be on or after the start date.")
    if (end - start).days >= MAX_RANGE_DAYS:
        raise ValueError(f"Choose a range of {MAX_RANGE_DAYS} days or less.")

    # A key with the interviews:read scope; falls back to the main gateway key.
    key = settings.NMHIREX_INTERVIEWS_API_KEY.strip()
    client = WhatsAppGatewayClient(api_key=key) if key else None
    response = fetch_interview_results(
        {"startDate": start.isoformat(), "endDate": end.isoformat(), "pageSize": PAGE_SIZE},
        client=client,
    )

    rows = [_result_row(item) for item in response.get("data") or []]
    _link_hirex_candidates(db, rows)
    # The gateway returns everyone's interviews; keep only candidates in our database
    rows = [row for row in rows if row["hirex"]]
    rows.sort(key=lambda row: row["started_at"] or row["ended_at"], reverse=True)
    return {
        "start_date": start.isoformat(),
        "end_date": end.isoformat(),
        "total": len(rows),
        "results": rows,
    }
