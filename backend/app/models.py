"""PostgreSQL SQLAlchemy Models for NM-HireX WhatsApp Outreach & Recruitment.

This module defines the relational database schema representing the entire recruitment lifecycle:
1. `User`: Recruiter and admin accounts, password hashes, and access roles.
2. `Job`: Job requisitions, job descriptions, work mode, and requisition mapping.
3. `Candidate`: Candidate master profiles, contact information, experience, and profile summaries.
4. `JobCandidate`: Pivot entity tracking candidate-job associations, recruitment lifecycle stages
   ('NEW', 'PENDING_OUTREACH', 'CONTACTED', 'INTERESTED', 'INTERVIEW_SCHEDULED'), interview appointment slots,
   online test links (`registration_url`), single-use `reschedule_token`, and reminder tracking flags.
5. `CandidateContact`: Complete audit log of inbound/outbound WhatsApp communications, intent classification,
   and provider delivery timestamps.
6. Legacy compatibility stubs: Dummy classes to prevent import breakages from older modules.
"""

from datetime import datetime
from decimal import Decimal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID as PGUUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def ist_now() -> datetime:
    """Return current wall-clock time in IST (Asia/Kolkata) as a naive datetime."""
    return datetime.now(ZoneInfo("Asia/Kolkata")).replace(tzinfo=None)


class Base(DeclarativeBase):
    """Base declarative class from which all NM-HireX database models inherit."""
    pass


# ============================================================
# 1. USERS (Authentication & Role Management)
# ============================================================
class User(Base):
    """Represents a recruiter, hiring manager, or administrator account.

    Stores authentication credentials, role assignments, and account activation states.
    """
    __tablename__ = "users"

    id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), primary_key=True, default=uuid4,
        doc="Primary key UUID for user identification."
    )
    name: Mapped[str] = mapped_column(
        String(150), nullable=False,
        doc="Full display name of the user."
    )
    email: Mapped[str] = mapped_column(
        String(255), unique=True, nullable=False,
        doc="Unique login email address for authentication."
    )
    role: Mapped[str] = mapped_column(
        String(30), default="RECRUITER", nullable=False,
        doc="User role ('ADMIN' or 'RECRUITER') governing access control."
    )
    status: Mapped[str] = mapped_column(
        String(30), default="PENDING", nullable=False,
        doc="Approval status of the user account ('ACTIVE', 'PENDING', 'SUSPENDED')."
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, default=True, nullable=False,
        doc="Whether the user account is active. If False, login is denied."
    )
    password_hash: Mapped[str] = mapped_column(
        String(255), nullable=False,
        doc="Bcrypt-hashed password string."
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), default=ist_now,
        doc="Timestamp when user was created (IST)."
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False),
        default=ist_now,
        onupdate=ist_now,
        doc="Timestamp when user was last updated (IST)."
    )


# ============================================================
# 2. JOBS (Role / Position container)
# ============================================================
class Job(Base):
    """Represents a job opening or requisition within the recruiting system.

    Maintains role details, requirements, work mode, and requisition linkages.
    """
    __tablename__ = "jobs"

    id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), primary_key=True, default=uuid4,
        doc="Primary key UUID for the job requisition."
    )
    created_by: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True, index=True,
        doc="Foreign key to the User who created or owns this job."
    )
    title: Mapped[str] = mapped_column(
        String(255), nullable=False,
        doc="Job title (e.g. 'Senior Python Developer')."
    )
    description: Mapped[str | None] = mapped_column(
        Text,
        doc="Detailed job description and responsibilities."
    )
    location: Mapped[str | None] = mapped_column(
        String(255),
        doc="Job location (e.g. 'Noida, India', 'Remote')."
    )
    work_mode: Mapped[str | None] = mapped_column(
        String(50),
        doc="Work mode classification ('Onsite', 'Remote', 'Hybrid')."
    )
    status: Mapped[str] = mapped_column(
        String(50), default="ACTIVE", nullable=False,
        doc="Requisition status ('ACTIVE', 'CLOSED', 'ARCHIVED')."
    )
    requisition_id: Mapped[str | None] = mapped_column(
        String(255), nullable=True,
        doc="External requisition identifier mapped to gateway systems."
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), default=ist_now,
        doc="Timestamp when the job opening was created (IST)."
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False),
        default=ist_now,
        onupdate=ist_now,
        doc="Timestamp when the job opening was last updated (IST)."
    )


