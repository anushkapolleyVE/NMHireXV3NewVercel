# """NM-HireX Central API Routing Layer.

# This module exposes the complete FastAPI REST routing surface for NM-HireX:
# 1. Authentication (`/api/auth/*`): Recruiter registration, login, and JWT token issuance.
# 2. WhatsApp Webhooks (`/api/webhooks/whatsapp`): Receives inbound candidate messages, classifies intent,
#    and triggers automated scheduling link delivery.
# 3. Recruiter Pipeline & Jobs (`/api/user/*`, `/api/admin/*`): Dashboards, candidate management, status updates.
# 4. Candidate Self-Scheduling (`/api/scheduling/*`): Available date/time slot generator and slot booking
#    endpoint that calls the Virtual Employee Gateway (`/add-candidate`) to generate test URLs.
# 5. One-Click Rescheduling (`/api/reschedule/{token}`): Token-validated candidate rescheduling portal.
# 6. Candidate Outreach Ingestion (`/api/outreach/*`): Bulk candidate ingestion (`/send-array`) supporting
#    both automated WhatsApp outreach (`automate="yes"`) and manual review queues (`automate="no"`),
#    as well as manual batch dispatching (`/send-pending`).
# 7. Gateway Integration Endpoints (`/api/gateway/*`): Proxy endpoints for external integration gateway APIs.
# """

# from datetime import datetime, timedelta
# from pathlib import Path
# from uuid import UUID

# from fastapi import (
#     APIRouter,
#     Body,
#     Depends,
#     File,
#     Form,
#     Header,
#     HTTPException,
#     Query,
#     Request,
#     UploadFile,
# )
# from fastapi.security import OAuth2PasswordRequestForm
# from pydantic import BaseModel, Field
# from sqlalchemy import select
# from sqlalchemy.orm import Session

# from .auth import (
#     create_access_token,
#     get_current_user,
#     hash_password,
#     verify_password,
# )
# from .config import settings
# from .database import get_db
# from .models import Job, JobCandidate, User
# from .tools_function import (
#     _find_matching_candidates,
#     get_job_candidates,
#     get_outreach_candidates,
#     get_user_dashboard,
#     get_user_job_candidates,
#     get_user_jobs,
#     handle_whatsapp_webhook,
#     schedule_candidate_interview,
#     send_naukri_outreach_array,
#     update_candidate_status,
#     bulk_update_candidate_status,
#     get_all_candidates,
#     get_pending_outreach_candidates,
#     send_pending_outreach_candidates,
# )

# # Main router for all application API endpoints with common prefix
# router = APIRouter(prefix="/api")


# # ============================================================
# # REQUEST SCHEMAS (Pydantic Models)
# # ============================================================
# class ScheduleInterviewRequest(BaseModel):
#     """Payload schema for manually scheduling an interview slot."""
#     scheduled_at: datetime = Field(description="Target interview appointment timestamp in IST/ISO format.")
#     interview_link: str | None = Field(default=None, description="Optional custom interview URL.")


# class InterviewStatusRequest(BaseModel):
#     """Payload schema for updating a candidate interview progress status."""
#     status: str = Field(description="New status string (e.g. 'SCHEDULED', 'COMPLETED', 'NO_SHOW').")


# class CandidateStatusRequest(BaseModel):
#     """Payload schema for single candidate recruitment status transition."""
#     status: str = Field(description="Target recruitment status (e.g. 'CONTACTED', 'REJECTED').")
#     target_phone: str | None = Field(default=None, description="Optional override phone for test dispatch.")


# class BulkCandidateStatusRequest(BaseModel):
#     """Payload schema for batch updating multiple candidate statuses simultaneously."""
#     candidate_ids: list[UUID] = Field(description="Array of candidate UUIDs to update.")
#     status: str = Field(default="CONTACTED", description="Status to apply across all candidates.")
#     target_phone: str | None = Field(default=None, description="Optional override phone for testing.")


# class RequisitionJobRequest(BaseModel):
#     """Payload schema for requisition number lookups."""
#     vereq_number: str = Field(min_length=1, description="Virtual Employee requisition identifier.")


# class RescheduleRequest(BaseModel):
#     """Payload schema for candidate interview rescheduling requests."""
#     new_date: str = Field(description="Selected new calendar date (YYYY-MM-DD).")
#     new_time: str = Field(description="Selected new time slot (HH:mm AM/PM).")
#     timezone: str = Field(default="Asia/Kolkata", description="Candidate local timezone identifier.")


# class NaukriCandidateItem(BaseModel):
#     """Schema representing an individual candidate entry in outreach imports."""
#     no: int | str | None = Field(default=None, description="Candidate serial number or phone index.")
#     name: str = Field(description="Candidate full name.")
#     role: str = Field(description="Target job title or role.")
#     phone: str = Field(description="Contact mobile number.")


# class NaukriOutreachRequest(BaseModel):
#     """Payload schema for structured candidate array outreach imports."""
#     job_id: UUID = Field(description="Job requisition UUID.")
#     candidates: list[NaukriCandidateItem] = Field(description="List of candidate records to process.")
#     company_name: str | None = Field(default=None, description="Display company name for WhatsApp template.")


# # ============================================================
# # HEALTH CHECK
# # ============================================================
# @router.get("/health")
# def health():
#     """Service health and liveness probe endpoint.

#     Returns:
#         dict: Service status confirmation.
#     """
#     return {"status": "ok", "service": "NM-HireX"}


# # ============================================================
# # AUTHENTICATION & RECRUITER ONBOARDING
# # ============================================================
# @router.post("/auth/register")
# def register(
#     name: str = Form(..., description="Recruiter full display name."),
#     email: str = Form(..., description="Unique email address."),
#     password: str = Form(..., description="Account password (minimum 8 characters)."),
#     db: Session = Depends(get_db),
# ):
#     """Register a new recruiter account in NM-HireX.

#     Detailed Functionality:
#     - Normalizes and validates email address.
#     - Enforces minimum 8-character password constraint.
#     - Prevents duplicate registration if email already exists in `users` table.
#     - Hashes password using bcrypt.
#     - Inserts new User with role 'RECRUITER' and status 'APPROVED'.

#     Returns:
#         dict: Success message and public user profile summary.

#     Raises:
#         HTTPException(400): If password is too short or email is already registered.
#     """
#     email = email.strip().lower()

#     if len(password) < 8:
#         raise HTTPException(
#             status_code=400,
#             detail="Password must be at least 8 characters",
#         )

#     if db.query(User).filter(User.email == email).first():
#         raise HTTPException(
#             status_code=400,
#             detail="Email already registered",
#         )

#     user = User(
#         name=name.strip(),
#         email=email,
#         password_hash=hash_password(password),
#         role="RECRUITER",
#         status="APPROVED",
#         is_active=True,
#     )

#     db.add(user)
#     db.commit()
#     db.refresh(user)

#     return {
#         "message": "User registered successfully",
#         "user": {
#             "id": str(user.id),
#             "name": user.name,
#             "email": user.email,
#             "role": user.role,
#         },
#     }


# @router.post("/auth/login")
# def login(
#     form_data: OAuth2PasswordRequestForm = Depends(),
#     db: Session = Depends(get_db),
# ):
#     """Authenticate recruiter credentials and issue a signed JWT access token.

#     Detailed Functionality:
#     - Verifies user email existence in `users` table.
#     - Validates account active state (`is_active == True`).
#     - Validates password hash using constant-time bcrypt verification.
#     - Issues JWT access token encoded with user claims (`sub`, `email`, `role`, `exp`).

#     Returns:
#         dict: Access token, token type ('bearer'), and user profile metadata.

#     Raises:
#         HTTPException(401): If credentials do not match or user does not exist.
#         HTTPException(403): If user account is inactive or suspended.
#     """
#     email = form_data.username.strip().lower()
#     user = db.query(User).filter(User.email == email).first()

#     if (
#         not user
#         or not user.is_active
#         or not user.password_hash
#         or not verify_password(form_data.password, user.password_hash)
#     ):
#         raise HTTPException(
#             status_code=401,
#             detail="Invalid email or password",
#             headers={"WWW-Authenticate": "Bearer"},
#         )

#     if user.status not in {"APPROVED", "ACTIVE", "PENDING"}:
#         raise HTTPException(
#             status_code=403,
#             detail="User account is not active",
#         )

#     return {
#         "access_token": create_access_token(user),
#         "token_type": "bearer",
#         "user": {
#             "id": str(user.id),
#             "name": user.name,
#             "email": user.email,
#             "role": user.role,
#         },
#     }


# # @router.get("/auth/me")
# # def me(user: User = Depends(get_current_user)):
# #     return {
# #         "id": str(user.id),
# #         "name": user.name,
# #         "email": user.email,
# #         "role": user.role,
# #         "status": user.status,
# #         "is_active": user.is_active,
# #     }





# # ============================================================
# # EXTERNAL RESUME MATCHING API - API 1
# # ============================================================
# # @router.get("/resume-matching/requisitions")
# # def api_resume_matching_requisitions(
# #     status: str | None = Query("open"),
# #     department: str | None = Query(None),
# #     q: str | None = Query(None),
# #     # Backward-compatible alias; it is translated to the external API's `q`.
# #     search: str | None = Query(None, include_in_schema=False),
# #     period: str | None = Query(None),
# #     created_from: str | None = Query(None),
# #     created_to: str | None = Query(None),
# #     sort: str | None = Query("status"),
# #     limit: int = Query(50, ge=1, le=200),
# #     offset: int = Query(0, ge=0),
# #     include: str | None = Query(None),
# #     user: User = Depends(get_current_user),
# # ):
# #     try:
# #         effective_q = q or search
# #         effective_include = include if include in {None, "details"} else None

# #         return {
# #             "success": True,
# #             "data": get_resume_matching_requisitions(
# #                 status=status,
# #                 department=department,
# #                 q=effective_q,
# #                 period=period,
# #                 created_from=created_from,
# #                 created_to=created_to,
# #                 sort=sort,
# #                 limit=limit,
# #                 offset=offset,
# #                 include=effective_include,
# #                 end_user=user.email,
# #             ),
# #         }
# #     except Exception as exc:
# #         raise HTTPException(
# #             status_code=502,
# #             detail=str(exc),
# #         )


# # ============================================================
# # CREATE A LOCAL JOB FROM ONE VEREQ
# # ============================================================
# # @router.post("/resume-matching/requisitions/{vereq_number}/create-job")
# # def api_create_job_from_vereq(
# #     vereq_number: str,
# #     user: User = Depends(get_current_user),
# #     db: Session = Depends(get_db),
# # ):
# #     if user.role == "ADMIN":
# #         raise HTTPException(
# #             status_code=403,
# #             detail="Admin cannot create jobs",
# #         )

# #     try:
# #         job = create_job_from_resume_matching_requisition(
# #             db=db,
# #             user_id=user.id,
# #             vereq_number=vereq_number,
# #             end_user=user.email,
# #         )
# #         return {
# #             "success": True,
# #             "job_id": str(job.id),
# #             "vereq_number": vereq_number,
# #             "title": job.title,
# #         }
# #     except ValueError as exc:
# #         raise HTTPException(
# #             status_code=400,
# #             detail=str(exc),
# #         )
# #     except Exception as exc:
# #         db.rollback()
# #         raise HTTPException(
# #             status_code=502,
# #             detail=str(exc),
# #         )


# # ============================================================
# # EXTERNAL RESUME MATCHING API - API 2
# # This is the point where the score/rank enters NM-HireX.
# # ============================================================
# # @router.post("/jobs/{job_id}/resume-matching")
# # def api_resume_matching(
# #     job_id: UUID,
# #     vereq_number: str,
# #     user: User = Depends(get_current_user),
# #     db: Session = Depends(get_db),
# # ):
# #     job = db.get(Job, job_id)
# #     if not job:
# #         raise HTTPException(status_code=404, detail="Job not found")

# #     if user.role != "ADMIN" and job.created_by != user.id:
# #         raise HTTPException(status_code=403, detail="Not your job")

# #     try:
# #         result = sync_resume_matching_candidates(
# #             db=db,
# #             job_id=job_id,
# #             vereq_number=vereq_number,
# #             top_n=100,
# #             poll=True,
# #             end_user=user.email,
# #         )
# #         return {
# #             "success": True,
# #             "message": "External matches saved successfully",
# #             "data": result,
# #         }
# #     except Exception as exc:
# #         db.rollback()
# #         raise HTTPException(
# #             status_code=502,
# #             detail=str(exc),
# #         )





# # ============================================================
# # CANDIDATES
# # ============================================================
# # @router.get("/jobs/{job_id}/candidates")
# # def api_job_candidates(
# #     job_id: UUID,
# #     limit: int = Query(50, ge=1, le=100),
# #     user: User = Depends(get_current_user),
# #     db: Session = Depends(get_db),
# # ):
# #     job = db.get(Job, job_id)
# #     if not job:
# #         raise HTTPException(status_code=404, detail="Job not found")

# #     if user.role != "ADMIN" and job.created_by != user.id:
# #         raise HTTPException(status_code=403, detail="Not your job")

# #     return {
# #         "success": True,
# #         "data": get_job_candidates(db, job_id, limit=limit),
# #     }


# # ============================================================
# # TOP 50 -> HISTORY CHECK -> WHATSAPP
# # ============================================================
# # @router.post("/jobs/{job_id}/outreach")
# # def api_outreach(
# #     job_id: UUID,
# #     limit: int = Query(50, ge=1, le=50),
# #     user: User = Depends(get_current_user),
# #     db: Session = Depends(get_db),
# # ):
# #     job = db.get(Job, job_id)
# #     if not job:
# #         raise HTTPException(status_code=404, detail="Job not found")

# #     if user.role != "ADMIN" and job.created_by != user.id:
# #         raise HTTPException(status_code=403, detail="Not your job")

# #     return send_top_outreach(
# #         db=db,
# #         job_id=job_id,
# #         limit=limit,
# #     )


# # ============================================================
# # WHATSAPP WEBHOOK INGRESS
# # ============================================================
# @router.post("/webhooks/whatsapp")
# def api_whatsapp_webhook(
#     payload: dict,
#     x_webhook_secret: str | None = Header(
#         default=None,
#         alias="X-Webhook-Secret",
#         description="Optional shared secret header for verifying webhook authenticity.",
#     ),
#     db: Session = Depends(get_db),
# ):
#     """Receive and process inbound WhatsApp webhook payloads from the NMVE integration.

#     Detailed Functionality:
#     - Validates optional `X-Webhook-Secret` header if configured in settings.
#     - Extracts candidate phone number and inbound reply text.
#     - Classifies candidate reply intent (e.g. 'INTERESTED', 'NOT_INTERESTED').
#     - If 'INTERESTED', automatically dispatches the interview scheduling link (CTA).
#     - If 'NOT_INTERESTED', records decline status and sends polite acknowledgment.
#     - Logs all messages and delivery receipts in the `candidate_contacts` table.

#     Returns:
#         dict: Ingestion summary with classification intent and matched candidate IDs.
#     """
#     print("="*50)
#     print("WHATSAPP WEBHOOK RECEIVED!")
#     print(f"PAYLOAD: {payload}")
#     print("="*50)

#     if settings.WEBHOOK_SECRET:
#         if x_webhook_secret != settings.WEBHOOK_SECRET:
#             raise HTTPException(
#                 status_code=401,
#                 detail="Invalid webhook secret",
#             )

#     return handle_whatsapp_webhook(
#         db=db,
#         payload=payload,
#     )


