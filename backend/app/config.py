# from pathlib import Path
# from pydantic_settings import BaseSettings, SettingsConfigDict

# backend_env = Path(__file__).resolve().parent.parent / ".env"


# class Settings(BaseSettings):
#     """NM-HireX application settings."""

#     model_config = SettingsConfigDict(
#         env_file=(str(backend_env), ".env"),
#         extra="ignore",
#     )

#     # ---------------------------------------------------------
#     # DATABASE
#     # ---------------------------------------------------------
#     DATABASE_URL: str = "sqlite:///./nmhirex_local.db"

#     # ---------------------------------------------------------
#     # AI / LLM
#     # ---------------------------------------------------------
#     GROQ_API_KEY: str = ""
#     GROQ_BASE_URL: str = "https://api.groq.com/openai/v1"
#     OPENAI_API_KEY: str = ""

#     # ---------------------------------------------------------
#     # AUTHENTICATION
#     # ---------------------------------------------------------
#     JWT_SECRET_KEY: str
#     JWT_ALGORITHM: str = "HS256"
#     JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int = 60

#     # ---------------------------------------------------------
#     # AI MODELS
#     # ---------------------------------------------------------
#     EXTRACTION_MODEL: str = "openai/gpt-oss-120b"
#     EVALUATION_MODEL: str = "openai/gpt-oss-120b"

#     # ---------------------------------------------------------
#     # RESUME / CANDIDATE MATCHING
#     # ---------------------------------------------------------
#     TOP_K_VECTOR: int = 150
#     SEMANTIC_TOP_K: int = 100
#     TOP_N: int = 50

#     # ---------------------------------------------------------
#     # DIRECTORIES
#     # ---------------------------------------------------------
#     RESUME_DIR: str = "data/resumes"
#     JD_DIR: str = "data/job_descriptions"

#     # ---------------------------------------------------------
#     # RESUME MATCHING API
#     # ---------------------------------------------------------
#     RESUME_MATCHING_BASE_URL: str = (
#         "https://d4u8k6edt3njs.cloudfront.net/api/public/resume-matching/v1"
#     )

#     RESUME_MATCHING_API_KEY: str = ""

#     RESUME_MATCHING_TIMEOUT_SECONDS: int = 60

#     RESUME_MATCHING_POLL_MAX_ATTEMPTS: int = 6

#     RESUME_MATCHING_POLL_DEFAULT_WAIT_SECONDS: int = 5

#     # ---------------------------------------------------------
#     # OUTREACH
#     # ---------------------------------------------------------
#     OUTREACH_TOP_N: int = 50

#     # ---------------------------------------------------------
#     # WHATSAPP / NMVE (KEY 1: SEND WHATSAPP MESSAGES ONLY)
#     # ---------------------------------------------------------
#     WHATSAPP_MESSAGE_API_KEY: str = ""
#     WHATSAPP_API_KEY: str = ""

#     WHATSAPP_BASE_URL: str = (
#         "https://nmve.io/whatsapp/api/integrations/whatsapp/messages"
#     )

#     WHATSAPP_STAGE_NUMBER: str = ""

#     WHATSAPP_CALLBACK_URL: str = (
#         "https://nmhirex.onrender.com/api/webhooks/whatsapp"
#     )

#     # Template used for the initial candidate shortlisting outreach
#     WHATSAPP_TEMPLATE_NAME: str = "candidate_shortlisted_outreach"

#     WHATSAPP_TEMPLATE_LANGUAGE: str = "en"

#     # Company name injected into the outreach template body params
#     WHATSAPP_COMPANY_NAME: str = "the company"

#     # ---------------------------------------------------------
#     # WHATSAPP TEST MODE
#     # ---------------------------------------------------------
#     # When True, all outgoing WhatsApp messages will be sent
#     # to WHATSAPP_TEST_NUMBER instead of the candidate's number.
#     WHATSAPP_TEST_MODE: bool = False
#     WHATSAPP_TEST_NUMBER: str = ""

#     # ---------------------------------------------------------
#     # FRONTEND / SCHEDULING
#     # ---------------------------------------------------------
#     FRONTEND_URL: str = "http://localhost:5173"

#     # ---------------------------------------------------------
#     # WEBHOOK
#     # ---------------------------------------------------------
#     # Optional webhook verification secret.
#     WEBHOOK_SECRET: str = ""

#     # ---------------------------------------------------------
#     # WHATSAPP INTEGRATION GATEWAY (KEY 2: GENERATE TEST URL FROM /addcandidates)
#     # ---------------------------------------------------------
#     # Gateway base URL without trailing slash (e.g. https://gateway.example.com)
#     NMHIREX_GATEWAY_URL: str = ""
#     # Bearer token in format wa_live_<keyId>_<secret> (Used strictly for Gateway & /addcandidates)
#     NMHIREX_GATEWAY_API_KEY: str = ""
#     NMHIREX_API_KEY: str = ""
#     NMHIREX_GATEWAY_TIMEOUT_SECONDS: int = 25
#     # Default requisition ID if not provided by candidate or job (e.g. 506)
#     NMHIREX_DEFAULT_REQUISITION_ID: int = 506


# settings = Settings()
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

backend_env = Path(__file__).resolve().parent.parent / ".env"