# ============================================================
# 3. CANDIDATES (Candidate Profiles)
# ============================================================
class Candidate(Base):
    """Represents a candidate's master profile record.
 
    Contains personal contact details, total experience, current employer, and resume text.
    """
    __tablename__ = "candidates"

    id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), primary_key=True, default=uuid4,
        doc="Primary key UUID for the candidate."
    )
    name: Mapped[str] = mapped_column(
        String(255), nullable=False,
        doc="Full name of the candidate."
    )
    email: Mapped[str | None] = mapped_column(
        String(255),
        doc="Candidate's primary email address."
    )
    phone: Mapped[str | None] = mapped_column(
        String(50), index=True,
        doc="Normalized E.164 phone number used for WhatsApp messaging."
    )
    location: Mapped[str | None] = mapped_column(
        String(255),
        doc="Candidate's current residential city/region."
    )
    total_experience_years: Mapped[Decimal | None] = mapped_column(
        Numeric(5, 2),
        doc="Total work experience in years."
    )
    current_company: Mapped[str | None] = mapped_column(
        String(255),
        doc="Candidate's current employer organization."
    )
    current_role: Mapped[str | None] = mapped_column(
        String(255),
        doc="Candidate's current job title or designation."
    )
    requisition_id: Mapped[str | None] = mapped_column(
        String(255),
        nullable=True,
        index=True,
        doc="External requisition ID associated with the candidate from outreach input."
    )
    notice_period_days: Mapped[int | None] = mapped_column(
        Integer,
        doc="Official notice period in calendar days."
    )
    profile_summary: Mapped[str | None] = mapped_column(
        Text,
        doc="AI or recruiter generated candidate profile summary."
    )
    raw_profile_text: Mapped[str | None] = mapped_column(
        Text,
        doc="Raw text extracted from candidate resume or profile import."
    )
    normalized_profile: Mapped[dict | None] = mapped_column(
        JSONB,
        doc="Parsed structured profile data (skills, history, education)."
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), default=ist_now,
        doc="Timestamp when candidate was first registered in NM-HireX (IST)."
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False),
        default=ist_now,
        onupdate=ist_now,
        doc="Timestamp when candidate profile was last updated (IST)."
    )


