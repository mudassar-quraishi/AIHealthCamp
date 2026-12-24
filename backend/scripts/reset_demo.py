"""
Reproducible Demo Reset Utility for CampPulse AI 2.0 (PostgreSQL 18 + ESE Environment).
Preserves the 5 baseline Excel registrations (HC20260001-HC20260005), removes temporary demo/test rows
above HC20260005 cleanly if requested, clears transient pending JSON artifacts, and re-runs
Alembic migrations + idempotent seeding into PostgreSQL cleanly.
"""

import subprocess
import sys
from pathlib import Path

import openpyxl
import sqlalchemy as sa

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent
sys.path.insert(0, str(BACKEND_DIR))

from config import PENDING_PATH, REGISTRATIONS_XLSX_PATH
import db
import db_models  # noqa: F401
from seed import seed_platform_data

BASELINE_REG_IDS = {"HC20260001", "HC20260002", "HC20260003", "HC20260004", "HC20260005"}


def reset_demo_workspace(wipe_non_seed_db: bool = False) -> dict:
    summary = {"excel_trimmed_rows": 0, "cleared_pending": 0, "pg_schema_reset": False}

    # 1. Preserve only baseline Excel rows HC20260001..0005
    if REGISTRATIONS_XLSX_PATH.is_file():
        wb = openpyxl.load_workbook(REGISTRATIONS_XLSX_PATH)
        ws = wb["registrations"] if "registrations" in wb.sheetnames else wb.active
        for r_idx in range(ws.max_row, 1, -1):
            val = ws.cell(row=r_idx, column=1).value
            if val and str(val).strip() not in BASELINE_REG_IDS:
                for c_idx in range(1, ws.max_column + 1):
                    ws.cell(row=r_idx, column=c_idx).value = None
                summary["excel_trimmed_rows"] += 1
        wb.save(REGISTRATIONS_XLSX_PATH)
        wb.close()

    # 2. Clear transient pending files
    for f in PENDING_PATH.glob("*.json"):
        f.unlink(missing_ok=True)
        summary["cleared_pending"] += 1

    # 3. Reset PostgreSQL schema cleanly if --fresh-db passed, applying Alembic head
    if wipe_non_seed_db:
        with db.engine.connect() as conn:
            conn.execute(sa.text("DROP SCHEMA IF EXISTS public CASCADE"))
            conn.execute(sa.text("CREATE SCHEMA public"))
            conn.commit()
        subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], cwd=str(BACKEND_DIR), check=True)
        summary["pg_schema_reset"] = True
    else:
        db.init_db()

    s = db.SessionLocal()
    try:
        summary["seed_counts"] = seed_platform_data(s)
    finally:
        s.close()

    return summary


if __name__ == "__main__":
    wipe = "--fresh-db" in sys.argv
    print("RESET_SUMMARY:", reset_demo_workspace(wipe_non_seed_db=wipe))