# # ============================================================
# # USER & ADMIN VIEWS (Jobs, Candidates, Dashboards)
# # ============================================================
# @router.get("/user/jobs")
# def api_user_jobs(
#     user: User = Depends(get_current_user),
#     db: Session = Depends(get_db),
# ):
#     """List all job requisitions created by the currently authenticated recruiter.

#     Returns:
#         list[dict]: Array of job definitions belonging to the current user.
#     """
#     return get_user_jobs(db, user.id)


# @router.post("/user/jobs/{job_id}/candidates/{candidate_id}/status")
# def api_update_candidate_status(
#     job_id: UUID,
#     candidate_id: UUID,
#     data: CandidateStatusRequest,
#     user: User = Depends(get_current_user),
#     db: Session = Depends(get_db),
# ):
#     """Update a candidate's recruitment lifecycle status for a job opening.

#     Detailed Functionality:
#     - Validates that the job exists and belongs to the authenticated user (or user is ADMIN).
#     - If transitioned to 'CONTACTED', automatically sends the initial WhatsApp template.

#     Returns:
#         dict: Success status and updated candidate status details.

#     Raises:
#         HTTPException(403): If the user does not have permission to modify the job.
#         HTTPException(404): If the job requisition is not found.
#     """
#     job = db.get(Job, job_id)
#     if not job:
#         raise HTTPException(status_code=404, detail="Job not found")

#     if user.role != "ADMIN" and job.created_by != user.id:
#         raise HTTPException(status_code=403, detail="Not your job")

#     try:
#         return {
#             "success": True,
#             "data": update_candidate_status(
#                 db=db,
#                 job_id=job_id,
#                 candidate_id=candidate_id,
#                 status=data.status,
#                 target_phone=data.target_phone,
#             ),
#         }
#     except ValueError as exc:
#         raise HTTPException(status_code=400, detail=str(exc))


# @router.post("/user/jobs/{job_id}/candidates/bulk-status")
# def api_bulk_update_candidate_status(
#     job_id: UUID,
#     data: BulkCandidateStatusRequest,
#     user: User = Depends(get_current_user),
#     db: Session = Depends(get_db),
# ):
#     """Batch-update recruitment status for multiple candidates associated with a job.

#     Returns:
#         dict: Summary containing counts of successful updates and individual results.
#     """
#     job = db.get(Job, job_id)
#     if not job:
#         raise HTTPException(status_code=404, detail="Job not found")

#     if user.role != "ADMIN" and job.created_by != user.id:
#         raise HTTPException(status_code=403, detail="Not your job")

#     try:
#         return {
#             "success": True,
#             "data": bulk_update_candidate_status(
#                 db=db,
#                 job_id=job_id,
#                 candidate_ids=data.candidate_ids,
#                 status=data.status,
#                 target_phone=data.target_phone,
#             ),
#         }
#     except ValueError as exc:
#         raise HTTPException(status_code=400, detail=str(exc))


# @router.get("/user/jobs/{job_id}/candidates")
# def api_user_candidates(
#     job_id: UUID,
#     user: User = Depends(get_current_user),
#     db: Session = Depends(get_db),
# ):
#     """List ranked and shortlisted candidates for a recruiter's job requisition.

#     Returns:
#         list[dict]: Array of candidate profiles ranked by matching score.
#     """
#     try:
#         return get_user_job_candidates(db, user.id, job_id)
#     except PermissionError:
#         raise HTTPException(status_code=403, detail="Not your job")


# @router.get("/user/dashboard")
# def api_user_dashboard(
#     user: User = Depends(get_current_user),
#     db: Session = Depends(get_db),
# ):
#     """Retrieve recruiter dashboard metrics, funnel conversion KPIs, and recent candidates.

#     Returns:
#         dict: Aggregate statistics (invites sent, interested, scheduled, delivery rates).
#     """
#     return get_user_dashboard(db, user.id)


# @router.get("/user/outreach")
# def api_user_outreach(
#     candidate_id: UUID | None = None,
#     user: User = Depends(get_current_user),
#     db: Session = Depends(get_db),
# ):
#     """Retrieve all candidates actively engaged in the WhatsApp outreach pipeline.

#     Returns:
#         list[dict]: Candidate pipeline records with latest inbound reply and delivery statuses.
#     """
#     return get_outreach_candidates(db, user.id, candidate_id=candidate_id)


# @router.get("/user/candidates")
# def api_user_all_candidates(
#     user: User = Depends(get_current_user),
#     db: Session = Depends(get_db),
# ):
#     """Retrieve unique candidates progressing through active interview stages.

#     Returns:
#         list[dict]: Array of distinct candidate profiles currently in interview workflow.
#     """
#     return get_all_candidates(db, user.id)

# # ============================================================
# # CANDIDATE SELF-SCHEDULING & RESCHEDULING ENGINE
# # ============================================================
# class ScheduleConfirmRequest(BaseModel):
#     """Payload schema for candidate interview slot confirmation."""
#     job_candidate_id: UUID = Field(description="Target JobCandidate schedule record UUID.")
#     interview_date: str = Field(description="Selected interview date (YYYY-MM-DD).")
#     interview_time: str = Field(description="Selected interview time (e.g. '11:00 AM' or '14:30').")
#     timezone: str = Field(default="Asia/Kolkata", description="Candidate local timezone identifier.")


# def parse_interview_datetime(
#     date_str: str,
#     time_str: str,
#     timezone_name: str = "Asia/Kolkata",
# ) -> datetime:
#     """Robustly parse date and time strings and return naive IST (Asia/Kolkata) datetime.

#     Detailed Functionality:
#     - Normalizes date and time strings.
#     - Sequentially attempts parsing against standard date formats:
#       * '%Y-%m-%d %I:%M %p'
#       * '%Y-%m-%d %I:%M%p'
#       * '%Y-%m-%d %H:%M:%S'
#       * '%Y-%m-%d %H:%M'
#       * '%Y-%m-%d %I %p'
#     - Falls back to `dateutil.parser` for any non-standard locale formats.
#     - Converts from the input timezone (default IST) to naive IST wall-clock time so
#       PostgreSQL stores IST directly without shifting to UTC.

#     Parameters:
#         date_str (str): Calendar date string.
#         time_str (str): Time string.
#         timezone_name (str): Source IANA timezone name (defaults to 'Asia/Kolkata').

#     Returns:
#         datetime: Naive Python datetime in IST (Asia/Kolkata).

#     Raises:
#         HTTPException(400): If the format cannot be parsed.
#     """
#     from zoneinfo import ZoneInfo
#     IST = ZoneInfo("Asia/Kolkata")
#     try:
#         src_tz = ZoneInfo(timezone_name or "Asia/Kolkata")
#     except Exception:
#         src_tz = IST

#     time_clean = time_str.strip().upper()
#     combined = f"{date_str.strip()} {time_clean}"

#     formats = [
#         "%Y-%m-%d %I:%M %p",
#         "%Y-%m-%d %I:%M%p",
#         "%Y-%m-%d %H:%M:%S",
#         "%Y-%m-%d %H:%M",
#         "%Y-%m-%d %I %p",
#         "%Y-%m-%d %I%p",
#     ]
#     for fmt in formats:
#         try:
#             naive_dt = datetime.strptime(combined, fmt)
#             return naive_dt.replace(tzinfo=src_tz).astimezone(IST).replace(tzinfo=None)
#         except ValueError:
#             pass

#     try:
#         from dateutil import parser
#         naive_dt = parser.parse(f"{date_str} {time_str}")
#         if naive_dt.tzinfo is None:
#             naive_dt = naive_dt.replace(tzinfo=src_tz)
#         return naive_dt.astimezone(IST).replace(tzinfo=None)
#     except Exception:
#         pass

#     raise HTTPException(status_code=400, detail=f"Invalid date/time format: '{date_str}' '{time_str}'")


# @router.get("/scheduling/dates")
# def api_scheduling_dates(timezone: str | None = "Asia/Kolkata"):
#     """Generate available interview dates starting from today in the candidate's timezone.

#     Detailed Functionality:
#     - Resolves candidate timezone using `zoneinfo.ZoneInfo` (defaulting to 'Asia/Kolkata').
#     - Returns a list of the next 7 consecutive dates available for booking.

#     Returns:
#         dict: List of ISO date strings (`{"dates": [{"date": "2026-11-10"}, ...]}`).
#     """
#     from datetime import datetime, timedelta
#     from zoneinfo import ZoneInfo
#     tz_name = timezone or "Asia/Kolkata"
#     try:
#         tz = ZoneInfo(tz_name)
#     except Exception:
#         tz = ZoneInfo("Asia/Kolkata")

#     today = datetime.now(tz).date()
#     dates = []
#     # Provide next 7 days starting from today in candidate's timezone
#     for i in range(0, 8):
#         d = today + timedelta(days=i)
#         dates.append({"date": d.isoformat()})
#     return {"dates": dates}


# @router.get("/scheduling/slots")
# def api_scheduling_slots(
#     date: str | None = None,
#     timezone: str | None = "Asia/Kolkata",
# ):
#     """Generate available 30-minute time slots for a given date in the candidate's timezone.

#     Detailed Functionality:
#     - Generates 30-minute interview intervals across 24 hours (e.g. '09:00 AM', '09:30 AM').
#     - If the requested date is today in the candidate's timezone, filters out time slots
#       that have already elapsed in wall-clock time.
#     - If the date is entirely in the past, returns an empty slot list.

#     Returns:
#         dict: List of formatted slot strings (`{"slots": ["10:00 AM", "10:30 AM", ...]}`).
#     """
#     from zoneinfo import ZoneInfo
#     tz_name = timezone or "Asia/Kolkata"
#     try:
#         tz = ZoneInfo(tz_name)
#     except Exception:
#         tz = ZoneInfo("Asia/Kolkata")

#     now = datetime.now(tz)
#     today_str = now.strftime("%Y-%m-%d")

#     slots = []
#     for hour in range(24):
#         for minute in (0, 30):
#             # If the requested date is today in the candidate's timezone, filter out past slots
#             if date == today_str:
#                 slot_dt = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
#                 # Filter out any slot that has already passed (or is right now)
#                 if slot_dt <= now:
#                     continue
#             elif date and date < today_str:
#                 # If the entire date is in the past, no slots are available
#                 continue

#             h12 = hour % 12
#             if h12 == 0:
#                 h12 = 12
#             ampm = "AM" if hour < 12 else "PM"
#             slots.append(f"{h12:02d}:{minute:02d} {ampm}")
#     return {"slots": slots}


# @router.post("/scheduling/confirm")
# def api_scheduling_confirm(
#     req: ScheduleConfirmRequest,
#     db: Session = Depends(get_db)
# ):
#     """Confirm a candidate's selected interview appointment slot.

#     Detailed Workflow:
#     1. Validation: Parses datetime and verifies that the selected appointment is in the future.
#     2. Gateway Registration & Link Creation:
#        - Calls the external Virtual Employee Gateway write API (`add_candidate`) using Key 2.
#        - Resolves `requisition_id` and `request_id` from DB records (`JobCandidate` / `Candidate` / `Job`).
#        - Captures the generated `registrationUrl` (custom assessment test link).
#        - Persists `registrationUrl` to `job_candidates.registration_url`.
#     3. Interview Scheduling:
#        - Calls `schedule_candidate_interview()`.
#        - Issues single-use `reschedule_token`.
#        - Sets `recruitment_status = 'INTERVIEW_SCHEDULED'`.
#        - Normalizes test link to `https://interview.teckvalley.com/` if no custom URL returned.
#     4. WhatsApp Confirmation:
#        - Dispatches WhatsApp confirmation to the candidate via Key 1 containing test link and reschedule URL.

#     Returns:
#         dict: Confirmation payload with meeting link and formatted scheduled time.
#     """
#     from zoneinfo import ZoneInfo
#     from .tools_function import schedule_candidate_interview
    
#     dt = parse_interview_datetime(req.interview_date, req.interview_time, req.timezone)
    
#     # Validate that the selected interview time is in the future (IST wall-clock comparison)
#     now_ist = datetime.now(ZoneInfo("Asia/Kolkata")).replace(tzinfo=None)
#     if dt <= now_ist:
#         raise HTTPException(
#             status_code=400,
#             detail="Cannot schedule an interview in the past. Please select a future time slot."
#         )

#     # -------------------------------------------------------------
#     # Call WhatsApp Gateway /add-candidate and use registrationUrl
#     # in place of Teams meeting link (dont send teams now)
#     # -------------------------------------------------------------
#     meeting_url = None
#     from .models import JobCandidate, Candidate, Job
#     from .gateway_service import add_candidate
    
#     jc = db.get(JobCandidate, req.job_candidate_id)
#     cand = db.get(Candidate, jc.candidate_id) if jc else None
#     job = db.get(Job, jc.job_id) if jc and jc.job_id else None

#     if cand:
#         try:
#             cand_name = cand.name or "Candidate"
#             cand_phone = cand.phone or ""
#             cand_email = cand.email or f"{cand_phone or 'candidate'}@nmhirex.com"
#             cand_company = cand.current_company or ""
#             cand_role = cand.current_role or (job.title if job else "")
            
#             # Resolve requisition_id and request_id from database (do not use candidate table id)
#             db_requisition_id = (
#                 (jc.requisition_id.strip() if jc and jc.requisition_id else "")
#                 or (cand.requisition_id.strip() if cand and cand.requisition_id else "")
#                 or (job.requisition_id.strip() if job and job.requisition_id else "")
#             )
#             requisition_id = db_requisition_id or str(getattr(settings, "NMHIREX_DEFAULT_REQUISITION_ID", 506))
#             request_id = (jc.request_id.strip() if jc and jc.request_id else "") or str(jc.id)

#             # Store/sync request_id and requisition_id for this candidate in the database
#             jc.request_id = request_id
#             jc.requisition_id = requisition_id
#             if db_requisition_id and not cand.requisition_id:
#                 cand.requisition_id = db_requisition_id
#             db.commit()

#             cand_exp_val = ""
#             if cand.total_experience_years is not None:
#                 cand_exp_val = str(cand.total_experience_years).rstrip("0").rstrip(".")

#             gw_payload = {
#                 "user_name": cand_name,
#                 "email": cand_email,
#                 "contact_no": cand_phone,
#                 "current_company": cand_company,
#                 "interview_date": dt.strftime("%Y-%m-%d"),
#                 "interview_time": dt.strftime("%H:%M"),
#                 "experience": cand_exp_val,
#                 "technical_round": 1,
#                 "one2one_round": 1,
#                 "comm_skill_rating": 4,
#                 "cultural_fit_rating": 4,
#                 "operation": "addcandidate",
#                 "request_id": request_id,
#                 "requisition_id": requisition_id,
#                 "job_role": cand_role,
#             }
#             gw_res = add_candidate(gw_payload)
#             meeting_url = gw_res.get("registrationUrl")
#             if meeting_url:
#                 jc.registration_url = meeting_url
#                 db.commit()
#         except Exception as gw_err:
#             import logging
#             logging.getLogger("nmhirex").warning("Gateway add_candidate failed during slot confirmation: %s", gw_err)

#     # Send registrationUrl / test URL in place of Teams link (do not send teams)
#     interview_link = meeting_url or "https://interview.teckvalley.com/"
#     teams_link = interview_link
    
#     res = schedule_candidate_interview(
#         db=db,
#         job_candidate_id=req.job_candidate_id,
#         scheduled_at=dt,
#         interview_link=teams_link,
#         is_reschedule=False,
#     )
    
