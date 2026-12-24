"""
Centralized configuration for CampPulse AI 2.0.
Loads environment variables non-destructively without hardcoding production secrets.
"""

import json
import os
import secrets
from pathlib import Path
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BACKEND_DIR.parent

load_dotenv(BACKEND_DIR / ".env")


def _load_or_create_dev_secrets() -> dict:
    """
    Generate unique random local-dev signing keys if env vars are omitted.
    Stored in backend/.dev_secrets.json (gitignored), never hardcoded in source.
    """
    secrets_file = BACKEND_DIR / ".dev_secrets.json"
    if secrets_file.is_file():
        try:
            with secrets_file.open("r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, dict) and data.get("JWT_SECRET_KEY"):
                    return data
        except Exception:
            pass

    generated = {
        "JWT_SECRET_KEY": secrets.token_urlsafe(48),
        "ROBOT_API_KEY": f"cp_robot_{secrets.token_urlsafe(32)}",
        "PASS_QR_SIGNING_KEY": secrets.token_urlsafe(32),
        "DOCUMENT_URL_SIGNING_KEY": secrets.token_urlsafe(32),
    }
    try:
        with secrets_file.open("w", encoding="utf-8") as f:
            json.dump(generated, f, indent=2)
    except Exception:
        pass
    return generated


_DEV_SECRETS = _load_or_create_dev_secrets()

APP_NAME = "CampPulse AI 2.0"
APP_VERSION = "2.0.0"

DATA_ENV = os.getenv("DATA_PATH")
DATA_PATH = Path(DATA_ENV) if DATA_ENV else (PROJECT_ROOT / "data")
if not DATA_PATH.is_absolute():
    DATA_PATH = (BACKEND_DIR / DATA_PATH).resolve()

VAULT_ENV = os.getenv("PRIVATE_STORAGE_PATH")
VAULT_PATH = Path(VAULT_ENV) if VAULT_ENV else (DATA_PATH / "vault")
if not VAULT_PATH.is_absolute():
    VAULT_PATH = (BACKEND_DIR / VAULT_PATH).resolve()

REPORTS_PATH = DATA_PATH / "reports"
PENDING_PATH = DATA_PATH / "pending"
RESULTS_PATH = DATA_PATH / "results"
CONFIRMATIONS_PATH = DATA_PATH / "confirmations"
REGISTRATIONS_XLSX_PATH = DATA_PATH / "registrations.xlsx"

# Database (PostgreSQL Required — SQLite Removed)
_RAW_DATABASE_URL = os.getenv("DATABASE_URL", "").strip()
if not _RAW_DATABASE_URL:
    raise RuntimeError(
        "DATABASE_URL must be configured in backend/.env for PostgreSQL (e.g. postgresql+psycopg://postgres:<pw>@localhost:5432/camppulse)."
    )
if _RAW_DATABASE_URL.startswith("sqlite"):
    raise RuntimeError("SQLite is disabled in CampPulse AI 2.0. Configure a PostgreSQL DATABASE_URL.")
if _RAW_DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = "postgresql+psycopg://" + _RAW_DATABASE_URL[len("postgres://") :]
elif _RAW_DATABASE_URL.startswith("postgresql://"):
    DATABASE_URL = "postgresql+psycopg://" + _RAW_DATABASE_URL[len("postgresql://") :]
else:
    DATABASE_URL = _RAW_DATABASE_URL

# Security & Auth
JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY") or _DEV_SECRETS["JWT_SECRET_KEY"]
JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "720"))
ROBOT_API_KEY = os.getenv("ROBOT_API_KEY") or _DEV_SECRETS["ROBOT_API_KEY"]
PASS_QR_SIGNING_KEY = os.getenv("PASS_QR_SIGNING_KEY") or _DEV_SECRETS["PASS_QR_SIGNING_KEY"]
DOCUMENT_URL_SIGNING_KEY = os.getenv("DOCUMENT_URL_SIGNING_KEY") or _DEV_SECRETS.get(
    "DOCUMENT_URL_SIGNING_KEY", _DEV_SECRETS["PASS_QR_SIGNING_KEY"]
)

# AI Providers
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")
GROQ_MODEL = os.getenv("GROQ_MODEL", "qwen/qwen3.8-27b")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
GEMINI_VISION_MODEL = os.getenv("GEMINI_VISION_MODEL", "gemini-3.5-flash-lite")

# UiPath RPA
UIPATH_EXE_PATH = os.getenv("UIPATH_EXE_PATH", "")
UIPATH_PACKAGE_PATH = os.getenv(
    "UIPATH_PACKAGE_PATH",
    r"C:\ProgramData\UiPath\Packages\HealthCampRegistration.1.0.0.nupkg",
)
UIPATH_V2_PACKAGE_PATH = PROJECT_ROOT / "uipath" / "packages" / "AI.HealthCamp.Registration.2.0.0.nupkg"
UIPATH_PROJECT_DIR = PROJECT_ROOT / "uipath" / "AI HealthCamp Registration"
UIPATH_POLL_INTERVAL_SECONDS = int(os.getenv("UIPATH_POLL_INTERVAL_SECONDS", "10"))
UIPATH_ORCHESTRATOR_URL = os.getenv("UIPATH_ORCHESTRATOR_URL", "")

# Notifications & Timezone
DEFAULT_TIMEZONE = os.getenv("CAMPPULSE_TIMEZONE", "Asia/Kolkata")
SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
SMTP_FROM = os.getenv("SMTP_FROM", "")
SMTP_FROM_NAME = os.getenv("SMTP_FROM_NAME", "CampPulse AI")
SMTP_USE_TLS = os.getenv("SMTP_USE_TLS", "true").strip().lower() in ("1", "true", "yes", "on")
SMTP_USE_SSL = os.getenv("SMTP_USE_SSL", "false").strip().lower() in ("1", "true", "yes", "on")
FCM_SERVER_KEY = os.getenv("FCM_SERVER_KEY", "")
WHATSAPP_API_URL = os.getenv("WHATSAPP_API_URL", "")
WHATSAPP_ACCESS_TOKEN = os.getenv("WHATSAPP_ACCESS_TOKEN", "")

# Upload rules
UPLOAD_MAX_SIZE_MB = int(os.getenv("UPLOAD_MAX_SIZE_MB", "10"))
UPLOAD_MAX_BYTES = UPLOAD_MAX_SIZE_MB * 1024 * 1024

_EXTRA_CORS = [o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()]

ALLOWED_CORS_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
    *_EXTRA_CORS,
]

ALLOWED_CORS_ORIGIN_REGEX = os.getenv(
    "CORS_ORIGIN_REGEX",
    r"^https://([a-z0-9-]+\.)?(trycloudflare\.com|ngrok-free\.app|ngrok-free\.dev|ngrok\.io|loca\.lt)$",
)


def ensure_runtime_directories() -> None:
    """Create non-destructive runtime storage directories."""
    for d in (
        DATA_PATH,
        VAULT_PATH,
        REPORTS_PATH,
        PENDING_PATH,
        RESULTS_PATH,
        CONFIRMATIONS_PATH,
        UIPATH_V2_PACKAGE_PATH.parent,
    ):
        d.mkdir(parents=True, exist_ok=True)
