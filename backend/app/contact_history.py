"""Contact History Manager business logic for NM-HireX.

Provides reusable functionality for:
1. Multi-number phone parsing, normalization, and candidate lookup.
2. Clearing candidate outreach history and resetting JobCandidate status to 'NEW'
   (reusing and extending reset_number.py logic).
3. Maintaining persistent search/reset history in `reset_phone_history` table.
4. Autocomplete suggestions for 2-3 digit prefixes.
5. Deletion/management of saved search history.
"""

from datetime import datetime
from uuid import UUID
from sqlalchemy import select, func, or_, delete
from sqlalchemy.orm import Session

from .models import Candidate, Job, JobCandidate, CandidateContact, CandidateClaim, ResetPhoneHistory, ist_now
from .tools_function import SCHEDULE_REMINDER_DAYS, _clean_whatsapp_phone


def normalize_phone_input(raw_phone: str) -> dict:
    """Normalize user input phone number into its constituent search formats."""
    raw = str(raw_phone or "").strip()
    digits = "".join(filter(str.isdigit, raw))
    clean = _clean_whatsapp_phone(raw)
    last10 = digits[-10:] if len(digits) >= 10 else digits

    # Canonical phone key for history uniqueness
    canonical = clean if clean else (last10 if last10 else raw)

    return {
        "raw": raw,
        "digits": digits,
        "clean": clean,
        "last10": last10,
        "canonical": canonical,
    }


def find_candidates_by_phone(db: Session, phone_input: str) -> list[Candidate]:
    """Search for Candidate records matching any common phone format."""
    parsed = normalize_phone_input(phone_input)
    raw = parsed["raw"]
    clean = parsed["clean"]
    digits = parsed["digits"]
    last10 = parsed["last10"]

    conditions = []
    if clean:
        conditions.append(Candidate.phone == clean)
    if raw:
        conditions.append(Candidate.phone == raw)
    if len(digits) >= 10:
        conditions.append(Candidate.phone == last10)
        conditions.append(Candidate.phone == f"+91{last10}")
        conditions.append(Candidate.phone == f"91{last10}")
        conditions.append(Candidate.phone.like(f"%{last10}%"))
    elif digits:
        conditions.append(Candidate.phone == digits)

    if not conditions:
        return []

    stmt = select(Candidate).where(or_(*conditions))
    candidates = list(db.scalars(stmt).all())

    # Deduplicate by candidate UUID
    unique_candidates = []    
    seen_ids = set()
    for cand in candidates:
        if cand.id not in seen_ids:
            seen_ids.add(cand.id)
            unique_candidates.append(cand)

    return unique_candidates


def record_phone_history(
    db: Session,
    phone_input: str,
    candidate_name: str | None = None,
    status: str | None = None,
    is_reset: bool = False,
) -> ResetPhoneHistory:
    """Persist or update a phone number in the reset_phone_history table."""
    parsed = normalize_phone_input(phone_input)
    canonical = parsed["canonical"]
    raw = parsed["raw"]

    if not canonical:
        return None

    # Check if entry already exists (check canonical, raw, or last10)
    existing = db.scalars(
        select(ResetPhoneHistory).where(
            (ResetPhoneHistory.phone == canonical) |
            (ResetPhoneHistory.raw_phone == raw) |
            (ResetPhoneHistory.phone == parsed["last10"])
        )
    ).first()

    if existing:
        if raw and not existing.raw_phone:
            existing.raw_phone = raw
        if candidate_name:
            existing.candidate_name = candidate_name
        if status:
            existing.last_status = status
        if is_reset:
            existing.reset_count = (existing.reset_count or 0) + 1
        existing.updated_at = ist_now()
        db.commit()
        db.refresh(existing)
        return existing

    new_entry = ResetPhoneHistory(
        phone=canonical,
        raw_phone=raw or canonical,
        candidate_name=candidate_name,
        last_status=status or "ENTERED",
        reset_count=1 if is_reset else 0,
        created_at=ist_now(),
        updated_at=ist_now(),
    )
    db.add(new_entry)
    try:
        db.commit()
        db.refresh(new_entry)
        return new_entry
    except Exception:
        db.rollback()
        # Fallback fetch in case of race condition
        return db.scalars(
            select(ResetPhoneHistory).where(ResetPhoneHistory.phone == canonical)
        ).first()