#     return {
#         "success": True, 
#         "data": {
#             "link": teams_link,
#             "scheduled_at": dt.strftime("%Y-%m-%dT%H:%M:%S")
#         }
#     }


# @router.get("/reschedule/{token}")
# def api_get_reschedule_details(token: str, db: Session = Depends(get_db)):
#     """Fetch existing interview details for a candidate accessing the reschedule portal.

#     Detailed Functionality:
#     - Validates that the single-use `reschedule_token` exists and has not already been used.
#     - Retrieves candidate name, job title, and current appointment timestamp.

#     Returns:
#         dict: Existing interview details for display on `/reschedule/{token}`.

#     Raises:
#         HTTPException(404): If token is expired or invalid.
#     """
#     from .models import JobCandidate, Candidate, Job
#     from .tools_function import _to_naive_ist
#     jc = db.query(JobCandidate).filter(JobCandidate.reschedule_token == token).first()
#     if not jc:
#         raise HTTPException(
#             status_code=404,
#             detail="This reschedule link has already been used or is expired. Interviews can only be rescheduled once."
#         )
        
#     candidate = db.get(Candidate, jc.candidate_id)
#     job = db.get(Job, jc.job_id)
    
#     return {
#         "success": True,
#         "data": {
#             "candidate_name": candidate.name if candidate else "Candidate",
#             "job_title": job.title if job else "Interview",
#             "current_scheduled_at": (
#                 _to_naive_ist(jc.interview_scheduled_at).strftime("%Y-%m-%dT%H:%M:%S")
#                 if jc.interview_scheduled_at
#                 else None
#             ),
#             "interview_link": jc.interview_link or f"https://teams.microsoft.com/l/meetup-join/nmhirex-{jc.id}"
#         }
#     }


# @router.post("/reschedule/{token}")
# def api_post_reschedule(token: str, req: RescheduleRequest, db: Session = Depends(get_db)):
#     """Submit a new interview appointment time via candidate one-click rescheduling.

#     Detailed Functionality:
#     - Validates single-use `reschedule_token`.
#     - Parses new date and time, verifying it is strictly in the future.
#     - Updates `interview_scheduled_at` timestamp.
#     - Resets reminder flags (`reminder_24h_sent = False`, `reminder_1h_sent = False`).
#     - Invalidates `reschedule_token = None` (enforcing single-reschedule policy).
#     - Dispatches WhatsApp rescheduling confirmation message.

#     Returns:
#         dict: Success message with updated appointment datetime and meeting link.

#     Raises:
#         HTTPException(400): If new appointment time is in the past.
#         HTTPException(404): If token is invalid or already consumed.
#     """
#     from zoneinfo import ZoneInfo
#     from .models import JobCandidate
#     from .tools_function import schedule_candidate_interview
    
#     jc = db.query(JobCandidate).filter(JobCandidate.reschedule_token == token).first()
#     if not jc:
#         raise HTTPException(
#             status_code=404,
#             detail="This reschedule link has already been used or is expired. Interviews can only be rescheduled once."
#         )
        
#     dt = parse_interview_datetime(req.new_date, req.new_time, req.timezone)
    
#     # Validate that the selected reschedule time is in the future (IST wall-clock comparison)
#     now_ist = datetime.now(ZoneInfo("Asia/Kolkata")).replace(tzinfo=None)
#     if dt <= now_ist:
#         raise HTTPException(
#             status_code=400,
#             detail="Cannot schedule an interview in the past. Please select a future time slot."
#         )

#     existing_link = jc.interview_link
#     if existing_link and "teams.microsoft.com" in existing_link:
#         existing_link = None
#     teams_link = existing_link or "https://interview.teckvalley.com/"
    
#     res = schedule_candidate_interview(
#         db=db,
#         job_candidate_id=jc.id,
#         scheduled_at=dt,
#         interview_link=teams_link,
#         is_reschedule=True,
#     )
    
#     return {
#         "success": True,
#         "message": "Interview rescheduled successfully",
#         "data": {
#             "link": teams_link,
#             "scheduled_at": dt.strftime("%Y-%m-%dT%H:%M:%S"),
#         }
#     }


# # ============================================================
# # CANDIDATE OUTREACH & BATCH ARRAY INGESTION
# # ============================================================
# @router.post("/outreach/send-array")
# @router.post("/outreach/invite")
# async def api_send_outreach_endpoint(
#     request: Request,
#     db: Session = Depends(get_db),
# ):
#     """Ingest an array or single candidate object for recruitment outreach.

#     Detailed Functionality:
#     - Flexible payload ingestion: supports a JSON array of candidates, a single candidate object,
#       or a wrapped envelope `{"candidates": [...], "company_name": "...", "automate": "yes"}`.
#     - Decodes Bearer token if present to attribute created jobs to the authenticated recruiter;
#       otherwise falls back to the default system Admin user.
#     - Automation Routing based on `automate`:
#       * If `automate="yes"`: dispatches initial WhatsApp template invitation immediately via Key 1,
#         logs message in `candidate_contacts`, and advances candidate to 'CONTACTED'.
#       * If `automate="no"`: records candidate in database with status 'PENDING_OUTREACH',
#         making them available for recruiter review and manual dispatch on `/outreach/pending`.

#     Returns:
#         dict: Execution summary with total, sent, queued, and skipped candidate metrics.

#     Raises:
#         HTTPException(400): If payload is not valid JSON or lacks mandatory candidate fields.
#         HTTPException(500): On unhandled database or processing exceptions.
#     """
#     from jose import jwt, JWTError

#     user = None
#     auth_header = request.headers.get("Authorization") or request.headers.get("authorization")
#     if auth_header and auth_header.startswith("Bearer "):
#         token = auth_header.split(" ", 1)[1]
#         try:
#             payload = jwt.decode(
#                 token,
#                 settings.JWT_SECRET_KEY,
#                 algorithms=[settings.JWT_ALGORITHM],
#             )
#             user_id = payload.get("sub")
#             if user_id:
#                 user = db.get(User, UUID(str(user_id)))
#         except (JWTError, ValueError, TypeError):
#             user = None

#     if not user:
#         user = db.scalar(select(User).limit(1))
#         if not user:
#             from .auth import hash_password
#             user = User(
#                 name="NM-HireX Admin",
#                 email="admin@nmhirex.com",
#                 password_hash=hash_password("Admin@123456"),
#                 role="ADMIN",
#                 status="APPROVED",
#                 is_active=True,
#             )
#             db.add(user)
#             db.commit()
#             db.refresh(user)

#     try:
#         body = await request.json()
#     except Exception:
#         raise HTTPException(status_code=400, detail="Invalid JSON body")

#     candidates_list = []
#     job_id = None
#     company_name = None
#     automate = "yes"

#     if isinstance(body, list):
#         candidates_list = body
#     elif isinstance(body, dict):
#         automate = body.get("automate", "yes")
#         if "candidates" in body and isinstance(body["candidates"], list):
#             candidates_list = body["candidates"]
#             job_id = body.get("job_id")
#             company_name = body.get("company_name")
#         elif ("user_name" in body or "name" in body) and (
#             "phone_no" in body
#             or "phone no" in body
#             or "contact_no" in body
#             or "phone" in body
#             or "no" in body
#             or "phone_number" in body
#             or "mobile" in body
#             or "email" in body
#         ):
#             candidates_list = [body]
#             job_id = body.get("job_id")
#             company_name = body.get("company_name")
#         else:
#             raise HTTPException(
#                 status_code=400,
#                 detail=(
#                     "Expected an array of candidate objects with mandatory fields: "
#                     "'user_name', 'email', 'phone_no', 'current_company', 'job_role', and 'requisition_id'"
#                 ),
#             )
#     else:
#         raise HTTPException(status_code=400, detail="Payload must be a JSON array or object")

#     parsed_job_uuid = None
#     if job_id:
#         try:
#             parsed_job_uuid = UUID(str(job_id))
#         except (ValueError, TypeError):
#             parsed_job_uuid = None

#     try:
#         result = send_naukri_outreach_array(
#             db=db,
#             job_id=parsed_job_uuid,
#             candidates=candidates_list,
#             company_name=company_name,
#             user_id=user.id if user else None,
#             automate=automate,
#         )
#         return {"success": True, "data": result}
#     except ValueError as exc:
#         raise HTTPException(status_code=400, detail=str(exc))
#     except Exception as exc:
#         db.rollback()
#         raise HTTPException(status_code=500, detail=str(exc))


# class SendPendingOutreachRequest(BaseModel):
#     """Payload schema for sending WhatsApp invites to selected pending candidates."""
#     job_candidate_ids: list[UUID] = Field(description="Array of JobCandidate UUIDs selected for outreach.")


# @router.get("/outreach/pending")
# def api_get_pending_outreach(
#     user: User = Depends(get_current_user),
#     db: Session = Depends(get_db),
# ):
#     """Retrieve candidates queued for manual outreach review (`recruitment_status='PENDING_OUTREACH'`).

#     Detailed Functionality:
#     - Queries all candidate records currently in the manual review queue that have not yet
#       received an outbound WhatsApp invitation.
#     - Used by the `/outreach/pending` frontend page to present selectable candidate tables.

#     Returns:
#         list[dict]: Array of candidate objects with company, role, phone, and experience.
#     """
#     return get_pending_outreach_candidates(db, user_id=user.id if user else None)


# @router.post("/outreach/send-pending")
# def api_send_pending_outreach(
#     req: SendPendingOutreachRequest,
#     user: User = Depends(get_current_user),
#     db: Session = Depends(get_db),
# ):
#     """Dispatch WhatsApp invitations to recruiter-selected candidates from the pending queue.

#     Detailed Functionality:
#     - Called when a recruiter selects one, multiple, or all candidates on `/outreach/pending`
#       and clicks the WhatsApp icon action button.
#     - Dispatches WhatsApp template message via Key 1 (`WHATSAPP_MESSAGE_API_KEY`).
#     - Updates candidate status to 'CONTACTED' and logs contact history.

#     Returns:
#         dict: Summary of dispatched messages (sent, failed, skipped).
#     """
#     try:
#         res = send_pending_outreach_candidates(db, req.job_candidate_ids)
#         return {"success": True, "data": res}
#     except Exception as exc:
#         db.rollback()
#         raise HTTPException(status_code=500, detail=str(exc))



# # ============================================================
# # WHATSAPP INTEGRATION GATEWAY PROXY ENDPOINTS (Key 2)
# # ============================================================
# from .gateway_client import (
#     GatewayError,
#     GatewayAuthError,
#     GatewayForbiddenError,
#     GatewayValidationError,
#     GatewayRateLimitError,
#     GatewayServerError,
#     GatewayConnectionError,
# )
# from .gateway_service import (
#     fetch_schedules,
#     fetch_interview_results,
#     add_candidate,
#     fetch_joined_interview_data,
# )


# def _handle_gateway_exception(exc: Exception):
#     """Translate low-level typed GatewayError exceptions into structured FastAPI HTTPExceptions.

#     Detailed Functionality:
#     - Extracts HTTP status code, request ID, and specific error code from `GatewayError`.
#     - Formats a clean JSON error response for API callers.
#     - Catches unexpected non-gateway exceptions and converts them to HTTP 500.

#     Parameters:
#         exc (Exception): Caught exception instance.

#     Raises:
#         HTTPException: Normalized FastAPI HTTPException.
#     """
#     if isinstance(exc, GatewayError):
#         raise HTTPException(
#             status_code=exc.status_code,
#             detail={
#                 "success": False,
#                 "message": exc.message,
#                 "requestId": exc.request_id,
#                 "code": exc.error_code or f"HTTP_{exc.status_code}",
#             },
#         )
#     raise HTTPException(
#         status_code=500,
#         detail={
#             "success": False,
#             "message": str(exc),
#             "requestId": None,
#             "code": "INTERNAL_SERVER_ERROR",
#         },
#     )


# @router.post("/gateway/schedules")
# def api_post_gateway_schedules(filters: dict = Body(default={})):
#     """Retrieve scheduled interviews from WhatsApp Gateway via POST filter body.

#     Returns:
#         dict: List of scheduled interviews aggregated across all pages.
#     """
#     try:
#         return fetch_schedules(filters)
#     except Exception as exc:
#         _handle_gateway_exception(exc)


# @router.get("/gateway/schedules")
# def api_get_gateway_schedules(
#     page: int = Query(1, description="Page index."),
#     pageSize: int = Query(50, description="Items per page."),
#     startDate: str | None = Query(None, description="Start date filter (YYYY-MM-DD)."),
#     endDate: str | None = Query(None, description="End date filter (YYYY-MM-DD)."),
#     date: str | None = Query(None, description="Specific calendar date."),
#     dateType: str | None = Query("interview_date", description="Field to filter date on."),
#     is_registered: bool | None = Query(None, description="Filter by candidate registration status."),
#     requisition_id: str | None = Query(None, description="Requisition filter."),
#     candidate_email: str | None = Query(None, description="Candidate email search."),
#     added_by_email: str | None = Query(None, description="Recruiter email."),
#     search: str | None = Query(None, description="Free-text search term."),
#     all: bool | None = Query(None, description="Fetch all flag."),
#     auto_paginate: bool = Query(True, description="Whether to iterate through all pages automatically."),
# ):
#     """Retrieve scheduled interviews from WhatsApp Gateway via query parameters (GET).

#     Returns:
#         dict: Standardized schedule list with pagination metrics.
#     """
#     filters = {
#         "page": page,
#         "pageSize": pageSize,
#         "dateType": dateType,
#     }
#     if startDate:
#         filters["startDate"] = startDate
#     if endDate:
#         filters["endDate"] = endDate
#     if date:
#         filters["date"] = date
#     if is_registered is not None:
#         filters["is_registered"] = is_registered
#     if requisition_id:
#         filters["requisition_id"] = requisition_id
#     if candidate_email:
#         filters["candidate_email"] = candidate_email
#     if added_by_email:
#         filters["added_by_email"] = added_by_email
#     if search:
#         filters["search"] = search
#     if all is not None:
#         filters["all"] = all

#     try:
#         return fetch_schedules(filters, auto_paginate=auto_paginate)
#     except Exception as exc:
#         _handle_gateway_exception(exc)


# @router.post("/gateway/interview-results")
# def api_post_gateway_interview_results(filters: dict = Body(default={})):
#     """Retrieve candidate interview assessment results from WhatsApp Gateway via POST body.

#     Returns:
#         dict: Array of candidate scores, outcomes, and feedback across pages.
#     """
#     try:
#         return fetch_interview_results(filters)
#     except Exception as exc:
#         _handle_gateway_exception(exc)


# @router.get("/gateway/interview-results")
# def api_get_gateway_interview_results(
#     page: int = Query(1, description="Page index."),
#     pageSize: int = Query(50, description="Items per page."),
#     startDate: str | None = Query(None, description="Start date filter."),
#     endDate: str | None = Query(None, description="End date filter."),
#     date: str | None = Query(None, description="Specific date filter."),
#     requisition_id: str | None = Query(None, description="Requisition ID filter."),
#     candidate_email: str | None = Query(None, description="Candidate email lookup."),
#     user_id: str | None = Query(None, description="Candidate ID filter."),
#     added_by_email: str | None = Query(None, description="Recruiter email filter."),
#     test_type: int | None = Query(None, description="Assessment test type ID."),
#     result: str | None = Query(None, description="Outcome filter ('Pass', 'Fail')."),
#     search: str | None = Query(None, description="Text search."),
#     all: bool | None = Query(None, description="Fetch all records flag."),
#     auto_paginate: bool = Query(True, description="Iterate all pages."),
# ):
#     """Retrieve candidate interview assessment results from WhatsApp Gateway via query parameters (GET).