# ============================================================
# 4. JOB_CANDIDATES (Recruitment Workflow, Status & Scheduling)
# ============================================================
class JobCandidate(Base):
    """Associates a Candidate with a specific Job opening and tracks pipeline status.

    Maintains candidate recruitment status, interview scheduling timestamps,
    assessment test URLs, automated reminder dispatch flags, and rescheduling tokens.
    """
    __tablename__ = "job_candidates"

    id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), primary_key=True, default=uuid4,
        doc="Primary key UUID for this specific job-candidate association."
    )
    job_id: Mapped[UUID] = mapped_column(
        ForeignKey("jobs.id", ondelete="CASCADE"), nullable=False, index=True,
        doc="Foreign key to the Job requisition."
    )
    candidate_id: Mapped[UUID] = mapped_column(
        ForeignKey("candidates.id", ondelete="CASCADE"), nullable=False, index=True,
        doc="Foreign key to the Candidate profile."
    )
    source_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), nullable=True,
        doc="Optional tracking identifier for the candidate source."
    )
    eligibility_status: Mapped[str] = mapped_column(
        String(50), default="PENDING",
        doc="Candidate basic eligibility status ('ELIGIBLE', 'INELIGIBLE', 'PENDING')."
    )
    recruitment_status: Mapped[str] = mapped_column(
        String(50), default="NEW", index=True,
        doc="Current pipeline status ('NEW', 'PENDING_OUTREACH', 'CONTACTED', "
            "'INTERESTED', 'NOT_INTERESTED', 'INTERVIEW_SCHEDULED', 'COMPLETED', 'REJECTED')."
    )
    overall_score: Mapped[Decimal | None] = mapped_column(
        Numeric(5, 2),
        doc="Matching score percentage (0-100) from evaluation."
    )
    classification: Mapped[str | None] = mapped_column(
        String(50),
        doc="Fit tier ('STRONG', 'MODERATE', 'LOW')."
    )
    screening_status: Mapped[str | None] = mapped_column(
        String(50), nullable=True,
        doc="CV screening verdict from the outreach payload, normalised ('OK', 'NEEDS_REVIEW')."
    )
    cv_link: Mapped[str | None] = mapped_column(
        Text, nullable=True,
        doc="Link to the candidate's CV file, from the outreach payload."
    )
    screening_comments: Mapped[str | None] = mapped_column(
        Text, nullable=True,
        doc="Screening comments from the outreach payload (plain text or HTML)."
    )
    job_role: Mapped[str | None] = mapped_column(
        String(255), nullable=True,
        doc="Job role from the latest send-array payload for this application (not the candidate's own role)."
    )
    is_shortlisted: Mapped[bool] = mapped_column(
        Boolean, default=False,
        doc="Whether the candidate is shortlisted for outreach."
    )
    ranking_position: Mapped[int | None] = mapped_column(
        Integer,
        doc="Numerical ranking position among applicants for this job."
    )
    interview_scheduled_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=False),
        doc="Confirmed date and time of the candidate interview appointment stored in IST (Asia/Kolkata)."
    )
    interview_link: Mapped[str | None] = mapped_column(
        Text,
        doc="Candidate assessment link (e.g. Teckvalley portal or custom gateway test URL)."
    )
    registration_url: Mapped[str | None] = mapped_column(
        Text, nullable=True,
        doc="Gateway test registration URL returned by external add-candidate API."
    )
    external_candidate_status: Mapped[str | None] = mapped_column(
        String(100), nullable=True,
        doc="External gateway candidate state."
    )
    request_id: Mapped[str | None] = mapped_column(
        String(255), nullable=True, index=True,
        doc="Gateway request identifier mapped to this scheduled candidate record."
    )
    requisition_id: Mapped[str | None] = mapped_column(
        String(255), nullable=True, index=True,
        doc="Gateway requisition identifier mapped to this candidate record."
    )
    reschedule_token: Mapped[str | None] = mapped_column(
        String(36), unique=True, index=True,
        doc="Single-use secure UUID token permitting 1 candidate self-reschedule."
    )
    reminder_24h_sent: Mapped[bool] = mapped_column(
        Boolean, default=False,
        doc="Atomic flag indicating if the 24-hour WhatsApp reminder was dispatched."
    )
    reminder_1h_sent: Mapped[bool] = mapped_column(
        Boolean, default=False,
        doc="Atomic flag indicating if the 1-hour WhatsApp reminder was dispatched."
    )
    schedule_reminder_count: Mapped[int] = mapped_column(
        Integer, default=0, server_default="0", nullable=False,
        doc="How many 'please pick an interview slot' reminders were sent since the candidate replied interested."
    )
    last_schedule_reminder_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=False), nullable=True,
        doc="When the latest 'please pick an interview slot' reminder was sent (IST)."
    )
    # Outcome of the latest call to each external API (a new attempt overwrites the previous one)
    cta_status: Mapped[str | None] = mapped_column(
        String(20), nullable=True,
        doc="Latest interview-link (CTA) WhatsApp send: 'SENT' (accepted by the provider), 'FAILED', or 'SENDING' during a retry."
    )
    cta_http_status: Mapped[int | None] = mapped_column(
        Integer, nullable=True,
        doc="HTTP status returned for that CTA send (e.g. 202, 502); NULL if there was no response."
    )
    cta_error: Mapped[str | None] = mapped_column(
        Text, nullable=True,
        doc="Why the CTA send failed; NULL when it was sent."
    )
    cta_attempted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=False), nullable=True,
        doc="When the CTA send was last attempted (IST)."
    )
    add_candidate_status: Mapped[str | None] = mapped_column(
        String(20), nullable=True,
        doc="Latest gateway add-candidate call: 'SUCCESS', 'NO_LINK' (accepted, but no registrationUrl) or 'FAILED'."
    )
    add_candidate_http_status: Mapped[int | None] = mapped_column(
        Integer, nullable=True,
        doc="HTTP status returned by add-candidate (e.g. 200, 502); NULL if there was no response."
    )
    add_candidate_error: Mapped[str | None] = mapped_column(
        Text, nullable=True,
        doc="Why add-candidate failed or returned no link; NULL on success."
    )
    add_candidate_attempted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=False), nullable=True,
        doc="When add-candidate was last attempted (IST)."
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), default=ist_now,
        doc="Timestamp when candidate was associated with the job (IST)."
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False),
        default=ist_now,
        onupdate=ist_now,
        doc="Timestamp when status was last modified (IST)."
    )

    __table_args__ = (
        UniqueConstraint(
            "job_id",
            "candidate_id",
            name="uq_job_candidate",
        ),
    )