def lookup_candidate_contact_info(db: Session, phones: list[str]) -> list[dict]:
    """Look up candidate details, recruitment status, and contact history count for a list of phones."""
    results = []

    for raw_phone in phones:
        raw_phone_str = str(raw_phone).strip()
        if not raw_phone_str:
            continue

        parsed = normalize_phone_input(raw_phone_str)
        candidates = find_candidates_by_phone(db, raw_phone_str)

        if not candidates:
        # Candidate is not in database: do not save to history
            results.append({
                "phone": raw_phone_str,
                "clean_phone": parsed["clean"],
                "last10": parsed["last10"],
                "found": False,
                "candidate": None,
                "jobs": [],
                "total_contacts_count": 0,
                "message": f"Candidate Not Found: No candidate record exists with phone {raw_phone_str}",
            })
            continue

        for cand in candidates:
            # Fetch all job associations
            jcs = db.scalars(
                select(JobCandidate).where(JobCandidate.candidate_id == cand.id)
            ).all()

            jobs_data = []
            total_contacts = 0

            for jc in jcs:
                job = db.get(Job, jc.job_id) if jc.job_id else None
                contacts_count = (
                    db.query(func.count(CandidateContact.id))
                    .filter(CandidateContact.job_candidate_id == jc.id)
                    .scalar()
                    or 0
                )
                total_contacts += contacts_count

                jobs_data.append({
                    "job_candidate_id": str(jc.id),
                    "job_id": str(jc.job_id),
                    "job_title": job.title if job else "Untitled Position",
                    "requisition_id": jc.requisition_id or (job.requisition_id if job else cand.requisition_id),
                    "recruitment_status": jc.recruitment_status or "NEW",
                    "interview_scheduled_at": jc.interview_scheduled_at.isoformat() if jc.interview_scheduled_at else None,
                    "contact_count": contacts_count,
                    "reminder_24h_sent": jc.reminder_24h_sent,
                    "reminder_1h_sent": jc.reminder_1h_sent,
                    "schedule_reminder_count": jc.schedule_reminder_count or 0,
                    "schedule_reminder_limit": SCHEDULE_REMINDER_DAYS,
                })

            # Record in history as FOUND
            record_phone_history(
                db=db,
                phone_input=raw_phone_str,
                candidate_name=cand.name,
                status="FOUND",
                is_reset=False,
            )

            is_already_clean = (total_contacts == 0 and all((j.get("recruitment_status") or "NEW") == "NEW" for j in jobs_data))

            results.append({
                "phone": raw_phone_str,
                "clean_phone": parsed["clean"],
                "last10": parsed["last10"],
                "found": True,
                "is_already_reset": is_already_clean,
                "candidate": {
                    "id": str(cand.id),
                    "name": cand.name,
                    "email": cand.email,
                    "phone": cand.phone,
                    "current_company": cand.current_company,
                    "current_role": cand.current_role,
                    "total_experience_years": float(cand.total_experience_years) if cand.total_experience_years is not None else None,
                    "location": cand.location,
                    "requisition_id": cand.requisition_id,
                },
                "jobs": jobs_data,
                "total_contacts_count": total_contacts,
                "message": (
                    f"Candidate '{cand.name}' is already reset (0 contact logs, status 'NEW'). Ready for new outreach."
                    if is_already_clean
                    else f"Found candidate '{cand.name}' with {len(jobs_data)} job association(s) and {total_contacts} contact history log(s)."
                ),
            })

    return results