#     Returns:
#         dict: Standardized candidate test results with pagination metadata.
#     """
#     filters = {
#         "page": page,
#         "pageSize": pageSize,
#     }
#     if startDate:
#         filters["startDate"] = startDate
#     if endDate:
#         filters["endDate"] = endDate
#     if date:
#         filters["date"] = date
#     if requisition_id:
#         filters["requisition_id"] = requisition_id
#     if candidate_email:
#         filters["candidate_email"] = candidate_email
#     if user_id:
#         filters["user_id"] = user_id
#     if added_by_email:
#         filters["added_by_email"] = added_by_email
#     if test_type is not None:
#         filters["test_type"] = test_type
#     if result:
#         filters["result"] = result
#     if search:
#         filters["search"] = search
#     if all is not None:
#         filters["all"] = all

#     try:
#         return fetch_interview_results(filters, auto_paginate=auto_paginate)
#     except Exception as exc:
#         _handle_gateway_exception(exc)


# @router.get("/gateway/interviews-joined")
# def api_get_gateway_joined_interviews(
#     startDate: str | None = Query(None, description="Start date filter."),
#     endDate: str | None = Query(None, description="End date filter."),
#     requisition_id: str | None = Query(None, description="Requisition ID filter."),
#     search: str | None = Query(None, description="Candidate search term."),
# ):
#     """Fetch schedules and interview assessment results merged relationally on `schedule_id` and `requisition_id`.

#     Returns:
#         dict: Merged dataset combining interview schedules with final test scores.
#     """
#     filters = {}
#     if startDate:
#         filters["startDate"] = startDate
#     if endDate:
#         filters["endDate"] = endDate
#     if requisition_id:
#         filters["requisition_id"] = requisition_id
#     if search:
#         filters["search"] = search

#     try:
#         return fetch_joined_interview_data(filters)
#     except Exception as exc:
#         _handle_gateway_exception(exc)


# @router.post("/gateway/add-candidate")
# @router.post("/gateway/candidates")
# def api_post_gateway_add_candidate(
#     candidate_input: dict = Body(...),
#     db: Session = Depends(get_db),
# ):
#     """Register candidate on WhatsApp Gateway, schedule interview, and persist records in DB.

#     Detailed Workflow:
#     - Strips internal `automate` flag so it never leaks upstream.
#     - Finds or creates `Candidate`, `Job`, and `JobCandidate` records in PostgreSQL.
#     - Reads `requisition_id` and `request_id` from DB records (`JobCandidate` / `Candidate` / `Job`).
#     - Calls external Gateway write API (`/api/integrations/whatsapp/raw/add-candidate`) via Key 2.
#     - Captures the generated `registrationUrl` (custom online test link).
#     - Saves `registrationUrl` and updates recruitment status to 'INTERVIEW_SCHEDULED'.

#     Returns:
#         dict: Gateway response containing candidate ID and `registrationUrl`.
#     """
#     try:
#         # Strictly ensure 'automate' key is never forwarded to add-candidate gateway API
#         candidate_input.pop("automate", None)

#         from .models import Candidate, JobCandidate, Job, User
#         from .tools_function import _clean_whatsapp_phone
#         from sqlalchemy import select

#         c_name = str(candidate_input.get("user_name") or candidate_input.get("name") or "").strip()
#         c_phone = str(
#             candidate_input.get("phone_no")
#             or candidate_input.get("phone no")
#             or candidate_input.get("contact_no")
#             or candidate_input.get("phone")
#             or candidate_input.get("no")
#             or ""
#         ).strip()
#         c_email = str(candidate_input.get("email") or "").strip()
#         c_company = str(candidate_input.get("current_company") or candidate_input.get("company") or "").strip()
#         c_role = str(candidate_input.get("job_role") or candidate_input.get("role") or "").strip()
#         c_req_id = str(candidate_input.get("requisition_id") or "").strip()
#         c_date = str(candidate_input.get("interview_date") or "").strip()
#         c_time = str(candidate_input.get("interview_time") or "").strip()

#         clean_phone = _clean_whatsapp_phone(c_phone) if c_phone else ""
#         matches = _find_matching_candidates(
#             db,
#             raw_phone=c_phone,
#             clean_phone=clean_phone,
#             email=c_email,
#         )
#         cand = matches[0] if matches else None

#         if not cand and c_name:
#             cand = Candidate(
#                 name=c_name,
#                 phone=clean_phone or c_phone,
#                 email=c_email if c_email else None,
#                 current_company=c_company if c_company else None,
#                 current_role=c_role if c_role else None,
#                 requisition_id=c_req_id if c_req_id else None,
#             )
#             db.add(cand)
#             db.flush()
#         elif cand and c_req_id and not cand.requisition_id:
#             cand.requisition_id = c_req_id

#         # Job & JobCandidate for interview schedule
#         jc = None
#         if cand:
#             job = db.scalar(select(Job).where(Job.title == (c_role or "General Position")).limit(1))
#             if not job:
#                 user = db.scalar(select(User).limit(1))
#                 job = Job(
#                     title=c_role or "General Position",
#                     status="ACTIVE",
#                     created_by=user.id if user else None,
#                 )
#                 db.add(job)
#                 db.flush()

#             jc = db.scalar(
#                 select(JobCandidate).where(
#                     JobCandidate.job_id == job.id,
#                     JobCandidate.candidate_id == cand.id,
#                 )
#             )
#             if not jc:
#                 jc = JobCandidate(
#                     job_id=job.id,
#                     candidate_id=cand.id,
#                     is_shortlisted=True,
#                     recruitment_status="INTERVIEW_SCHEDULED",
#                     requisition_id=c_req_id or cand.requisition_id,
#                 )
#                 db.add(jc)
#                 db.flush()

#             if c_date and c_time:
#                 try:
#                     dt = parse_interview_datetime(c_date, c_time)
#                     jc.interview_scheduled_at = dt
#                     jc.recruitment_status = "INTERVIEW_SCHEDULED"
#                 except Exception:
#                     pass

#             db.commit()

#             # Read requisition_id and request_id from database (preferring explicit input -> jc -> cand -> job)
#             db_requisition_id = (
#                 c_req_id
#                 or (jc.requisition_id.strip() if jc and jc.requisition_id else "")
#                 or (cand.requisition_id.strip() if cand and cand.requisition_id else "")
#                 or (job.requisition_id.strip() if job and job.requisition_id else "")
#             )
#             if db_requisition_id:
#                 candidate_input["requisition_id"] = db_requisition_id

#             db_request_id = (
#                 str(candidate_input.get("request_id") or "").strip()
#                 or (jc.request_id.strip() if jc and jc.request_id else "")
#                 or str(jc.id)
#             )
#             candidate_input["request_id"] = db_request_id

#             jc.request_id = db_request_id
#             if db_requisition_id:
#                 jc.requisition_id = db_requisition_id
#                 if not cand.requisition_id:
#                     cand.requisition_id = db_requisition_id
#             db.commit()

#         res = add_candidate(candidate_input)

#         reg_url = res.get("registrationUrl")
#         if jc and reg_url:
#             jc.interview_link = reg_url
#             jc.registration_url = reg_url
#             db.commit()

#         return {
#             "success": True,
#             "message": "Candidate created and interview scheduled successfully.",
#             "registrationUrl": res.get("registrationUrl"),
#             "data": res,
#         }
#     except Exception as exc:
#         db.rollback()
#         _handle_gateway_exception(exc)


# # ============================================================
# # CONTACT HISTORY MANAGER ENDPOINTS
# # ============================================================
# from .contact_history import (
#     lookup_candidate_contact_info,
#     reset_phones_contact_history,
#     delete_candidates_by_phone,
#     get_phone_suggestions,
#     get_saved_phone_history,
#     delete_saved_phone_history,
#     clear_all_saved_phone_history,
# )


# class PhoneLookupRequest(BaseModel):
#     """Payload schema for candidate contact info and status lookup by phone numbers."""
#     phones: list[str] = Field(description="Array of phone numbers to look up in the candidate database.")


# class PhoneResetRequest(BaseModel):
#     """Payload schema for resetting outreach contact history and status for phone numbers."""
#     phones: list[str] = Field(default=[], description="Array of phone numbers to reset.")
#     clear_all: bool = Field(default=False, description="If True, resets outreach contact history across all candidates.")


# class CandidateDeleteRequest(BaseModel):
#     """Payload schema for permanently deleting candidate master records from database."""
#     phones: list[str] = Field(description="Array of phone numbers whose candidate records should be deleted.")



# @router.get("/contact-history/suggestions")
# def api_contact_history_suggestions(
#     q: str = Query(..., min_length=1, description="Phone digits or name prefix for autocomplete suggestions."),
#     limit: int = Query(12, ge=1, le=50, description="Max suggestions to return."),
#     db: Session = Depends(get_db),
# ):
#     """Retrieve fast autocomplete suggestions for entered digits or candidate names.

#     Searches across both previously entered search history and existing candidate master profiles.
#     """
#     suggestions = get_phone_suggestions(db=db, query_str=q, limit=limit)
#     return {
#         "success": True,
#         "suggestions": suggestions,
#     }


# @router.post("/contact-history/lookup")
# def api_contact_history_lookup(
#     req: PhoneLookupRequest,
#     db: Session = Depends(get_db),
# ):
#     """Look up candidate profile, recruitment status, and contact history count for phone numbers.

#     If a number is not found, returns a clear 'found: false' message and saves it to history.
#     """
#     if not req.phones:
#         return {"success": True, "data": []}

#     results = lookup_candidate_contact_info(db=db, phones=req.phones)
#     return {
#         "success": True,
#         "data": results,
#     }


# @router.post("/contact-history/reset")
# def api_contact_history_reset(
#     req: PhoneResetRequest,
#     db: Session = Depends(get_db),
# ):
#     """Reset contact history and restore JobCandidate recruitment status to 'NEW'.

#     - Deletes associated CandidateContact audit records.
#     - Resets JobCandidate status to 'NEW' and clears reminder/reschedule tokens.
#     - If a number is not found in candidate records, reports a clear NOT_FOUND status.
#     - Persists phone interaction in reset_phone_history.
#     """
#     try:
#         res = reset_phones_contact_history(
#             db=db,
#             target_phones=req.phones,
#             clear_all=req.clear_all,
#         )
#         return res
#     except Exception as exc:
#         db.rollback()
#         raise HTTPException(status_code=500, detail=f"Failed to reset contact history: {str(exc)}")


# @router.post("/contact-history/delete-candidate")
# def api_contact_history_delete_candidate(
#     req: CandidateDeleteRequest,
#     db: Session = Depends(get_db),
# ):
#     """Permanently delete candidate records from the database for the given phone numbers.

#     Subsequent searches or lookups for these numbers will report 'Candidate Not Found'.
#     """
#     if not req.phones:
#         raise HTTPException(status_code=400, detail="No phone numbers provided.")
#     try:
#         res = delete_candidates_by_phone(db=db, target_phones=req.phones)
#         return res
#     except Exception as exc:
#         db.rollback()
#         raise HTTPException(status_code=500, detail=f"Failed to delete candidate: {str(exc)}")



# @router.get("/contact-history/history")
# def api_contact_history_list(
#     limit: int = Query(50, ge=1, le=200, description="Max history records to return."),
#     db: Session = Depends(get_db),
# ):
#     """Retrieve saved phone number history sorted by most recently updated."""
#     history_items = get_saved_phone_history(db=db, limit=limit)
#     return {
#         "success": True,
#         "history": history_items,
#     }


# @router.delete("/contact-history/history/{identifier}")
# def api_contact_history_delete(
#     identifier: str,
#     db: Session = Depends(get_db),
# ):
#     """Remove a phone number from saved search history by UUID or phone number."""
#     deleted = delete_saved_phone_history(db=db, identifier=identifier)
#     if not deleted:
#         raise HTTPException(status_code=404, detail="Phone number record not found in search history")

#     return {
#         "success": True,
#         "message": f"Phone number '{identifier}' removed from saved history.",
#     }


# @router.delete("/contact-history/history")
# def api_contact_history_clear_all(
#     db: Session = Depends(get_db),
# ):
#     """Clear all saved phone search history from the database."""
#     count = clear_all_saved_phone_history(db=db)
#     return {
#         "success": True,
#         "deleted_count": count,
#         "message": f"Successfully cleared {count} search history record(s).",
#     }

"""NM-HireX Central API Routing Layer.

This module exposes the complete FastAPI REST routing surface for NM-HireX:
1. Authentication (`/api/auth/*`): Recruiter registration, login, and JWT token issuance.
2. WhatsApp Webhooks (`/api/webhooks/whatsapp`): Receives inbound candidate messages, classifies intent,
   and triggers automated scheduling link delivery.
3. Recruiter Pipeline & Jobs (`/api/user/*`, `/api/admin/*`): Dashboards, candidate management, status updates.
4. Candidate Self-Scheduling (`/api/scheduling/*`): Available date/time slot generator and slot booking
   endpoint that calls the Virtual Employee Gateway (`/add-candidate`) to generate test URLs.
5. One-Click Rescheduling (`/api/reschedule/{token}`): Token-validated candidate rescheduling portal.
6. Candidate Outreach Ingestion (`/api/outreach/*`): Bulk candidate ingestion (`/send-array`) supporting
   both automated WhatsApp outreach (`automate="yes"`) and manual review queues (`automate="no"`),
   as well as manual batch dispatching (`/send-pending`).
7. Gateway Integration Endpoints (`/api/gateway/*`): Proxy endpoints for external integration gateway APIs.
"""

import secrets
from datetime import datetime, timedelta
from pathlib import Path
from uuid import UUID

from fastapi import (
    APIRouter,
    Body,
    Depends,
    File,
    Form,
    Header,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
)
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .auth import (
    clear_auth_cookie,
    create_access_token,
    get_current_user,
    hash_password,
    request_token,
    require_admin,
    set_auth_cookie,
    verify_password,
)
from .config import settings
from .database import get_db
from .models import Job, JobCandidate, User
from .tools_function import (
    _find_matching_candidates,
    add_recruiter_update,
    claim_candidate,
    ClaimConflict,
    get_unclaimed_candidates,
    get_recent_transfers,
    get_recruiter_claims,
    get_unseen_transfers,
    list_claim_recruiters,
    mark_transfer_seen,
    transfer_claims,
    TransferConflict,
    hidden_from_recruiter,
    technical_round_for,
    get_job_candidates,
    get_outreach_candidates,
    get_user_dashboard,
    get_user_job_candidates,
    get_user_jobs,
    handle_whatsapp_webhook,
    has_failed_outreach_template,
    record_add_candidate_result,
    retry_cta_message,
    schedule_candidate_interview,
    send_naukri_outreach_array,
    update_candidate_status,
    bulk_update_candidate_status,
    get_all_candidates,
    get_outreach_queue,
    send_queued_outreach,
    fetch_candidate_cv,
)

# Main router for all application API endpoints with common prefix
router = APIRouter(prefix="/api")


# ============================================================
# REQUEST SCHEMAS (Pydantic Models)
# ============================================================
class ScheduleInterviewRequest(BaseModel):
    """Payload schema for manually scheduling an interview slot."""
    scheduled_at: datetime = Field(description="Target interview appointment timestamp in IST/ISO format.")
    interview_link: str | None = Field(default=None, description="Optional custom interview URL.")