# ============================================================
# 5. CANDIDATE_CONTACTS (Outreach & WhatsApp Interaction Log)
# ============================================================
class CandidateContact(Base):
    """Maintains a comprehensive audit log of candidate communications.

    Records outbound outreach dispatches, template sends, inbound candidate replies,
    NLP intent classification results, delivery provider message IDs, and read receipts.
    """
    __tablename__ = "candidate_contacts"

    id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), primary_key=True, default=uuid4,
        doc="Primary key UUID for this contact communication event."
    )
    job_candidate_id: Mapped[UUID] = mapped_column(
        ForeignKey("job_candidates.id", ondelete="CASCADE"), nullable=False, index=True,
        doc="Foreign key to the specific JobCandidate association being contacted."
    )
    channel: Mapped[str | None] = mapped_column(
        String(50),
        doc="Communication channel ('WHATSAPP', 'EMAIL', 'SMS')."
    )
    message_type: Mapped[str | None] = mapped_column(
        String(100),
        doc="Direction and category ('OUTBOUND', 'INBOUND', 'TEMPLATE', 'CTA')."
    )
    message: Mapped[str | None] = mapped_column(
        Text,
        doc="Full content or body of the message sent or received."
    )
    provider: Mapped[str | None] = mapped_column(
        String(100),
        doc="Messaging service provider (e.g. 'NMVE')."
    )
    external_message_id: Mapped[str | None] = mapped_column(
        String(255), index=True,
        doc="Provider-assigned message ID for delivery status tracking."
       )
    status: Mapped[str | None] = mapped_column(
        String(50),
        doc="Delivery status ('SENT', 'DELIVERED', 'READ', 'FAILED', 'RECEIVED')."
    )
    sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=False),
        doc="Timestamp when message was dispatched to the provider (IST)."
    )
    delivered_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=False),
        doc="Timestamp when recipient device acknowledged delivery (IST)."
    )
    read_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=False),
        doc="Timestamp when candidate opened and read the message (IST)."
    )
    responded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=False),
        doc="Timestamp when candidate sent a reply (IST)."
    )
    response_text: Mapped[str | None] = mapped_column(
        Text,
        doc="Exact text reply received from the candidate."
    )
    response_intent: Mapped[str | None] = mapped_column(
        String(50),
        doc="Evaluated intent classification ('INTERESTED', 'NOT_INTERESTED', 'UNKNOWN')."
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), default=ist_now,
        doc="Timestamp when this contact record was created (IST)."
    )