def reset_phones_contact_history(
    db: Session,
    target_phones: list[str] = None,
    clear_all: bool = False,
) -> dict:
    """Reset candidate contact history and return structured execution report.
    
    Reuses existing reset_number.py logic:
    1. If clear_all is True: deletes ALL CandidateContact records and resets all JobCandidate statuses to 'NEW'.
    2. If target_phones is given: deletes CandidateContact records associated with the matching candidates,
       and resets their JobCandidate statuses back to 'NEW'.
    3. If any phone is not found, marks it with a clear 'NOT_FOUND' message.
    4. Updates reset_phone_history persistent database records.
    """
    try:
        if clear_all:
            # 1. Delete all CandidateContact logs
            deleted_contacts = db.query(CandidateContact).delete(synchronize_session=False)

            # 2. Reset all JobCandidate statuses back to 'NEW'
            updated_jc = db.query(JobCandidate).update({
                JobCandidate.recruitment_status: "NEW",
                JobCandidate.reminder_24h_sent: False,
                JobCandidate.reminder_1h_sent: False,
                JobCandidate.schedule_reminder_count: 0,
                JobCandidate.last_schedule_reminder_at: None,
                JobCandidate.cta_status: None,
                JobCandidate.cta_http_status: None,
                JobCandidate.cta_error: None,
                JobCandidate.cta_attempted_at: None,
                JobCandidate.add_candidate_status: None,
                JobCandidate.add_candidate_http_status: None,
                JobCandidate.add_candidate_error: None,
                JobCandidate.add_candidate_attempted_at: None,
                JobCandidate.interview_scheduled_at: None,
                JobCandidate.reschedule_token: None,
            }, synchronize_session=False)

            db.commit()

            return {
                "success": True,
                "clear_all": True,
                "summary": {
                    "total_submitted": 0,
                    "total_found": 0,
                    "total_not_found": 0,
                    "contacts_deleted": deleted_contacts,
                    "job_candidates_reset": updated_jc,
                },
                "results": [],
                "message": f"Reset complete: Cleared all {deleted_contacts} contact logs and reset {updated_jc} job candidate records.",
            }

        if not target_phones:
            return {
                "success": False,
                "error": "No phone numbers provided to reset.",
                "summary": {
                    "total_submitted": 0,
                    "total_found": 0,
                    "total_not_found": 0,
                    "contacts_deleted": 0,
                    "job_candidates_reset": 0,
                },
                "results": [],
                "message": "No phone numbers provided.",
            }

        results = []
        total_contacts_deleted = 0
        total_jc_reset = 0
        found_count = 0
        not_found_count = 0

        for raw_phone in target_phones:
            raw_phone_str = str(raw_phone).strip()
            if not raw_phone_str:
                continue

            parsed = normalize_phone_input(raw_phone_str)
            candidates = find_candidates_by_phone(db, raw_phone_str)

            if not candidates:
                not_found_count += 1
                # Candidate is not in database: do not save to history
                results.append({
                    "phone": raw_phone_str,
                    "clean_phone": parsed["clean"],
                    "status": "NOT_FOUND",
                    "found": False,
                    "candidate_id": None,
                    "candidate_name": None,
                    "contacts_deleted": 0,
                    "job_candidates_reset": 0,
                    "message": f"Candidate Not Found: No candidate record exists with phone {raw_phone_str}",
                })
                continue

            for cand in candidates:
                found_count += 1
                # Fetch all job associations
                jcs = db.scalars(
                    select(JobCandidate).where(JobCandidate.candidate_id == cand.id)
                ).all()

                jc_ids = [jc.id for jc in jcs]
                num_deleted_contacts = 0

                if jc_ids:
                    # 1. Delete all contact records from candidate_contacts
                    num_deleted_contacts = db.query(CandidateContact).filter(
                        CandidateContact.job_candidate_id.in_(jc_ids)
                    ).delete(synchronize_session=False)

                    # Claims belong to the old replies; the candidate can be claimed afresh
                    db.query(CandidateClaim).filter(
                        CandidateClaim.job_candidate_id.in_(jc_ids)
                    ).delete(synchronize_session=False)

                    # 2. Reset JobCandidate recruitment_status back to 'NEW'
                    for jc in jcs:
                        jc.recruitment_status = "NEW"
                        jc.reminder_24h_sent = False
                        jc.reminder_1h_sent = False
                        jc.schedule_reminder_count = 0
                        jc.last_schedule_reminder_at = None
                        jc.cta_status = None
                        jc.cta_http_status = None
                        jc.cta_error = None
                        jc.cta_attempted_at = None
                        jc.add_candidate_status = None
                        jc.add_candidate_http_status = None
                        jc.add_candidate_error = None
                        jc.add_candidate_attempted_at = None
                        jc.interview_scheduled_at = None
                        jc.reschedule_token = None

                db.commit()

                total_contacts_deleted += num_deleted_contacts
                total_jc_reset += len(jcs)

                is_already_reset = (num_deleted_contacts == 0 and all(jc.recruitment_status == "NEW" for jc in jcs))
                if is_already_reset:
                    detail_msg = f"Candidate '{cand.name}' is already reset (0 contact logs, status is already 'NEW'). Ready for new outreach."
                    res_status = "ALREADY_RESET"
                else:
                    detail_msg = f"Reset complete for '{cand.name}': Cleared {num_deleted_contacts} contact log(s) and reset {len(jcs)} job candidate record(s) back to status 'NEW'."
                    res_status = "RESET_SUCCESS"

                # Update history
                record_phone_history(
                    db=db,
                    phone_input=raw_phone_str,
                    candidate_name=cand.name,
                    status=res_status,
                    is_reset=not is_already_reset,
                )

                results.append({
                    "phone": raw_phone_str,
                    "clean_phone": parsed["clean"],
                    "status": res_status,
                    "is_already_reset": is_already_reset,
                    "found": True,
                    "candidate_id": str(cand.id),
                    "candidate_name": cand.name,
                    "contacts_deleted": num_deleted_contacts,
                    "job_candidates_reset": len(jcs),
                    "message": detail_msg,
                })

        return {
            "success": True,
            "summary": {
                "total_submitted": len(target_phones),
                "total_found": found_count,
                "total_not_found": not_found_count,
                "contacts_deleted": total_contacts_deleted,
                "job_candidates_reset": total_jc_reset,
            },
            "results": results,
            "message": f"Operation finished: {found_count} candidate(s) found and reset ({total_contacts_deleted} contact log(s) cleared, {total_jc_reset} job(s) reset). {not_found_count} number(s) not found in database.",
        }

    except Exception as e:
        db.rollback()
        raise e