class InterviewStatusRequest(BaseModel):
    """Payload schema for updating a candidate interview progress status."""
    status: str = Field(description="New status string (e.g. 'SCHEDULED', 'COMPLETED', 'NO_SHOW').")


class CandidateStatusRequest(BaseModel):
    """Payload schema for single candidate recruitment status transition."""
    status: str = Field(description="Target recruitment status (e.g. 'CONTACTED', 'REJECTED').")
    target_phone: str | None = Field(default=None, description="Optional override phone for test dispatch.")


class BulkCandidateStatusRequest(BaseModel):
    """Payload schema for batch updating multiple candidate statuses simultaneously."""
    candidate_ids: list[UUID] = Field(description="Array of candidate UUIDs to update.")
    status: str = Field(default="CONTACTED", description="Status to apply across all candidates.")
    target_phone: str | None = Field(default=None, description="Optional override phone for testing.")


class RequisitionJobRequest(BaseModel):
    """Payload schema for requisition number lookups."""
    vereq_number: str = Field(min_length=1, description="Virtual Employee requisition identifier.")


class RescheduleRequest(BaseModel):
    """Payload schema for candidate interview rescheduling requests."""
    new_date: str = Field(description="Selected new calendar date (YYYY-MM-DD).")
    new_time: str = Field(description="Selected new time slot (HH:mm AM/PM).")
    timezone: str = Field(default="Asia/Kolkata", description="Candidate local timezone identifier.")


class NaukriCandidateItem(BaseModel):
    """Schema representing an individual candidate entry in outreach imports."""
    no: int | str | None = Field(default=None, description="Candidate serial number or phone index.")
    name: str = Field(description="Candidate full name.")
    role: str = Field(description="Target job title or role.")
    phone: str = Field(description="Contact mobile number.")


class NaukriOutreachRequest(BaseModel):
    """Payload schema for structured candidate array outreach imports."""
    job_id: UUID = Field(description="Job requisition UUID.")
    candidates: list[NaukriCandidateItem] = Field(description="List of candidate records to process.")
    company_name: str | None = Field(default=None, description="Display company name for WhatsApp template.")


# ============================================================
# HEALTH CHECK
# ============================================================
@router.get("/health")
def health():
    """Service health and liveness probe endpoint.

    Returns:
        dict: Service status confirmation.
    """
    return {"status": "ok", "service": "NM-HireX"}


# ============================================================
# AUTHENTICATION & RECRUITER ONBOARDING
# ============================================================
@router.post("/auth/register")
def register(
    name: str = Form(..., description="Recruiter full display name."),
    email: str = Form(..., description="Unique email address."),
    password: str = Form(..., description="Account password (minimum 8 characters)."),
    db: Session = Depends(get_db),
):
    """Register a new recruiter account in NM-HireX.

    Detailed Functionality:
    - Normalizes and validates email address.
    - Enforces minimum 8-character password constraint.
    - Prevents duplicate registration if email already exists in `users` table.
    - Hashes password using bcrypt.
    - Inserts new User with role 'RECRUITER' and status 'APPROVED'.

    Returns:
        dict: Success message and public user profile summary.

    Raises:
        HTTPException(400): If password is too short or email is already registered.
    """
    email = email.strip().lower()

    if len(password) < 8:
        raise HTTPException(
            status_code=400,
            detail="Password must be at least 8 characters",
        )

    if db.query(User).filter(User.email == email).first():
        raise HTTPException(
            status_code=400,
            detail="Email already registered",
        )

    user = User(
        name=name.strip(),
        email=email,
        password_hash=hash_password(password),
        role="RECRUITER",
        status="APPROVED",
        is_active=True,
    )

    db.add(user)
    db.commit()
    db.refresh(user)

    return {
        "message": "User registered successfully",
        "user": {
            "id": str(user.id),
            "name": user.name,
            "email": user.email,
            "role": user.role,
        },
    }


@router.post("/auth/login")
def login(
    response: Response,
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
):
    """Authenticate recruiter credentials and issue a signed JWT access token.

    Detailed Functionality:
    - Verifies user email existence in `users` table.
    - Validates account active state (`is_active == True`).
    - Validates password hash using constant-time bcrypt verification.
    - Issues JWT access token encoded with user claims (`sub`, `email`, `role`, `exp`).
    - Sets the token in an HttpOnly cookie, so the login is shared by every browser tab.
      The token is also returned in the body for Swagger and other API clients.

    Returns:
        dict: Access token, token type ('bearer'), and user profile metadata.

    Raises:
        HTTPException(401): If credentials do not match or user does not exist.
        HTTPException(403): If user account is inactive or suspended.
    """
    email = form_data.username.strip().lower()
    user = db.query(User).filter(User.email == email).first()

    if (
        not user
        or not user.password_hash
        or not verify_password(form_data.password, user.password_hash)
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=403,
            detail="Your account is inactive. Please contact your admin.",
        )

    if user.status not in {"APPROVED", "ACTIVE", "PENDING"}:
        raise HTTPException(
            status_code=403,
            detail="User account is not active",
        )

    token = create_access_token(user)
    set_auth_cookie(response, token)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": _user_profile(user),
    }


def _user_profile(user: User) -> dict:
    return {
        "id": str(user.id),
        "name": user.name,
        "email": user.email,
        "role": user.role,
    }


@router.get("/auth/me")
def auth_me(user: User = Depends(get_current_user)):
    """The signed-in user's profile, from the login cookie or Bearer token (401 when signed out).

    The web app calls this when a tab opens, so a new tab picks up the existing login.
    """
    return {"user": _user_profile(user)}


@router.post("/auth/logout")
def auth_logout(response: Response):
    """Sign out: remove the login cookie, which signs out every tab of this browser."""
    clear_auth_cookie(response)
    return {"success": True}


# @router.get("/auth/me")
# def me(user: User = Depends(get_current_user)):
#     return {
#         "id": str(user.id),
#         "name": user.name,
#         "email": user.email,
#         "role": user.role,
#         "status": user.status,
#         "is_active": user.is_active,
#     }





# ============================================================
# EXTERNAL RESUME MATCHING API - API 1
# ============================================================
# @router.get("/resume-matching/requisitions")
# def api_resume_matching_requisitions(
#     status: str | None = Query("open"),
#     department: str | None = Query(None),
#     q: str | None = Query(None),
#     # Backward-compatible alias; it is translated to the external API's `q`.
#     search: str | None = Query(None, include_in_schema=False),
#     period: str | None = Query(None),
#     created_from: str | None = Query(None),
#     created_to: str | None = Query(None),
#     sort: str | None = Query("status"),
#     limit: int = Query(50, ge=1, le=200),
#     offset: int = Query(0, ge=0),
#     include: str | None = Query(None),
#     user: User = Depends(get_current_user),
# ):
#     try:
#         effective_q = q or search
#         effective_include = include if include in {None, "details"} else None

#         return {
#             "success": True,
#             "data": get_resume_matching_requisitions(
#                 status=status,
#                 department=department,
#                 q=effective_q,
#                 period=period,
#                 created_from=created_from,
#                 created_to=created_to,
#                 sort=sort,
#                 limit=limit,
#                 offset=offset,
#                 include=effective_include,
#                 end_user=user.email,
#             ),
#         }
#     except Exception as exc:
#         raise HTTPException(
#             status_code=502,
#             detail=str(exc),
#         )


# ============================================================
# CREATE A LOCAL JOB FROM ONE VEREQ
# ============================================================
# @router.post("/resume-matching/requisitions/{vereq_number}/create-job")
# def api_create_job_from_vereq(
#     vereq_number: str,
#     user: User = Depends(get_current_user),
#     db: Session = Depends(get_db),
# ):
#     if user.role == "ADMIN":
#         raise HTTPException(
#             status_code=403,
#             detail="Admin cannot create jobs",
#         )

#     try:
#         job = create_job_from_resume_matching_requisition(
#             db=db,
#             user_id=user.id,
#             vereq_number=vereq_number,
#             end_user=user.email,
#         )
#         return {
#             "success": True,
#             "job_id": str(job.id),
#             "vereq_number": vereq_number,
#             "title": job.title,
#         }
#     except ValueError as exc:
#         raise HTTPException(
#             status_code=400,
#             detail=str(exc),
#         )
#     except Exception as exc:
#         db.rollback()
#         raise HTTPException(
#             status_code=502,
#             detail=str(exc),
#         )


# ============================================================
# EXTERNAL RESUME MATCHING API - API 2
# This is the point where the score/rank enters NM-HireX.
# ============================================================
# @router.post("/jobs/{job_id}/resume-matching")
# def api_resume_matching(
#     job_id: UUID,
#     vereq_number: str,
#     user: User = Depends(get_current_user),
#     db: Session = Depends(get_db),
# ):
#     job = db.get(Job, job_id)
#     if not job:
#         raise HTTPException(status_code=404, detail="Job not found")

#     if user.role != "ADMIN" and job.created_by != user.id:
#         raise HTTPException(status_code=403, detail="Not your job")

#     try:
#         result = sync_resume_matching_candidates(
#             db=db,
#             job_id=job_id,
#             vereq_number=vereq_number,
#             top_n=100,
#             poll=True,
#             end_user=user.email,
#         )
#         return {
#             "success": True,
#             "message": "External matches saved successfully",
#             "data": result,
#         }
#     except Exception as exc:
#         db.rollback()
#         raise HTTPException(
#             status_code=502,
#             detail=str(exc),
#         )





# ============================================================
# CANDIDATES
# ============================================================
# @router.get("/jobs/{job_id}/candidates")
# def api_job_candidates(
#     job_id: UUID,
#     limit: int = Query(50, ge=1, le=100),
#     user: User = Depends(get_current_user),
#     db: Session = Depends(get_db),
# ):
#     job = db.get(Job, job_id)
#     if not job:
#         raise HTTPException(status_code=404, detail="Job not found")

#     if user.role != "ADMIN" and job.created_by != user.id:
#         raise HTTPException(status_code=403, detail="Not your job")

#     return {
#         "success": True,
#         "data": get_job_candidates(db, job_id, limit=limit),
#     }


# ============================================================
# TOP 50 -> HISTORY CHECK -> WHATSAPP
# ============================================================
# @router.post("/jobs/{job_id}/outreach")
# def api_outreach(
#     job_id: UUID,
#     limit: int = Query(50, ge=1, le=50),
#     user: User = Depends(get_current_user),
#     db: Session = Depends(get_db),
# ):
#     job = db.get(Job, job_id)
#     if not job:
#         raise HTTPException(status_code=404, detail="Job not found")

#     if user.role != "ADMIN" and job.created_by != user.id:
#         raise HTTPException(status_code=403, detail="Not your job")

#     return send_top_outreach(
#         db=db,
#         job_id=job_id,
#         limit=limit,
#     )


# ============================================================
# WHATSAPP WEBHOOK INGRESS
# ============================================================
@router.post("/webhooks/whatsapp")
def api_whatsapp_webhook(
    payload: dict,
    x_webhook_secret: str | None = Header(
        default=None,
        alias="X-Webhook-Secret",
        description="Optional shared secret header for verifying webhook authenticity.",
    ),
    db: Session = Depends(get_db),
):
    """Receive and process inbound WhatsApp webhook payloads from the NMVE integration.

    Detailed Functionality:
    - Validates optional `X-Webhook-Secret` header if configured in settings.
    - Extracts candidate phone number and inbound reply text.
    - Classifies candidate reply intent (e.g. 'INTERESTED', 'NOT_INTERESTED').
    - If 'INTERESTED', automatically dispatches the interview scheduling link (CTA).
    - If 'NOT_INTERESTED', records decline status and sends polite acknowledgment.
    - Logs all messages and delivery receipts in the `candidate_contacts` table.

    Returns:
        dict: Ingestion summary with classification intent and matched candidate IDs.
    """
    print("="*50)
    print("WHATSAPP WEBHOOK RECEIVED!")
    print(f"PAYLOAD: {payload}")
    print("="*50)

    if settings.WEBHOOK_SECRET:
        if x_webhook_secret != settings.WEBHOOK_SECRET:
            raise HTTPException(
                status_code=401,
                detail="Invalid webhook secret",
            )

    return handle_whatsapp_webhook(
        db=db,
        payload=payload,
    )