# ============================================================
# 5b. RECRUITER_UPDATES (Recruiter task updates per candidate, visible to admins)
# ============================================================
class RecruiterUpdate(Base):
    """One task update a recruiter wrote for a candidate-job record.

    Every save adds a row, so the full history is kept; the dashboard shows the latest.
    Kept in its own table so saving an update does not change `job_candidates.updated_at`,
    which decides which job an incoming WhatsApp reply is matched to.
    """
    __tablename__ = "recruiter_updates"

    id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), primary_key=True, default=uuid4,
        doc="Primary key UUID for this update."
    )
    job_candidate_id: Mapped[UUID] = mapped_column(
        ForeignKey("job_candidates.id", ondelete="CASCADE"), nullable=False, index=True,
        doc="Candidate-job record this update is about."
    )
    user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True,
        doc="Recruiter who wrote the update."
    )
    status: Mapped[str | None] = mapped_column(
        String(100),
        doc="Update chosen from the dropdown (e.g. 'Interview done')."
    )
    note: Mapped[str | None] = mapped_column(
        Text,
        doc="Free-text update written by the recruiter."
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), default=ist_now, index=True,
        doc="Timestamp when the update was saved (IST)."
    )


# ============================================================
# 5c. CANDIDATE_CLAIMS (Which recruiter claimed an interested candidate)
# ============================================================
class CandidateClaim(Base):
    """The recruiter who claimed an interested candidate-job record.

    One claim per record, first come first served (the unique key stops two recruiters
    claiming at once). Claiming does not lock the candidate: any recruiter can still
    give updates. Kept in its own table so claiming does not change `job_candidates.updated_at`.
    """
    __tablename__ = "candidate_claims"

    id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), primary_key=True, default=uuid4,
        doc="Primary key UUID for this claim."
    )
    job_candidate_id: Mapped[UUID] = mapped_column(
        ForeignKey("job_candidates.id", ondelete="CASCADE"), nullable=False, unique=True, index=True,
        doc="Candidate-job record that was claimed."
    )
    user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True,
        doc="Recruiter who claimed the candidate."
    )
    claimed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), default=ist_now, index=True,
        doc="Timestamp when the candidate was claimed (IST)."
    )


# ============================================================
# 5d. CLAIM_TRANSFERS (Admin moving claims between recruiters: audit log + notification)
# ============================================================
class ClaimTransfer(Base):
    """One admin transfer of claimed candidates from one recruiter to another.

    Kept for the audit trail. It also carries the notification for the receiving recruiter,
    who sees it until `seen_at` is set. The recruiter who lost the claims is not notified,
    and the receiving recruiter is not shown who held the claims before.
    """
    __tablename__ = "claim_transfers"

    id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), primary_key=True, default=uuid4,
        doc="Primary key UUID for this transfer."
    )
    admin_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True,
        doc="Admin who made the transfer."
    )
    from_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True,
        doc="Recruiter who held the claims before."
    )
    to_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True,
        doc="Recruiter who received the claims."
    )
    candidate_count: Mapped[int] = mapped_column(
        Integer, default=0, nullable=False,
        doc="How many claimed candidates moved."
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), default=ist_now, index=True,
        doc="Timestamp of the transfer (IST)."
    )
    seen_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=False), nullable=True,
        doc="When the receiving recruiter dismissed the notification (IST); empty means unread."
    )