def get_phone_suggestions(db: Session, query_str: str, limit: int = 12) -> list[dict]:
    """Retrieve autocomplete suggestions matching the prefix or substring query from history & candidates."""
    q = str(query_str or "").strip()
    if not q:
        return []

    # Clean digits from query
    q_digits = "".join(filter(str.isdigit, q))
    suggestions = []
    seen_phones = set()

    # 1. Search in saved reset_phone_history
    history_conditions = [
        ResetPhoneHistory.phone.like(f"%{q}%"),
        ResetPhoneHistory.raw_phone.like(f"%{q}%"),
        ResetPhoneHistory.candidate_name.ilike(f"%{q}%"),
    ]
    if q_digits:
        history_conditions.append(ResetPhoneHistory.phone.like(f"%{q_digits}%"))

    history_entries = db.scalars(
        select(ResetPhoneHistory)
        .where(or_(*history_conditions))
        .order_by(ResetPhoneHistory.updated_at.desc())
        .limit(limit)
    ).all()

    for item in history_entries:
        key = item.phone or item.raw_phone
        if key and key not in seen_phones:
            seen_phones.add(key)
            suggestions.append({
                "phone": key,
                "raw_phone": item.raw_phone or key,
                "name": item.candidate_name,
                "source": "history",
                "last_status": item.last_status,
                "reset_count": item.reset_count,
            })

    # 2. Search in Candidate table
    candidate_conditions = [
        Candidate.phone.like(f"%{q}%"),
        Candidate.name.ilike(f"%{q}%"),
    ]
    if q_digits:
        candidate_conditions.append(Candidate.phone.like(f"%{q_digits}%"))

    candidate_entries = db.scalars(
        select(Candidate)
        .where(or_(*candidate_conditions))
        .order_by(Candidate.updated_at.desc())
        .limit(limit)
    ).all()

    for cand in candidate_entries:
        if cand.phone:
            parsed = normalize_phone_input(cand.phone)
            key = parsed["last10"] if len(parsed["digits"]) >= 10 else cand.phone
            if key not in seen_phones and cand.phone not in seen_phones:
                seen_phones.add(key)
                suggestions.append({
                    "phone": cand.phone,
                    "raw_phone": cand.phone,
                    "name": cand.name,
                    "source": "database",
                    "last_status": "EXISTS",
                    "reset_count": 0,
                })

    return suggestions[:limit]