# ============================================================
# USER & ADMIN VIEWS (Jobs, Candidates, Dashboards)
# ============================================================
@router.get("/user/jobs")
def api_user_jobs(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List all job requisitions created by the currently authenticated recruiter.

    Returns:
        list[dict]: Array of job definitions belonging to the current user.
    """
    return get_user_jobs(db, user.id)


@router.post("/user/jobs/{job_id}/candidates/{candidate_id}/status")
def api_update_candidate_status(
    job_id: UUID,
    candidate_id: UUID,
    data: CandidateStatusRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Update a candidate's recruitment lifecycle status for a job opening.

    Detailed Functionality:
    - Validates that the job exists and belongs to the authenticated user (or user is ADMIN).
    - If transitioned to 'CONTACTED', automatically sends the initial WhatsApp template.

    Returns:
        dict: Success status and updated candidate status details.

    Raises:
        HTTPException(403): If the user does not have permission to modify the job.
        HTTPException(404): If the job requisition is not found.
    """
    job = db.get(Job, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    if user.role != "ADMIN" and job.created_by != user.id:
        raise HTTPException(status_code=403, detail="Not your job")

    try:
        return {
            "success": True,
            "data": update_candidate_status(
                db=db,
                job_id=job_id,
                candidate_id=candidate_id,
                status=data.status,
                target_phone=data.target_phone,
            ),
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/user/jobs/{job_id}/candidates/bulk-status")
def api_bulk_update_candidate_status(
    job_id: UUID,
    data: BulkCandidateStatusRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Batch-update recruitment status for multiple candidates associated with a job.

    Returns:
        dict: Summary containing counts of successful updates and individual results.
    """
    job = db.get(Job, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    if user.role != "ADMIN" and job.created_by != user.id:
        raise HTTPException(status_code=403, detail="Not your job")

    try:
        return {
            "success": True,
            "data": bulk_update_candidate_status(
                db=db,
                job_id=job_id,
                candidate_ids=data.candidate_ids,
                status=data.status,
                target_phone=data.target_phone,
            ),
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/user/jobs/{job_id}/candidates")
def api_user_candidates(
    job_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List ranked and shortlisted candidates for a recruiter's job requisition.

    Returns:
        list[dict]: Array of candidate profiles ranked by matching score.
    """
    try:
        hidden = hidden_from_recruiter(db, user)
        return [row for row in get_user_job_candidates(db, user.id, job_id) if row["job_candidate_id"] not in hidden]
    except PermissionError:
        raise HTTPException(status_code=403, detail="Not your job")


@router.get("/user/dashboard")
def api_user_dashboard(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Retrieve recruiter dashboard metrics, funnel conversion KPIs, and recent candidates.

    Returns:
        dict: Aggregate statistics (invites sent, interested, scheduled, delivery rates).
    """
    data = get_user_dashboard(db, user.id)
    hidden = hidden_from_recruiter(db, user)
    rows = data["recent_candidates"]
    # Totals still count other recruiters' claimed candidates, but carry no personal details
    data["claimed_by_others"] = [
        {
            "requisition_id": row["requisition_id"],
            "status": row["status"],
            "delivery_status": row["delivery_status"],
            "claimable": row["claimable"],
            "claim": True,
        }
        for row in rows if row["job_candidate_id"] in hidden
    ]
    data["recent_candidates"] = [row for row in rows if row["job_candidate_id"] not in hidden]
    return data


class RecruiterUpdateRequest(BaseModel):
    """Payload for a recruiter's task update on one candidate."""
    status: str = Field(default="", description="Update chosen from the dropdown.")
    note: str = Field(default="", description="Free-text update written by the recruiter.")


@router.post("/user/job-candidates/{job_candidate_id}/updates")
def api_add_recruiter_update(
    job_candidate_id: UUID,
    req: RecruiterUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Save a recruiter's task update for a candidate; admins see it on their dashboard."""
    try:
        return add_recruiter_update(db, user, job_candidate_id, req.status, req.note)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/user/job-candidates/{job_candidate_id}/retry-cta")
def api_retry_cta_message(
    job_candidate_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Send the interview scheduling link (CTA) again to an interested candidate after it failed.

    `sent` in the response says whether WhatsApp accepted the message this time.
    """
    # Same rule as the dashboard: a recruiter can't act on candidates another recruiter has claimed
    if str(job_candidate_id) in hidden_from_recruiter(db, user):
        raise HTTPException(status_code=404, detail="Candidate not found")
    try:
        return retry_cta_message(db, job_candidate_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))


@router.get("/user/job-candidates/{job_candidate_id}/cv")
def api_download_candidate_cv(
    job_candidate_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Download a candidate's CV as a file. The backend fetches it from the stored `cv_link`."""
    # Same rule as the dashboard: a recruiter can't open candidates another recruiter has claimed
    if str(job_candidate_id) in hidden_from_recruiter(db, user):
        raise HTTPException(status_code=404, detail="Candidate not found")
    try:
        data, content_type, filename = fetch_candidate_cv(db, job_candidate_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=502, detail=str(exc))
    return Response(
        content=data,
        media_type=content_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/user/claims/unclaimed")
def api_unclaimed_candidates(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Interested candidates no recruiter has claimed yet; the app polls this to raise notifications."""
    return get_unclaimed_candidates(db)


@router.post("/user/job-candidates/{job_candidate_id}/claim")
def api_claim_candidate(
    job_candidate_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Claim an interested candidate. Only one recruiter can claim; others can still give updates."""
    if (user.role or "").upper() == "ADMIN":
        raise HTTPException(status_code=403, detail="Only recruiters can claim candidates")
    try:
        return claim_candidate(db, user, job_candidate_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except ClaimConflict as exc:
        raise HTTPException(status_code=409, detail={"message": str(exc), **exc.claim})


class ClaimTransferRequest(BaseModel):
    """Payload for an admin moving claimed candidates from one recruiter to another."""
    from_user_id: UUID = Field(description="Recruiter who holds the claims now.")
    to_user_id: UUID = Field(description="Recruiter who receives the claims.")
    job_candidate_ids: list[UUID] = Field(description="Candidate-job records whose claims move.")


def _user_row(u: User) -> dict:
    return {
        "id": str(u.id),
        "name": u.name,
        "email": u.email,
        "role": u.role,
        "is_active": bool(u.is_active),
        "created_at": u.created_at.isoformat() if u.created_at else None,
    }


@router.get("/admin/users", dependencies=[Depends(require_admin)])
def api_admin_users(db: Session = Depends(get_db)):
    """Every registered user, with whether they can log in."""
    users = db.scalars(select(User).order_by(User.created_at.desc())).all()
    return [_user_row(u) for u in users]


class UserStatusRequest(BaseModel):
    user_ids: list[UUID] = Field(min_length=1, description="Users whose status changes.")
    is_active: bool = Field(description="True lets them log in; False blocks them.")
    password: str = Field(description="The user-status password, asked for on every change.")


@router.post("/admin/users/status")
def api_set_users_status(
    req: UserStatusRequest,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Make one or more users active or inactive. Inactive users cannot log in and are signed out."""
    expected = settings.USER_STATUS_PASSWORD
    if not expected:
        raise HTTPException(status_code=503, detail="Changing user status is turned off: USER_STATUS_PASSWORD is not set on the server.")
    if not secrets.compare_digest(req.password.encode(), expected.encode()):
        raise HTTPException(status_code=403, detail="Wrong password. Status not changed.")
    ids = set(req.user_ids)
    if admin.id in ids and not req.is_active:
        raise HTTPException(status_code=400, detail="You cannot make your own account inactive. Untick yourself and try again.")
    users = db.scalars(select(User).where(User.id.in_(ids))).all()
    if len(users) != len(ids):
        raise HTTPException(status_code=404, detail="Some of the selected users were not found. Reload the page.")
    for user in users:
        user.is_active = req.is_active
    db.commit()
    return {"updated": len(users), "users": [_user_row(u) for u in users]}


@router.get("/admin/claims/recruiters", dependencies=[Depends(require_admin)])
def api_claim_recruiters(db: Session = Depends(get_db)):
    """Active recruiters to pick from in the Claim Transfer modal."""
    return list_claim_recruiters(db)


@router.get("/admin/claims/recruiters/{user_id}/claims", dependencies=[Depends(require_admin)])
def api_recruiter_claims(user_id: UUID, db: Session = Depends(get_db)):
    """A recruiter's current claims grouped by requisition ID."""
    try:
        return get_recruiter_claims(db, user_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/admin/claims/transfer")
def api_transfer_claims(
    req: ClaimTransferRequest,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Move the selected claimed candidates to another recruiter; all of them or none."""
    try:
        return transfer_claims(db, admin, req.from_user_id, req.to_user_id, req.job_candidate_ids)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except TransferConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc))


@router.get("/admin/claims/transfers", dependencies=[Depends(require_admin)])
def api_recent_transfers(db: Session = Depends(get_db)):
    """Audit log of recent claim transfers."""
    return get_recent_transfers(db)


@router.get("/user/claims/transfers/unseen")
def api_unseen_transfers(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Claim transfers made to this recruiter that they haven't dismissed yet."""
    if (user.role or "").upper() == "ADMIN":
        return []
    return get_unseen_transfers(db, user)


@router.post("/user/claims/transfers/{transfer_id}/seen")
def api_mark_transfer_seen(
    transfer_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Dismiss a claim transfer notification."""
    try:
        return mark_transfer_seen(db, user, transfer_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/user/outreach")
def api_user_outreach(
    candidate_id: UUID | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Retrieve all candidates actively engaged in the WhatsApp outreach pipeline.

    Returns:
        list[dict]: Candidate pipeline records with latest inbound reply and delivery statuses.
    """
    hidden = hidden_from_recruiter(db, user)
    rows = get_outreach_candidates(db, user.id, candidate_id=candidate_id)
    return [row for row in rows if str(row.get("job_candidate_id")) not in hidden]


@router.get("/user/candidates")
def api_user_all_candidates(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Retrieve unique candidates progressing through active interview stages.

    Returns:
        list[dict]: Array of distinct candidate profiles currently in interview workflow.
    """
    hidden = hidden_from_recruiter(db, user)
    return [row for row in get_all_candidates(db, user.id) if row["job_candidate_id"] not in hidden]

# ============================================================
# CANDIDATE SELF-SCHEDULING & RESCHEDULING ENGINE
# ============================================================
class ScheduleConfirmRequest(BaseModel):
    """Payload schema for candidate interview slot confirmation."""
    job_candidate_id: UUID = Field(description="Target JobCandidate schedule record UUID.")
    interview_date: str = Field(description="Selected interview date (YYYY-MM-DD).")
    interview_time: str = Field(description="Selected interview time (e.g. '11:00 AM' or '14:30').")
    timezone: str = Field(default="Asia/Kolkata", description="Candidate local timezone identifier.")


def parse_interview_datetime(
    date_str: str,
    time_str: str,
    timezone_name: str = "Asia/Kolkata",
) -> datetime:
    """Robustly parse date and time strings and return naive IST (Asia/Kolkata) datetime.

    Detailed Functionality:
    - Normalizes date and time strings.
    - Sequentially attempts parsing against standard date formats:
      * '%Y-%m-%d %I:%M %p'
      * '%Y-%m-%d %I:%M%p'
      * '%Y-%m-%d %H:%M:%S'
      * '%Y-%m-%d %H:%M'
      * '%Y-%m-%d %I %p'
    - Falls back to `dateutil.parser` for any non-standard locale formats.
    - Converts from the input timezone (default IST) to naive IST wall-clock time so
      PostgreSQL stores IST directly without shifting to UTC.

    Parameters:
        date_str (str): Calendar date string.
        time_str (str): Time string.
        timezone_name (str): Source IANA timezone name (defaults to 'Asia/Kolkata').

    Returns:
        datetime: Naive Python datetime in IST (Asia/Kolkata).

    Raises:
        HTTPException(400): If the format cannot be parsed.
    """
    from zoneinfo import ZoneInfo
    IST = ZoneInfo("Asia/Kolkata")
    try:
        src_tz = ZoneInfo(timezone_name or "Asia/Kolkata")
    except Exception:
        src_tz = IST

    time_clean = time_str.strip().upper()
    combined = f"{date_str.strip()} {time_clean}"

    formats = [
        "%Y-%m-%d %I:%M %p",
        "%Y-%m-%d %I:%M%p",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d %H:%M",
        "%Y-%m-%d %I %p",
        "%Y-%m-%d %I%p",
    ]
    for fmt in formats:
        try:
            naive_dt = datetime.strptime(combined, fmt)
            return naive_dt.replace(tzinfo=src_tz).astimezone(IST).replace(tzinfo=None)
        except ValueError:
            pass

    try:
        from dateutil import parser
        naive_dt = parser.parse(f"{date_str} {time_str}")
        if naive_dt.tzinfo is None:
            naive_dt = naive_dt.replace(tzinfo=src_tz)
        return naive_dt.astimezone(IST).replace(tzinfo=None)
    except Exception:
        pass

    raise HTTPException(status_code=400, detail=f"Invalid date/time format: '{date_str}' '{time_str}'")


@router.get("/scheduling/dates")
def api_scheduling_dates(timezone: str | None = "Asia/Kolkata"):
    """Generate available interview dates starting from today in the candidate's timezone.

    Detailed Functionality:
    - Resolves candidate timezone using `zoneinfo.ZoneInfo` (defaulting to 'Asia/Kolkata').
    - Returns a list of the next 7 consecutive dates available for booking.

    Returns:
        dict: List of ISO date strings (`{"dates": [{"date": "2026-11-10"}, ...]}`).
    """
    from datetime import datetime, timedelta
    from zoneinfo import ZoneInfo
    tz_name = timezone or "Asia/Kolkata"
    try:
        tz = ZoneInfo(tz_name)
    except Exception:
        tz = ZoneInfo("Asia/Kolkata")

    today = datetime.now(tz).date()
    dates = []
    # Provide next 7 days starting from today in candidate's timezone
    for i in range(0, 8):
        d = today + timedelta(days=i)
        dates.append({"date": d.isoformat()})
    return {"dates": dates}


@router.get("/scheduling/slots")
def api_scheduling_slots(
    date: str | None = None,
    timezone: str | None = "Asia/Kolkata",
):
    """Generate available 30-minute time slots for a given date in the candidate's timezone.

    Detailed Functionality:
    - Generates 30-minute interview intervals across 24 hours (e.g. '09:00 AM', '09:30 AM').
    - If the requested date is today in the candidate's timezone, filters out time slots
      that have already elapsed in wall-clock time.
    - If the date is entirely in the past, returns an empty slot list.

    Returns:
        dict: List of formatted slot strings (`{"slots": ["10:00 AM", "10:30 AM", ...]}`).
    """
    from zoneinfo import ZoneInfo
    tz_name = timezone or "Asia/Kolkata"
    try:
        tz = ZoneInfo(tz_name)
    except Exception:
        tz = ZoneInfo("Asia/Kolkata")

    now = datetime.now(tz)
    today_str = now.strftime("%Y-%m-%d")

    slots = []
    for hour in range(24):
        for minute in (0, 30):
            # If the requested date is today in the candidate's timezone, filter out past slots
            if date == today_str:
                slot_dt = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
                # Filter out any slot that has already passed (or is right now)
                if slot_dt <= now:
                    continue
            elif date and date < today_str:
                # If the entire date is in the past, no slots are available
                continue

            h12 = hour % 12
            if h12 == 0:
                h12 = 12
            ampm = "AM" if hour < 12 else "PM"
            slots.append(f"{h12:02d}:{minute:02d} {ampm}")
    return {"slots": slots}


@router.post("/scheduling/confirm")
def api_scheduling_confirm(
    req: ScheduleConfirmRequest,
    db: Session = Depends(get_db)
):
    """Confirm a candidate's selected interview appointment slot.

    Detailed Workflow:
    1. Validation: Parses datetime and verifies that the selected appointment is in the future.
    2. Gateway Registration & Link Creation:
       - Calls the external Virtual Employee Gateway write API (`add_candidate`) using Key 2.
       - Resolves `requisition_id` and `request_id` from DB records (`JobCandidate` / `Candidate` / `Job`).
       - Captures the generated `registrationUrl` (custom assessment test link).
       - Persists `registrationUrl` to `job_candidates.registration_url`.
    3. Interview Scheduling:
       - Calls `schedule_candidate_interview()`.
       - Issues single-use `reschedule_token`.
       - Sets `recruitment_status = 'INTERVIEW_SCHEDULED'`.
       - Normalizes test link to `https://interview.teckvalley.com/` if no custom URL returned.
    4. WhatsApp Confirmation:
       - Dispatches WhatsApp confirmation to the candidate via Key 1 containing test link and reschedule URL.

    Returns:
        dict: Confirmation payload with meeting link and formatted scheduled time.
    """
    from zoneinfo import ZoneInfo
    from .tools_function import schedule_candidate_interview
    
    dt = parse_interview_datetime(req.interview_date, req.interview_time, req.timezone)
    
    # Validate that the selected interview time is in the future (IST wall-clock comparison)
    now_ist = datetime.now(ZoneInfo("Asia/Kolkata")).replace(tzinfo=None)
    if dt <= now_ist:
        raise HTTPException(
            status_code=400,
            detail="Cannot schedule an interview in the past. Please select a future time slot."
        )

    # -------------------------------------------------------------
    # Call WhatsApp Gateway /add-candidate and use registrationUrl
    # in place of Teams meeting link (dont send teams now)
    # -------------------------------------------------------------
    meeting_url = None
    from .models import JobCandidate, Candidate, Job
    from .gateway_service import add_candidate
    
    jc = db.get(JobCandidate, req.job_candidate_id)
    if jc and has_failed_outreach_template(db, jc):
        raise HTTPException(status_code=400, detail="Retry the failed outreach template before scheduling an interview.")
    cand = db.get(Candidate, jc.candidate_id) if jc else None
    job = db.get(Job, jc.job_id) if jc and jc.job_id else None

    if cand:
        gw_meta: dict = {}
        try:
            cand_name = cand.name or "Candidate"
            cand_phone = cand.phone or ""
            cand_email = cand.email or f"{cand_phone or 'candidate'}@nmhirex.com"
            cand_company = cand.current_company or ""
            cand_role = cand.current_role or (job.title if job else "")
            
            # Resolve requisition_id and request_id from database (do not use candidate table id)
            db_requisition_id = (
                (jc.requisition_id.strip() if jc and jc.requisition_id else "")
                or (cand.requisition_id.strip() if cand and cand.requisition_id else "")
                or (job.requisition_id.strip() if job and job.requisition_id else "")
            )
            requisition_id = db_requisition_id or str(getattr(settings, "NMHIREX_DEFAULT_REQUISITION_ID", 506))
            request_id = (jc.request_id.strip() if jc and jc.request_id else "") or str(jc.id)

            # Store/sync request_id and requisition_id for this candidate in the database
            jc.request_id = request_id
            jc.requisition_id = requisition_id
            if db_requisition_id and not cand.requisition_id:
                cand.requisition_id = db_requisition_id
            db.commit()

            cand_exp_val = ""
            if cand.total_experience_years is not None:
                cand_exp_val = str(cand.total_experience_years).rstrip("0").rstrip(".")
            # Convert requisition ID for Gateway API only
            numeric_id = str(requisition_id).strip().removeprefix("VE")
            
            if not numeric_id.isdigit() or int(numeric_id) <= 0:
                raise ValueError(f"Invalid requisition_id: {requisition_id}")
            
            gateway_requisition_id = int(numeric_id)
            gw_payload = {
                "user_name": cand_name,
                "email": cand_email,
                "contact_no": cand_phone,
                "current_company": cand_company,
                "interview_date": dt.strftime("%Y-%m-%d"),
                "interview_time": dt.strftime("%H:%M"),
                "experience": cand_exp_val,
                # From the requisition's is_technical sent with send-array (1 when not known)
                "technical_round": technical_round_for(db, requisition_id),
                "one2one_round": 1,
                "comm_skill_rating": 4,
                "cultural_fit_rating": 4,
                "operation": "addcandidate",
                "request_id": request_id,
                "requisition_id": gateway_requisition_id,
                "job_role": cand_role,
            }
            gw_res = add_candidate(gw_payload, meta=gw_meta)
            meeting_url = gw_res.get("registrationUrl")
            if meeting_url:
                jc.registration_url = meeting_url
                db.commit()
            record_add_candidate_result(db, jc, gw_meta.get("http_status"), response=gw_res)
        except Exception as gw_err:
            import logging
            logging.getLogger("nmhirex").warning("Gateway add_candidate failed during slot confirmation: %s", gw_err)
            record_add_candidate_result(db, jc, gw_meta.get("http_status"), error=gw_err)

    # Send registrationUrl / test URL in place of Teams link (do not send teams)
    interview_link = meeting_url or "https://interview.teckvalley.com/"
    teams_link = interview_link
    
    res = schedule_candidate_interview(
        db=db,
        job_candidate_id=req.job_candidate_id,
        scheduled_at=dt,
        interview_link=teams_link,
        is_reschedule=False,
    )
    
    return {
        "success": True, 
        "data": {
            "link": teams_link,
            "scheduled_at": dt.strftime("%Y-%m-%dT%H:%M:%S")
        }
    }


@router.get("/reschedule/{token}")
def api_get_reschedule_details(token: str, db: Session = Depends(get_db)):
    """Fetch existing interview details for a candidate accessing the reschedule portal.

    Detailed Functionality:
    - Validates that the single-use `reschedule_token` exists and has not already been used.
    - Retrieves candidate name, job title, and current appointment timestamp.

    Returns:
        dict: Existing interview details for display on `/reschedule/{token}`.

    Raises:
        HTTPException(404): If token is expired or invalid.
    """
    from .models import JobCandidate, Candidate, Job
    from .tools_function import _to_naive_ist
    jc = db.query(JobCandidate).filter(JobCandidate.reschedule_token == token).first()
    if not jc:
        raise HTTPException(
            status_code=404,
            detail="This reschedule link has already been used or is expired. Interviews can only be rescheduled once."
        )
        
    candidate = db.get(Candidate, jc.candidate_id)
    job = db.get(Job, jc.job_id)
    
    return {
        "success": True,
        "data": {
            "candidate_name": candidate.name if candidate else "Candidate",
            "job_title": job.title if job else "Interview",
            "current_scheduled_at": (
                _to_naive_ist(jc.interview_scheduled_at).strftime("%Y-%m-%dT%H:%M:%S")
                if jc.interview_scheduled_at
                else None
            ),
            "interview_link": jc.interview_link or f"https://teams.microsoft.com/l/meetup-join/nmhirex-{jc.id}"
        }
    }


@router.post("/reschedule/{token}")
def api_post_reschedule(token: str, req: RescheduleRequest, db: Session = Depends(get_db)):
    """Submit a new interview appointment time via candidate one-click rescheduling.

    Detailed Functionality:
    - Validates single-use `reschedule_token`.
    - Parses new date and time, verifying it is strictly in the future.
    - Updates `interview_scheduled_at` timestamp.
    - Resets reminder flags (`reminder_24h_sent = False`, `reminder_1h_sent = False`).
    - Invalidates `reschedule_token = None` (enforcing single-reschedule policy).
    - Dispatches WhatsApp rescheduling confirmation message.

    Returns:
        dict: Success message with updated appointment datetime and meeting link.

    Raises:
        HTTPException(400): If new appointment time is in the past.
        HTTPException(404): If token is invalid or already consumed.
    """
    from zoneinfo import ZoneInfo
    from .models import JobCandidate
    from .tools_function import schedule_candidate_interview
    
    jc = db.query(JobCandidate).filter(JobCandidate.reschedule_token == token).first()
    if not jc:
        raise HTTPException(
            status_code=404,
            detail="This reschedule link has already been used or is expired. Interviews can only be rescheduled once."
        )
        
    dt = parse_interview_datetime(req.new_date, req.new_time, req.timezone)
    
    # Validate that the selected reschedule time is in the future (IST wall-clock comparison)
    now_ist = datetime.now(ZoneInfo("Asia/Kolkata")).replace(tzinfo=None)
    if dt <= now_ist:
        raise HTTPException(
            status_code=400,
            detail="Cannot schedule an interview in the past. Please select a future time slot."
        )

    if has_failed_outreach_template(db, jc):
        raise HTTPException(status_code=400, detail="Retry the failed outreach template before rescheduling an interview.")

    existing_link = jc.interview_link
    if existing_link and "teams.microsoft.com" in existing_link:
        existing_link = None
    teams_link = existing_link or "https://interview.teckvalley.com/"
    
    res = schedule_candidate_interview(
        db=db,
        job_candidate_id=jc.id,
        scheduled_at=dt,
        interview_link=teams_link,
        is_reschedule=True,
    )
    
    return {
        "success": True,
        "message": "Interview rescheduled successfully",
        "data": {
            "link": teams_link,
            "scheduled_at": dt.strftime("%Y-%m-%dT%H:%M:%S"),
        }
    }


# ============================================================
# CANDIDATE OUTREACH & BATCH ARRAY INGESTION
# ============================================================
@router.post("/outreach/send-array")
@router.post("/outreach/invite")
async def api_send_outreach_endpoint(
    request: Request,
    db: Session = Depends(get_db),
):
    """Ingest an array or single candidate object for recruitment outreach.

    Detailed Functionality:
    - Flexible payload ingestion: supports a JSON array of candidates, a single candidate object,
      or a wrapped envelope `{"candidates": [...], "company_name": "...", "automate": "yes"}`.
    - Decodes Bearer token if present to attribute created jobs to the authenticated recruiter;
      otherwise falls back to the default system Admin user.
    - Automation Routing based on `automate`:
      * If `automate="yes"`: dispatches initial WhatsApp template invitation immediately via Key 1,
        logs message in `candidate_contacts`, and advances candidate to 'CONTACTED'.
      * If `automate="no"`: records candidate in database with status 'PENDING_OUTREACH',
        making them available for recruiter review and manual dispatch on `/outreach/pending`.

    Returns:
        dict: Execution summary with total, sent, queued, and skipped candidate metrics.

    Raises:
        HTTPException(400): If payload is not valid JSON or lacks mandatory candidate fields.
        HTTPException(500): On unhandled database or processing exceptions.
    """
    from jose import jwt, JWTError

    user = None
    # Bearer header (external callers) or the web app's login cookie
    token = request_token(request)
    if token:
        try:
            payload = jwt.decode(
                token,
                settings.JWT_SECRET_KEY,
                algorithms=[settings.JWT_ALGORITHM],
            )
            user_id = payload.get("sub")
            if user_id:
                user = db.get(User, UUID(str(user_id)))
        except (JWTError, ValueError, TypeError):
            user = None

    if not user:
        user = db.scalar(select(User).limit(1))
        if not user:
            from .auth import hash_password
            user = User(
                name="NM-HireX Admin",
                email="admin@nmhirex.com",
                # Placeholder owner only: random password, nobody can log in with it
                password_hash=hash_password(secrets.token_urlsafe(32)),
                role="ADMIN",
                status="APPROVED",
                is_active=True,
            )
            db.add(user)
            db.commit()
            db.refresh(user)

    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")

    candidates_list = []
    job_id = None
    company_name = None
    automate = "yes"
    # Batch-level requisition details (each candidate may also carry its own)
    batch_requisitions = None
    batch_status_code = None
    batch_message = None

    if isinstance(body, list):
        candidates_list = body
    elif isinstance(body, dict):
        automate = body.get("automate", "yes")
        if "candidates" in body and isinstance(body["candidates"], list):
            batch_requisitions = body.get("requisitions")
            batch_status_code = body.get("statusCode")
            batch_message = body.get("message")
            candidates_list = body["candidates"]
            job_id = body.get("job_id")
            company_name = body.get("company_name")
        elif ("user_name" in body or "name" in body) and (
            "phone_no" in body
            or "phone no" in body
            or "contact_no" in body
            or "phone" in body
            or "no" in body
            or "phone_number" in body
            or "mobile" in body
            or "email" in body
        ):
            candidates_list = [body]
            job_id = body.get("job_id")
            company_name = body.get("company_name")
        else:
            raise HTTPException(
                status_code=400,
                detail=(
                    "Expected an array of candidate objects with mandatory fields: "
                    "'user_name', 'email', 'phone_no', 'current_company', 'job_role', and 00'requisition_id'"
                ),
            )
    else:
        raise HTTPException(status_code=400, detail="Payload must be a JSON array or object")

    parsed_job_uuid = None
    if job_id:
        try:
            parsed_job_uuid = UUID(str(job_id))
        except (ValueError, TypeError):
            parsed_job_uuid = None

    try:
        result = send_naukri_outreach_array(
            db=db,
            job_id=parsed_job_uuid,
            candidates=candidates_list,
            company_name=company_name,
            user_id=user.id if user else None,
            automate=automate,
            requisitions=batch_requisitions,
            status_code=batch_status_code,
            message=batch_message,
        )
        return {"success": True, "data": result}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(exc))


class SendPendingOutreachRequest(BaseModel):
    """Payload schema for sending WhatsApp invites to selected pending candidates."""
    job_candidate_ids: list[UUID] = Field(description="Array of JobCandidate UUIDs selected for outreach.")


@router.get("/outreach/pending")
def api_get_pending_outreach(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Retrieve candidates queued for manual outreach review (`recruitment_status='PENDING_OUTREACH'`).

    Detailed Functionality:
    - Queries all candidate records currently in the manual review queue that have not yet
      received an outbound WhatsApp invitation.
    - Used by the `/outreach/pending` frontend page to present selectable candidate tables.

    Returns:
        list[dict]: Array of candidate objects with company, role, phone, and experience.
    """
    return get_outreach_queue(db, "PENDING_OUTREACH")


@router.post("/outreach/send-pending")
def api_send_pending_outreach(
    req: SendPendingOutreachRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Dispatch WhatsApp invitations to recruiter-selected candidates from the pending queue.

    Detailed Functionality:
    - Called when a recruiter selects one, multiple, or all candidates on `/outreach/pending`
      and clicks the WhatsApp icon action button.
    - Dispatches WhatsApp template message via Key 1 (`WHATSAPP_MESSAGE_API_KEY`).
    - Updates candidate status to 'CONTACTED' and logs contact history.

    Returns:
        dict: Summary of dispatched messages (sent, failed, skipped).
    """
    try:
        res = send_queued_outreach(db, req.job_candidate_ids, "PENDING_OUTREACH")
        return {"success": True, "data": res}
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(exc))



@router.get("/outreach/failed")
def api_get_failed_outreach(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return get_outreach_queue(db, "FAILED")


@router.post("/outreach/retry-failed")
def api_retry_failed_outreach(
    req: SendPendingOutreachRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return {"success": True, "data": send_queued_outreach(db, req.job_candidate_ids, "FAILED")}
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(exc))


# ============================================================
# WHATSAPP INTEGRATION GATEWAY PROXY ENDPOINTS (Key 2)
# ============================================================
from .gateway_client import (
    GatewayError,
    GatewayAuthError,
    GatewayForbiddenError,
    GatewayValidationError,
    GatewayRateLimitError,
    GatewayServerError,
    GatewayConnectionError,
)
from .gateway_service import (
    fetch_schedules,
    fetch_interview_results,
    add_candidate,
    fetch_joined_interview_data,
)
from .interview_results import get_interview_results
from datetime import date as CalendarDate


def _handle_gateway_exception(exc: Exception):
    """Translate low-level typed GatewayError exceptions into structured FastAPI HTTPExceptions.

    Detailed Functionality:
    - Extracts HTTP status code, request ID, and specific error code from `GatewayError`.
    - Formats a clean JSON error response for API callers.
    - Catches unexpected non-gateway exceptions and converts them to HTTP 500.

    Parameters:
        exc (Exception): Caught exception instance.

    Raises:
        HTTPException: Normalized FastAPI HTTPException.
    """
    if isinstance(exc, GatewayError):
        raise HTTPException(
            status_code=exc.status_code,
            detail={
                "success": False,
                "message": exc.message,
                "requestId": exc.request_id,
                "code": exc.error_code or f"HTTP_{exc.status_code}",
            },
        )
    raise HTTPException(
        status_code=500,
        detail={
            "success": False,
            "message": str(exc),
            "requestId": None,
            "code": "INTERNAL_SERVER_ERROR",
        },
    )


@router.post("/gateway/schedules", dependencies=[Depends(require_admin)])
def api_post_gateway_schedules(filters: dict = Body(default={})):
    """Retrieve scheduled interviews from WhatsApp Gateway via POST filter body.

    Returns:
        dict: List of scheduled interviews aggregated across all pages.
    """
    try:
        return fetch_schedules(filters)
    except Exception as exc:
        _handle_gateway_exception(exc)


@router.get("/gateway/schedules", dependencies=[Depends(require_admin)])
def api_get_gateway_schedules(
    page: int = Query(1, description="Page index."),
    pageSize: int = Query(50, description="Items per page."),
    startDate: str | None = Query(None, description="Start date filter (YYYY-MM-DD)."),
    endDate: str | None = Query(None, description="End date filter (YYYY-MM-DD)."),
    date: str | None = Query(None, description="Specific calendar date."),
    dateType: str | None = Query("interview_date", description="Field to filter date on."),
    is_registered: bool | None = Query(None, description="Filter by candidate registration status."),
    requisition_id: str | None = Query(None, description="Requisition filter."),
    candidate_email: str | None = Query(None, description="Candidate email search."),
    added_by_email: str | None = Query(None, description="Recruiter email."),
    search: str | None = Query(None, description="Free-text search term."),
    all: bool | None = Query(None, description="Fetch all flag."),
    auto_paginate: bool = Query(True, description="Whether to iterate through all pages automatically."),
):
    """Retrieve scheduled interviews from WhatsApp Gateway via query parameters (GET).

    Returns:
        dict: Standardized schedule list with pagination metrics.
    """
    filters = {
        "page": page,
        "pageSize": pageSize,
        "dateType": dateType,
    }
    if startDate:
        filters["startDate"] = startDate
    if endDate:
        filters["endDate"] = endDate
    if date:
        filters["date"] = date
    if is_registered is not None:
        filters["is_registered"] = is_registered
    if requisition_id:
        filters["requisition_id"] = requisition_id
    if candidate_email:
        filters["candidate_email"] = candidate_email
    if added_by_email:
        filters["added_by_email"] = added_by_email
    if search:
        filters["search"] = search
    if all is not None:
        filters["all"] = all

    try:
        return fetch_schedules(filters, auto_paginate=auto_paginate)
    except Exception as exc:
        _handle_gateway_exception(exc)


@router.post("/gateway/interview-results", dependencies=[Depends(require_admin)])
def api_post_gateway_interview_results(filters: dict = Body(default={})):
    """Retrieve candidate interview assessment results from WhatsApp Gateway via POST body.

    Returns:
        dict: Array of candidate scores, outcomes, and feedback across pages.
    """
    try:
        return fetch_interview_results(filters)
    except Exception as exc:
        _handle_gateway_exception(exc)


@router.get("/gateway/interview-results", dependencies=[Depends(require_admin)])
def api_get_gateway_interview_results(
    page: int = Query(1, description="Page index."),
    pageSize: int = Query(50, description="Items per page."),
    startDate: str | None = Query(None, description="Start date filter."),
    endDate: str | None = Query(None, description="End date filter."),
    date: str | None = Query(None, description="Specific date filter."),
    requisition_id: str | None = Query(None, description="Requisition ID filter."),
    candidate_email: str | None = Query(None, description="Candidate email lookup."),
    user_id: str | None = Query(None, description="Candidate ID filter."),
    added_by_email: str | None = Query(None, description="Recruiter email filter."),
    test_type: int | None = Query(None, description="Assessment test type ID."),
    result: str | None = Query(None, description="Outcome filter ('Pass', 'Fail')."),
    search: str | None = Query(None, description="Text search."),
    all: bool | None = Query(None, description="Fetch all records flag."),
    auto_paginate: bool = Query(True, description="Iterate all pages."),
):
    """Retrieve candidate interview assessment results from WhatsApp Gateway via query parameters (GET).

    Returns:
        dict: Standardized candidate test results with pagination metadata.
    """
    filters = {
        "page": page,
        "pageSize": pageSize,
    }
    if startDate:
        filters["startDate"] = startDate
    if endDate:
        filters["endDate"] = endDate
    if date:
        filters["date"] = date
    if requisition_id:
        filters["requisition_id"] = requisition_id
    if candidate_email:
        filters["candidate_email"] = candidate_email
    if user_id:
        filters["user_id"] = user_id
    if added_by_email:
        filters["added_by_email"] = added_by_email
    if test_type is not None:
        filters["test_type"] = test_type
    if result:
        filters["result"] = result
    if search:
        filters["search"] = search
    if all is not None:
        filters["all"] = all

    try:
        return fetch_interview_results(filters, auto_paginate=auto_paginate)
    except Exception as exc:
        _handle_gateway_exception(exc)


@router.get("/user/interview-results")
def api_user_interview_results(
    start_date: CalendarDate = Query(..., description="First day (YYYY-MM-DD)."),
    end_date: CalendarDate = Query(..., description="Last day (YYYY-MM-DD)."),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Interview and test results for candidates who took them between two dates.

    Recruiters see every result, the same as admins. A candidate another recruiter has claimed
    is not on this recruiter's dashboard, so the row is marked and the page drops its dashboard link.
    """
    try:
        data = get_interview_results(db, start_date, end_date)
        hidden = hidden_from_recruiter(db, user)
        for row in data["results"]:
            if row.get("hirex"):
                row["hirex"]["on_my_dashboard"] = row["hirex"]["job_candidate_id"] not in hidden
        return data
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except GatewayForbiddenError:
        raise HTTPException(
            status_code=502,
            detail="Interview results can't load yet: the server's API key isn't allowed to read "
                   "them from the interview platform. Add a key with the interviews:read permission "
                   "as NMHIREX_INTERVIEWS_API_KEY in the backend settings.",
        )
    except GatewayError as exc:
        raise HTTPException(status_code=502, detail=f"Couldn't load interview results: {exc.message}")


@router.get("/gateway/interviews-joined", dependencies=[Depends(require_admin)])
def api_get_gateway_joined_interviews(
    startDate: str | None = Query(None, description="Start date filter."),
    endDate: str | None = Query(None, description="End date filter."),
    requisition_id: str | None = Query(None, description="Requisition ID filter."),
    search: str | None = Query(None, description="Candidate search term."),
):
    """Fetch schedules and interview assessment results merged relationally on `schedule_id` and `requisition_id`.

    Returns:
        dict: Merged dataset combining interview schedules with final test scores.
    """
    filters = {}
    if startDate:
        filters["startDate"] = startDate
    if endDate:
        filters["endDate"] = endDate
    if requisition_id:
        filters["requisition_id"] = requisition_id
    if search:
        filters["search"] = search

    try:
        return fetch_joined_interview_data(filters)
    except Exception as exc:
        _handle_gateway_exception(exc)


@router.post("/gateway/add-candidate")
@router.post("/gateway/candidates")
def api_post_gateway_add_candidate(
    candidate_input: dict = Body(...),
    db: Session = Depends(get_db),
):
    """Register candidate on WhatsApp Gateway, schedule interview, and persist records in DB.

    Detailed Workflow:
    - Strips internal `automate` flag so it never leaks upstream.
    - Finds or creates `Candidate`, `Job`, and `JobCandidate` records in PostgreSQL.
    - Reads `requisition_id` and `request_id` from DB records (`JobCandidate` / `Candidate` / `Job`).
    - Calls external Gateway write API (`/api/integrations/whatsapp/raw/add-candidate`) via Key 2.
    - Captures the generated `registrationUrl` (custom online test link).
    - Saves `registrationUrl` and updates recruitment status to 'INTERVIEW_SCHEDULED'.

    Returns:
        dict: Gateway response containing candidate ID and `registrationUrl`.
    """
    try:
        # Strictly ensure 'automate' key is never forwarded to add-candidate gateway API
        candidate_input.pop("automate", None)

        from .models import Candidate, JobCandidate, Job, User
        from .tools_function import _clean_whatsapp_phone
        from sqlalchemy import select

        c_name = str(candidate_input.get("user_name") or candidate_input.get("name") or "").strip()
        c_phone = str(
            candidate_input.get("phone_no")
            or candidate_input.get("phone no")
            or candidate_input.get("contact_no")
            or candidate_input.get("phone")
            or candidate_input.get("no")
            or ""
        ).strip()
        c_email = str(candidate_input.get("email") or "").strip()
        c_company = str(candidate_input.get("current_company") or candidate_input.get("company") or "").strip()
        c_role = str(candidate_input.get("job_role") or candidate_input.get("role") or "").strip()
        c_req_id = str(candidate_input.get("requisition_id") or "").strip()
        c_date = str(candidate_input.get("interview_date") or "").strip()
        c_time = str(candidate_input.get("interview_time") or "").strip()

        clean_phone = _clean_whatsapp_phone(c_phone) if c_phone else ""
        matches = _find_matching_candidates(
            db,
            raw_phone=c_phone,
            clean_phone=clean_phone,
            email=c_email,
        )
        cand = matches[0] if matches else None

        if not cand and c_name:
            cand = Candidate(
                name=c_name,
                phone=clean_phone or c_phone,
                email=c_email if c_email else None,
                current_company=c_company if c_company else None,
                current_role=c_role if c_role else None,
                requisition_id=c_req_id if c_req_id else None,
            )
            db.add(cand)
            db.flush()
        elif cand and c_req_id and not cand.requisition_id:
            cand.requisition_id = c_req_id

        # Job & JobCandidate for interview schedule
        jc = None
        if cand:
            job = db.scalar(select(Job).where(Job.title == (c_role or "General Position")).limit(1))
            if not job:
                user = db.scalar(select(User).limit(1))
                job = Job(
                    title=c_role or "General Position",
                    status="ACTIVE",
                    created_by=user.id if user else None,
                )
                db.add(job)
                db.flush()

            jc = db.scalar(
                select(JobCandidate).where(
                    JobCandidate.job_id == job.id,
                    JobCandidate.candidate_id == cand.id,
                )
            )
            if not jc:
                jc = JobCandidate(
                    job_id=job.id,
                    candidate_id=cand.id,
                    is_shortlisted=True,
                    recruitment_status="INTERVIEW_SCHEDULED",
                    requisition_id=c_req_id or cand.requisition_id,
                )
                db.add(jc)
                db.flush()

            if c_date and c_time:
                try:
                    dt = parse_interview_datetime(c_date, c_time)
                    jc.interview_scheduled_at = dt
                    jc.recruitment_status = "INTERVIEW_SCHEDULED"
                except Exception:
                    pass

            db.commit()

            # Read requisition_id and request_id from database (preferring explicit input -> jc -> cand -> job)
            db_requisition_id = (
                c_req_id
                or (jc.requisition_id.strip() if jc and jc.requisition_id else "")
                or (cand.requisition_id.strip() if cand and cand.requisition_id else "")
                or (job.requisition_id.strip() if job and job.requisition_id else "")
            )
            if db_requisition_id:
                candidate_input["requisition_id"] = db_requisition_id

            db_request_id = (
                str(candidate_input.get("request_id") or "").strip()
                or (jc.request_id.strip() if jc and jc.request_id else "")
                or str(jc.id)
            )
            candidate_input["request_id"] = db_request_id

            jc.request_id = db_request_id
            if db_requisition_id:
                jc.requisition_id = db_requisition_id
                if not cand.requisition_id:
                    cand.requisition_id = db_requisition_id
            db.commit()

        gw_meta: dict = {}
        try:
            res = add_candidate(candidate_input, meta=gw_meta)
        except Exception as gw_err:
            if jc:
                record_add_candidate_result(db, jc, gw_meta.get("http_status"), error=gw_err)
            raise

        reg_url = res.get("registrationUrl")
        if jc and reg_url:
            jc.interview_link = reg_url
            jc.registration_url = reg_url
            db.commit()
        if jc:
            record_add_candidate_result(db, jc, gw_meta.get("http_status"), response=res)

        return {
            "success": True,
            "message": "Candidate created and interview scheduled successfully.",
            "registrationUrl": res.get("registrationUrl"),
            "data": res,
        }
    except Exception as exc:
        db.rollback()
        _handle_gateway_exception(exc)


# ============================================================
# CONTACT HISTORY MANAGER ENDPOINTS
# ============================================================
from .contact_history import (
    lookup_candidate_contact_info,
    reset_phones_contact_history,
    delete_candidates_by_phone,
    get_phone_suggestions,
    get_saved_phone_history,
    delete_saved_phone_history,
    clear_all_saved_phone_history,
)


class PhoneLookupRequest(BaseModel):
    """Payload schema for candidate contact info and status lookup by phone numbers."""
    phones: list[str] = Field(description="Array of phone numbers to look up in the candidate database.")


class PhoneResetRequest(BaseModel):
    """Payload schema for resetting outreach contact history and status for phone numbers."""
    phones: list[str] = Field(default=[], description="Array of phone numbers to reset.")
    clear_all: bool = Field(default=False, description="If True, resets outreach contact history across all candidates.")
    password: str = Field(default="", description="Admin action password required to reset contact history.")


class CandidateDeleteRequest(BaseModel):
    """Payload schema for permanently deleting candidate master records from database."""
    phones: list[str] = Field(description="Array of phone numbers whose candidate records should be deleted.")
    password: str = Field(default="", description="Admin action password required to delete candidate records.")



@router.get("/contact-history/suggestions", dependencies=[Depends(require_admin)])
def api_contact_history_suggestions(
    q: str = Query(..., min_length=1, description="Phone digits or name prefix for autocomplete suggestions."),
    limit: int = Query(12, ge=1, le=50, description="Max suggestions to return."),
    db: Session = Depends(get_db),
):
    """Retrieve fast autocomplete suggestions for entered digits or candidate names.

    Searches across both previously entered search history and existing candidate master profiles.
    """
    suggestions = get_phone_suggestions(db=db, query_str=q, limit=limit)
    return {
        "success": True,
        "suggestions": suggestions,
    }


@router.post("/contact-history/lookup", dependencies=[Depends(require_admin)])
def api_contact_history_lookup(
    req: PhoneLookupRequest,
    db: Session = Depends(get_db),
):
    """Look up candidate profile, recruitment status, and contact history count for phone numbers.

    If a number is not found, returns a clear 'found: false' message and saves it to history.
    """
    if not req.phones:
        return {"success": True, "data": []}

    results = lookup_candidate_contact_info(db=db, phones=req.phones)
    return {
        "success": True,
        "data": results,
    }


@router.post("/contact-history/reset", dependencies=[Depends(require_admin)])
def api_contact_history_reset(
    req: PhoneResetRequest,
    db: Session = Depends(get_db),
):
    """Reset contact history and restore JobCandidate recruitment status to 'NEW'.

    - Deletes associated CandidateContact audit records.
    - Resets JobCandidate status to 'NEW' and clears reminder/reschedule tokens.
    - If a number is not found in candidate records, reports a clear NOT_FOUND status.
    - Persists phone interaction in reset_phone_history.
    """
    if not req.password or req.password != settings.ADMIN_ACTION_PASSWORD:
        raise HTTPException(status_code=403, detail="Invalid admin password. Action denied.")

    try:
        res = reset_phones_contact_history(
            db=db,
            target_phones=req.phones,
            clear_all=req.clear_all,
        )
        return res
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to reset contact history: {str(exc)}")


@router.post("/contact-history/delete-candidate", dependencies=[Depends(require_admin)])
def api_contact_history_delete_candidate(
    req: CandidateDeleteRequest,
    db: Session = Depends(get_db),
):
    """Permanently delete candidate records from the database for the given phone numbers.

    Subsequent searches or lookups for these numbers will report 'Candidate Not Found'.
    """
    if not req.password or req.password != settings.ADMIN_ACTION_PASSWORD:
        raise HTTPException(status_code=403, detail="Invalid admin password. Action denied.")

    if not req.phones:
        raise HTTPException(status_code=400, detail="No phone numbers provided.")
    try:
        res = delete_candidates_by_phone(db=db, target_phones=req.phones)
        return res
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to delete candidate: {str(exc)}")



@router.get("/contact-history/history", dependencies=[Depends(require_admin)])
def api_contact_history_list(
    limit: int = Query(50, ge=1, le=200, description="Max history records to return."),
    db: Session = Depends(get_db),
):
    """Retrieve saved phone number history sorted by most recently updated."""
    history_items = get_saved_phone_history(db=db, limit=limit)
    return {
        "success": True,
        "history": history_items,
    }


@router.delete("/contact-history/history/{identifier}", dependencies=[Depends(require_admin)])
def api_contact_history_delete(
    identifier: str,
    db: Session = Depends(get_db),
):
    """Remove a phone number from saved search history by UUID or phone number."""
    deleted = delete_saved_phone_history(db=db, identifier=identifier)
    if not deleted:
        raise HTTPException(status_code=404, detail="Phone number record not found in search history")

    return {
        "success": True,
        "message": f"Phone number '{identifier}' removed from saved history.",
    }


@router.delete("/contact-history/history", dependencies=[Depends(require_admin)])
def api_contact_history_clear_all(
    db: Session = Depends(get_db),
):
    """Clear all saved phone search history from the database."""
    count = clear_all_saved_phone_history(db=db)
    return {
        "success": True,
        "deleted_count": count,
        "message": f"Successfully cleared {count} search history record(s).",
    }