class ClaimTransferItem(Base):
    """One candidate-job record moved in a claim transfer."""
    __tablename__ = "claim_transfer_items"

    id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), primary_key=True, default=uuid4,
        doc="Primary key UUID for this item."
    )
    transfer_id: Mapped[UUID] = mapped_column(
        ForeignKey("claim_transfers.id", ondelete="CASCADE"), nullable=False, index=True,
        doc="Transfer this candidate was moved in."
    )
    job_candidate_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("job_candidates.id", ondelete="SET NULL"), nullable=True, index=True,
        doc="Candidate-job record whose claim moved."
    )
    requisition_id: Mapped[str | None] = mapped_column(
        String(100), nullable=True,
        doc="Requisition ID at the time of the transfer."
    )
    candidate_name: Mapped[str | None] = mapped_column(
        String(255), nullable=True,
        doc="Candidate name at the time of the transfer."
    )
    previous_claimed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=False), nullable=True,
        doc="When the original claim was made (IST)."
    )


# ============================================================
# 5d. REQUISITIONS (Requisition details sent with send-array)
# ============================================================
class Requisition(Base):
    """One requisition's details as sent in the `requisitions` block of /outreach/send-array.

    Keyed by the requisition number (`requisition_key`, e.g. '1326' for both 1326 and VE1326), so a
    later payload for the same requisition updates this row. `raw` keeps the block exactly as received.
    Candidates link to it through their own `requisition_id`.
    """
    __tablename__ = "requisitions"

    id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), primary_key=True, default=uuid4,
        doc="Primary key UUID for this requisition row."
    )
    requisition_key: Mapped[str] = mapped_column(
        String(100), unique=True, index=True, nullable=False,
        doc="Requisition number used to match candidates (digits only when the ID has them, e.g. '1326')."
    )
    external_id: Mapped[str | None] = mapped_column(String(100), nullable=True, doc="`id` exactly as sent.")
    job_title: Mapped[str | None] = mapped_column(String(255), nullable=True, doc="`jobTitle`.")
    department: Mapped[str | None] = mapped_column(String(255), nullable=True, doc="`department`.")
    job_description: Mapped[str | None] = mapped_column(Text, nullable=True, doc="`jobDescription`.")
    key_skills: Mapped[str | None] = mapped_column(Text, nullable=True, doc="`keySkills`.")
    location: Mapped[str | None] = mapped_column(String(255), nullable=True, doc="`location`.")
    minimum_exp: Mapped[str | None] = mapped_column(String(100), nullable=True, doc="`minimumExp`.")
    minimum_qualification: Mapped[str | None] = mapped_column(String(255), nullable=True, doc="`minimumQualification`.")
    primary_role: Mapped[str | None] = mapped_column(String(255), nullable=True, doc="`primaryRole`.")
    required_by: Mapped[str | None] = mapped_column(String(100), nullable=True, doc="`reqiredBy` (spelled so in the payload).")
    employment_type: Mapped[str | None] = mapped_column(String(100), nullable=True, doc="`employmentType`.")
    shift_type: Mapped[str | None] = mapped_column(String(100), nullable=True, doc="`shiftType`.")
    job_nature_type: Mapped[str | None] = mapped_column(String(100), nullable=True, doc="`jobNatureType`.")
    requested_by: Mapped[str | None] = mapped_column(String(255), nullable=True, doc="`requested_by`.")
    requested_by_email: Mapped[str | None] = mapped_column(String(255), nullable=True, doc="`requested_by_email`.")
    status: Mapped[str | None] = mapped_column(String(100), nullable=True, doc="Requisition `status` (not the candidate's screening status).")
    change_status_by: Mapped[str | None] = mapped_column(String(255), nullable=True, doc="`changeStatusBy`.")
    change_status_by_email: Mapped[str | None] = mapped_column(String(255), nullable=True, doc="`changeStatusByEmail`.")
    status_note: Mapped[str | None] = mapped_column(Text, nullable=True, doc="`statusNote`.")
    budget: Mapped[str | None] = mapped_column(String(100), nullable=True, doc="`budget`, as sent.")
    no_of_positions: Mapped[int | None] = mapped_column(Integer, nullable=True, doc="`noOfPositions`.")
    is_technical: Mapped[bool | None] = mapped_column(
        Boolean, nullable=True,
        doc="`is_technical`; sent to /add-candidate as technical_round (true = 1, false = 0)."
    )
    template_id: Mapped[str | None] = mapped_column(String(100), nullable=True, doc="`template_Id`.")
    source_created_at: Mapped[str | None] = mapped_column(String(64), nullable=True, doc="`createdAt`, as sent.")
    source_updated_at: Mapped[str | None] = mapped_column(String(64), nullable=True, doc="`updatedAt`, as sent.")
    approval_date: Mapped[str | None] = mapped_column(String(64), nullable=True, doc="`approvalDate`, as sent.")
    is_private: Mapped[bool | None] = mapped_column(Boolean, nullable=True, doc="`is_private`.")
    time_ago: Mapped[str | None] = mapped_column(String(100), nullable=True, doc="`time_ago`, as sent.")
    status_code: Mapped[str | None] = mapped_column(String(50), nullable=True, doc="`statusCode` of the last payload.")
    message: Mapped[str | None] = mapped_column(Text, nullable=True, doc="`message` of the last payload.")
    raw: Mapped[dict | None] = mapped_column(JSONB, nullable=True, doc="The requisition block exactly as last received.")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), default=ist_now, doc="When HireX first stored this requisition (IST)."
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), default=ist_now, onupdate=ist_now, doc="When HireX last updated it (IST)."
    )