def sync_outreached_candidates_to_history(db: Session) -> int:
    """Ensure all candidates who have been outreached or have contacted status are in reset_phone_history."""
    synced_count = 0
    try:
        # Find candidates who have candidate_contacts logs OR contacted recruitment status
        outreach_stmt = (
            select(Candidate.phone, Candidate.name)
            .join(JobCandidate, JobCandidate.candidate_id == Candidate.id)
            .outerjoin(CandidateContact, CandidateContact.job_candidate_id == JobCandidate.id)
            .where(
                or_(
                    CandidateContact.id.isnot(None),
                    JobCandidate.recruitment_status.in_(["CONTACTED", "INTERESTED", "NOT_INTERESTED", "SCHEDULED", "RESCHEDULED"])
                )
            )
            .distinct()
        )
        candidates_outreached = db.execute(outreach_stmt).all()
        for row in candidates_outreached:
            raw_phone, cand_name = row[0], row[1]
            if not raw_phone:
                continue
            parsed = normalize_phone_input(raw_phone)
            canonical = parsed["canonical"]
            if not canonical:
                continue

            existing = db.scalars(
                select(ResetPhoneHistory).where(
                    (ResetPhoneHistory.phone == canonical) |
                    (ResetPhoneHistory.raw_phone == raw_phone) |
                    (ResetPhoneHistory.phone == parsed["last10"])
                )
            ).first()

            if not existing:
                new_entry = ResetPhoneHistory(
                    phone=canonical,
                    raw_phone=raw_phone,
                    candidate_name=cand_name,
                    last_status="OUTREACHED",
                    reset_count=0,
                    created_at=ist_now(),
                    updated_at=ist_now(),
                )
                db.add(new_entry)
                synced_count += 1
            elif existing.last_status in ("ENTERED", "FOUND", None):
                existing.last_status = "OUTREACHED"
                if cand_name and not existing.candidate_name:
                    existing.candidate_name = cand_name
                existing.updated_at = ist_now()

        if synced_count > 0:
            db.commit()
    except Exception as exc:
        db.rollback()
        print(f"[ContactHistory] Outreach sync warning: {exc}")
    return synced_count


def get_saved_phone_history(db: Session, limit: int = 100) -> list[dict]:
    """Return all saved search history items ordered by most recently updated.
    
    Automatically syncs any candidate who has received outreach or has CONTACTED status.
    Purges and excludes any NOT_FOUND records so non-existent candidates never appear.
    """
    sync_outreached_candidates_to_history(db)

    # Purge any stale NOT_FOUND records from reset_phone_history
    try:
        db.query(ResetPhoneHistory).filter(ResetPhoneHistory.last_status == "NOT_FOUND").delete(synchronize_session=False)
        db.commit()
    except Exception:
        db.rollback()

    records = db.scalars(
        select(ResetPhoneHistory)
        .where(ResetPhoneHistory.last_status != "NOT_FOUND")
        .order_by(ResetPhoneHistory.updated_at.desc())
        .limit(limit)
    ).all()

    return [
        {
            "id": str(r.id),
            "phone": r.phone,
            "raw_phone": r.raw_phone or r.phone,
            "candidate_name": r.candidate_name,
            "last_status": r.last_status,
            "reset_count": r.reset_count,
            "created_at": r.created_at.isoformat() if r.created_at else None,
            "updated_at": r.updated_at.isoformat() if r.updated_at else None,
        }
        for r in records
    ]


