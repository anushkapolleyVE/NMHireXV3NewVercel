import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import inspect, text

from .api import router
from .auth import ensure_admin_user
from .config import CORS_ORIGIN_REGEX, TRUSTED_ORIGINS
from .database import engine, ensure_ist_datetime_columns
from .models import Base
from .scheduler import check_interview_reminders, check_schedule_reminders


def ensure_schema_additions() -> None:
    """Add columns and indexes introduced after a table was first created.

    ALTER TABLE and CREATE INDEX lock the table even when there is nothing to add, which can
    deadlock with requests still being served (for example by the old instance during a deploy).
    So each one runs only if it is missing, in its own short transaction.
    """
    if engine.dialect.name != "postgresql":
        return

    inspector = inspect(engine)
    columns = {
        table: {column["name"] for column in inspector.get_columns(table)}
        for table in ("candidates", "job_candidates")
    }
    indexes = {index["name"] for index in inspector.get_indexes("candidates")}

    statements = []
    for table, column, definition in (
        ("candidates", "requisition_id", "VARCHAR(255)"),
        ("job_candidates", "schedule_reminder_count", "INTEGER NOT NULL DEFAULT 0"),
        ("job_candidates", "last_schedule_reminder_at", "TIMESTAMP"),
        ("job_candidates", "screening_status", "VARCHAR(50)"),
        ("job_candidates", "cv_link", "TEXT"),
        ("job_candidates", "screening_comments", "TEXT"),
        ("job_candidates", "job_role", "VARCHAR(255)"),
        ("job_candidates", "cta_status", "VARCHAR(20)"),
        ("job_candidates", "cta_http_status", "INTEGER"),
        ("job_candidates", "cta_error", "TEXT"),
        ("job_candidates", "cta_attempted_at", "TIMESTAMP"),
        ("job_candidates", "add_candidate_status", "VARCHAR(20)"),
        ("job_candidates", "add_candidate_http_status", "INTEGER"),
        ("job_candidates", "add_candidate_error", "TEXT"),
        ("job_candidates", "add_candidate_attempted_at", "TIMESTAMP"),
    ):
        if column not in columns[table]:
            statements.append(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {column} {definition}")
    if "ix_candidates_requisition_id" not in indexes:
        statements.append(
            "CREATE INDEX IF NOT EXISTS ix_candidates_requisition_id ON candidates (requisition_id)"
        )

    for statement in statements:
        with engine.begin() as conn:
            # Give up rather than queue behind (and block) live requests
            conn.execute(text("SET LOCAL lock_timeout = '10s'"))
            conn.execute(text(statement))


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Create missing tables for database
    Base.metadata.create_all(bind=engine)
    ensure_schema_additions()
    ensure_ist_datetime_columns()
    ensure_admin_user()

    async def run_scheduler():
        while True:
            try:
                await asyncio.to_thread(check_interview_reminders)
            except Exception as e:
                print(f"Scheduler error: {e}")
            await asyncio.sleep(30)

    # Separate loop: a slow batch of sends here must not delay the interview reminders above,
    # which only fire within a 2-minute window.
    async def run_schedule_reminders():
        while True:
            try:
                await asyncio.to_thread(check_schedule_reminders)
            except Exception as e:
                print(f"Schedule reminder error: {e}")
            await asyncio.sleep(300)

    tasks = [
        asyncio.create_task(run_scheduler()),
        asyncio.create_task(run_schedule_reminders()),
    ]
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()


app = FastAPI(
    title="NM-HireX",
    version="1.0.0",
    lifespan=lifespan,
)

# Origins are listed in config.py (also used to decide who may use the login cookie)
app.add_middleware(
    CORSMiddleware,
    allow_origins=TRUSTED_ORIGINS,
    allow_origin_regex=CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    # Lets the frontend read the file name of a downloaded CV
    expose_headers=["Content-Disposition"],
)

app.include_router(router)


@app.api_route("/", methods=["GET", "HEAD"])
def root():
    return {
        "service": "NM-HireX",
        "status": "running",
    }
