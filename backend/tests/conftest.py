"""
Isolated Pytest Configuration for CampPulse AI 2.0 Backend Tests (PostgreSQL).
Uses the dedicated `camppulse_test` PostgreSQL database (resetting public schema cleanly
per test session) and a temporary data/vault directory so `camppulse` DB and `data/registrations.xlsx`
are never modified.
"""

import os
import shutil
import sys
import tempfile
from pathlib import Path

from dotenv import load_dotenv
import pytest
import sqlalchemy as sa

_BACKEND_DIR = Path(__file__).resolve().parent.parent
_PROJECT_ROOT = _BACKEND_DIR.parent
load_dotenv(_BACKEND_DIR / ".env")

_TEST_TMP_DIR = Path(tempfile.mkdtemp(prefix="camppulse_pytest_"))
_TEST_DATA_DIR = _TEST_TMP_DIR / "data"
_TEST_VAULT_DIR = _TEST_TMP_DIR / "vault"

for sub in ("pending", "results", "confirmations", "reports"):
    (_TEST_DATA_DIR / sub).mkdir(parents=True, exist_ok=True)
_TEST_VAULT_DIR.mkdir(parents=True, exist_ok=True)

_SRC_XLSX = _PROJECT_ROOT / "data" / "registrations.xlsx"
if _SRC_XLSX.is_file():
    shutil.copy2(_SRC_XLSX, _TEST_DATA_DIR / "registrations.xlsx")

_RAW_URL = os.getenv("DATABASE_URL", "").strip()
if not _RAW_URL or _RAW_URL.startswith("sqlite"):
    raise RuntimeError("PostgreSQL DATABASE_URL must be configured in backend/.env to run backend tests.")

_TEST_PG_URL = (
    sa.engine.make_url(_RAW_URL)
    .set(drivername="postgresql+psycopg", database="camppulse_test")
    .render_as_string(hide_password=False)
)

os.environ["DATA_PATH"] = str(_TEST_DATA_DIR)
os.environ["PRIVATE_STORAGE_PATH"] = str(_TEST_VAULT_DIR)
os.environ["DATABASE_URL"] = _TEST_PG_URL

if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from fastapi.testclient import TestClient  # noqa: E402
import db  # noqa: E402
import db_models  # noqa: E402
from config import ROBOT_API_KEY  # noqa: E402
from main import app  # noqa: E402
from security import ai_rate_limiter, auth_rate_limiter, upload_rate_limiter  # noqa: E402
from seed import seed_platform_data  # noqa: E402


@pytest.fixture(autouse=True)
def _reset_test_rate_limits():
    auth_rate_limiter._hits.clear()
    upload_rate_limiter._hits.clear()
    ai_rate_limiter._hits.clear()
    yield


@pytest.fixture(scope="session", autouse=True)
def init_test_database():
    with db.engine.connect() as conn:
        conn.execute(sa.text("DROP SCHEMA IF EXISTS public CASCADE"))
        conn.execute(sa.text("CREATE SCHEMA public"))
        conn.commit()

    db.Base.metadata.create_all(bind=db.engine)
    session = db.SessionLocal()
    try:
        seed_platform_data(session)
    finally:
        session.close()
    yield
    db.engine.dispose()
    shutil.rmtree(_TEST_TMP_DIR, ignore_errors=True)


@pytest.fixture()
def client():
    with TestClient(app) as tc:
        yield tc


@pytest.fixture()
def db_session():
    session = db.SessionLocal()
    try:
        yield session
    finally:
        session.close()


def login_token(client: TestClient, email: str, password: str = None) -> str:
    pw = password or os.environ.get("DEMO_DEV_PASSWORD", "CampPulse@Demo2026")
    resp = client.post("/api/v1/auth/login", json={"email": email, "password": pw})
    assert resp.status_code == 200, f"Login failed for {email}: {resp.text}"
    return resp.json()["access_token"]


def auth_headers(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def robot_headers() -> dict:
    return {"X-Robot-Key": ROBOT_API_KEY}


def get_test_data_dir() -> Path:
    return _TEST_DATA_DIR