def delete_saved_phone_history(db: Session, identifier: str) -> bool:
    """Delete a phone record from reset_phone_history by UUID, phone, or raw_phone."""
    ident = str(identifier).strip()
    if not ident:
        return False

    # Try UUID match first
    try:
        as_uuid = UUID(ident)
        record = db.get(ResetPhoneHistory, as_uuid)
        if record:
            db.delete(record)
            db.commit()
            return True
    except (ValueError, TypeError):
        pass

    # Try phone or raw_phone match
    parsed = normalize_phone_input(ident)
    record = db.scalars(
        select(ResetPhoneHistory).where(
            (ResetPhoneHistory.phone == ident) |
            (ResetPhoneHistory.raw_phone == ident) |
            (ResetPhoneHistory.phone == parsed["canonical"]) |
            (ResetPhoneHistory.phone == parsed["last10"])
        )
    ).first()

    if record:
        db.delete(record)
        db.commit()
        return True

    return False


def clear_all_saved_phone_history(db: Session) -> int:
    """Delete all records from reset_phone_history table."""
    count = db.query(ResetPhoneHistory).delete(synchronize_session=False)
    db.commit()
    return count


def delete_candidates_by_phone(db: Session, target_phones: list[str]) -> dict:
    """Permanently delete Candidate record(s) and all associated records from the database.

    Once deleted, any subsequent search or lookup for these phone numbers will return 'Candidate Not Found'.
    """
    results = []
    total_deleted = 0

    for raw_phone in target_phones:
        raw_phone_str = str(raw_phone).strip()
        if not raw_phone_str:
            continue

        candidates = find_candidates_by_phone(db, raw_phone_str)

        if not candidates:
            # Delete from reset_phone_history as well so non-existent numbers don't show
            delete_saved_phone_history(db, raw_phone_str)
            results.append({
                "phone": raw_phone_str,
                "found": False,
                "message": f"Candidate Not Found: No candidate record exists with phone {raw_phone_str}",
            })
            continue

        for cand in candidates:
            cand_name = cand.name
            cand_id = cand.id
            cand_phone = cand.phone

            # 1. Delete associated candidate_contacts
            jcs = db.scalars(select(JobCandidate).where(JobCandidate.candidate_id == cand_id)).all()
            jc_ids = [jc.id for jc in jcs]
            if jc_ids:
                db.query(CandidateContact).filter(CandidateContact.job_candidate_id.in_(jc_ids)).delete(synchronize_session=False)
                db.query(JobCandidate).filter(JobCandidate.id.in_(jc_ids)).delete(synchronize_session=False)

            # 2. Delete candidate record from candidates table
            db.delete(cand)
            total_deleted += 1

            # 3. Purge from saved phone history table so it doesn't linger in Saved Phone History
            delete_saved_phone_history(db, raw_phone_str)
            if cand_phone and cand_phone != raw_phone_str:
                delete_saved_phone_history(db, cand_phone)

            results.append({
                "phone": raw_phone_str,
                "found": True,
                "candidate_name": cand_name,
                "message": f"Permanently deleted candidate '{cand_name}' (Phone: {raw_phone_str}) from database.",
            })

    db.commit()

    return {
        "success": True,
        "total_deleted": total_deleted,
        "results": results,
        "message": f"Deleted {total_deleted} candidate record(s) from database. Any future search for these numbers will show 'Candidate Not Found'.",
    }

