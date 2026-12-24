"""
PostgreSQL Initialization Utility for CampPulse AI 2.0.
Verifies DATABASE_URL connectivity (without logging credentials) and creates
target application, pytest, and verification databases cleanly if absent.
"""

import os
import sys
from pathlib import Path
from dotenv import load_dotenv
import sqlalchemy as sa

BACKEND_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BACKEND_DIR / ".env")


def ensure_postgres_databases() -> dict:
    raw = os.getenv("DATABASE_URL", "").strip()
    if not raw:
        raise RuntimeError("DATABASE_URL is not configured in backend/.env")

    url = sa.engine.make_url(raw)
    if not url.drivername.startswith("postgresql"):
        raise RuntimeError(f"Expected PostgreSQL DATABASE_URL, got driver '{url.drivername}'")

    url_pg = url.set(drivername="postgresql+psycopg")
    target_db = url_pg.database or "camppulse"
    maint_url = url_pg.set(database="postgres")

    eng = sa.create_engine(maint_url, isolation_level="AUTOCOMMIT", pool_pre_ping=True)
    created = []
    with eng.connect() as conn:
        pg_ver = conn.execute(sa.text("SELECT version()")).scalar()
        existing = {r[0] for r in conn.execute(sa.text("SELECT datname FROM pg_database")).fetchall()}
        for dbn in (target_db, "camppulse_test", "camppulse_verify"):
            if dbn not in existing:
                conn.execute(sa.text(f'CREATE DATABASE "{dbn}"'))
                created.append(dbn)
    eng.dispose()
    return {"postgresql_version": pg_ver, "target_db": target_db, "created_dbs": created}


if __name__ == "__main__":
    print("PG_INIT_OK:", ensure_postgres_databases())