class Settings(BaseSettings):
    """NM-HireX application settings."""

    model_config = SettingsConfigDict(
        env_file=(str(backend_env), ".env"),
        extra="ignore",
    )

    # ---------------------------------------------------------
    # DATABASE
    # ---------------------------------------------------------
    DATABASE_URL: str = "sqlite:///./nmhirex_local.db"

    # ---------------------------------------------------------
    # AI / LLM
    # ---------------------------------------------------------
    GROQ_API_KEY: str = ""
    GROQ_BASE_URL: str = "https://api.groq.com/openai/v1"
    OPENAI_API_KEY: str = ""

    # ---------------------------------------------------------
    # AUTHENTICATION
    # ---------------------------------------------------------
    JWT_SECRET_KEY: str
    JWT_ALGORITHM: str = "HS256"
    JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int = 540
    ADMIN_ACTION_PASSWORD: str = "admin@123"
    # Needed to make users active or inactive on the admin Users page; empty turns the change off
    USER_STATUS_PASSWORD: str = ""
    # Admin login account, created or updated at startup when both email and password are set
    ADMIN_EMAIL: str = ""
    ADMIN_PASSWORD: str = ""
    ADMIN_NAME: str = "Admin"

    # ---------------------------------------------------------
    # AI MODELS
    # ---------------------------------------------------------
    EXTRACTION_MODEL: str = "openai/gpt-oss-120b"
    EVALUATION_MODEL: str = "openai/gpt-oss-120b"

    # ---------------------------------------------------------
    # RESUME / CANDIDATE MATCHING
    # ---------------------------------------------------------
    TOP_K_VECTOR: int = 150
    SEMANTIC_TOP_K: int = 100
    TOP_N: int = 50

    # ---------------------------------------------------------
    # DIRECTORIES
    # ---------------------------------------------------------
    RESUME_DIR: str = "data/resumes"
    JD_DIR: str = "data/job_descriptions"

    # ---------------------------------------------------------
    # RESUME MATCHING API
    # ---------------------------------------------------------
    RESUME_MATCHING_BASE_URL: str = (
        "https://d4u8k6edt3njs.cloudfront.net/api/public/resume-matching/v1"
    )

    RESUME_MATCHING_API_KEY: str = ""

    RESUME_MATCHING_TIMEOUT_SECONDS: int = 60

    RESUME_MATCHING_POLL_MAX_ATTEMPTS: int = 6

    RESUME_MATCHING_POLL_DEFAULT_WAIT_SECONDS: int = 5

    # ---------------------------------------------------------
    # OUTREACH
    # ---------------------------------------------------------
    OUTREACH_TOP_N: int = 50

    # ---------------------------------------------------------
    # WHATSAPP / NMVE (KEY 1: SEND WHATSAPP MESSAGES ONLY)
    # ---------------------------------------------------------
    WHATSAPP_MESSAGE_API_KEY: str = ""
    WHATSAPP_API_KEY: str = ""

    WHATSAPP_BASE_URL: str = (
        "https://nmve.io/whatsapp/api/integrations/whatsapp/messages"
    )

    WHATSAPP_STAGE_NUMBER: str = ""

    WHATSAPP_CALLBACK_URL: str = (
        "https://nmhirex.onrender.com/api/webhooks/whatsapp"
    )

    # Template used for the initial candidate shortlisting outreach
    WHATSAPP_TEMPLATE_NAME: str = "candidate_shortlisted_outreach"

    WHATSAPP_TEMPLATE_LANGUAGE: str = "en"

    # Company name injected into the outreach template body params
    WHATSAPP_COMPANY_NAME: str = "the company"

    # ---------------------------------------------------------
    # WHATSAPP TEST MODE
    # ---------------------------------------------------------
    # When True, all outgoing WhatsApp messages will be sent
    # to WHATSAPP_TEST_NUMBER instead of the candidate's number.
    WHATSAPP_TEST_MODE: bool = False
    WHATSAPP_TEST_NUMBER: str = ""

    # ---------------------------------------------------------
    # FRONTEND / SCHEDULING
    # ---------------------------------------------------------
    FRONTEND_URL: str = "http://localhost:5173"

    # ---------------------------------------------------------
    # WEBHOOK
    # ---------------------------------------------------------
    # Optional webhook verification secret.
    WEBHOOK_SECRET: str = ""

    # ---------------------------------------------------------
    # WHATSAPP INTEGRATION GATEWAY (KEY 2: GENERATE TEST URL FROM /addcandidates)
    # ---------------------------------------------------------
    # Gateway base URL without trailing slash (e.g. https://gateway.example.com)
    NMHIREX_GATEWAY_URL: str = ""
    # Bearer token in format wa_live_<keyId>_<secret> (Used strictly for Gateway & /addcandidates)
    NMHIREX_GATEWAY_API_KEY: str = ""
    NMHIREX_API_KEY: str = ""
    # Optional key with the interviews:read scope, for the Interview Results page
    NMHIREX_INTERVIEWS_API_KEY: str = ""
    NMHIREX_GATEWAY_TIMEOUT_SECONDS: int = 25
    # Default requisition ID if not provided by candidate or job (e.g. 506)
    NMHIREX_DEFAULT_REQUISITION_ID: int = 506

    # ---------------------------------------------------------
    # CANDIDATE CV FILES
    # ---------------------------------------------------------
    # Endpoint returning the CV server's current ngrok address, e.g. {"base_url": "https://xxxx.ngrok-free.app"}.
    # The outreach payload's cv_link holds only the path, which is joined to that address.
    CV_BASE_URL_ENDPOINT: str = ""
    # Optional key for that endpoint, sent as the X-API-Key header
    CV_BASE_URL_ENDPOINT_KEY: str = ""


settings = Settings()