# ============================================================
# 6. RESET_PHONE_HISTORY (Persistent History for Contact History Manager)
# ============================================================
class ResetPhoneHistory(Base):
    """Tracks search, lookup, and reset history for candidate phone numbers.

    Provides persistent storage of previously entered phone numbers in the Contact History
    Manager page, enabling autocomplete suggestions, recent search lists, and removal of
    saved search history records.
    """
    __tablename__ = "reset_phone_history"

    id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), primary_key=True, default=uuid4,
        doc="Primary key UUID for this history entry."
    )
    phone: Mapped[str] = mapped_column(
        String(50), unique=True, index=True, nullable=False,
        doc="Normalized or standard phone number."
    )
    raw_phone: Mapped[str | None] = mapped_column(
        String(50), nullable=True,
        doc="Original phone string entered by user."
    )
    candidate_name: Mapped[str | None] = mapped_column(
        String(255), nullable=True,
        doc="Cached candidate name associated with this phone number."
    )
    last_status: Mapped[str | None] = mapped_column(
        String(50), nullable=True,
        doc="Last operation status ('FOUND', 'NOT_FOUND', 'RESET_SUCCESS')."
    )
    reset_count: Mapped[int] = mapped_column(
        Integer, default=0, nullable=False,
        doc="Total number of times contact history was reset for this number."
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), default=ist_now,
        doc="Timestamp when number was first entered (IST)."
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=False), default=ist_now, onupdate=ist_now,
        doc="Timestamp when number was last searched or reset (IST)."
    )



# ============================================================
# LEGACY COMPATIBILITY STUBS (NOT registered as DB tables)
# These classes do NOT inherit from Base and are NOT created in PostgreSQL.
# Provided to prevent import errors in any older scripts.
# ============================================================
class _UnusedLegacyTable:
    """Stub class representing deprecated tables that are no longer part of NM-HireX."""
    pass

JobRequirement = _UnusedLegacyTable
JobSource = _UnusedLegacyTable
Resume = _UnusedLegacyTable
CandidateSource = _UnusedLegacyTable
SkillTaxonomy = _UnusedLegacyTable
CandidateSkill = _UnusedLegacyTable
CandidateExperience = _UnusedLegacyTable
CandidateEducation = _UnusedLegacyTable
CandidateCertification = _UnusedLegacyTable
CandidateProject = _UnusedLegacyTable
ScreeningResult = _UnusedLegacyTable
ScreeningRun = _UnusedLegacyTable
CandidateStatusHistory = _UnusedLegacyTable
CandidateAssessment = _UnusedLegacyTable
IntegrationEvent = _UnusedLegacyTable
AIExtractionLog = _UnusedLegacyTable
