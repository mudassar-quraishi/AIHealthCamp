"""
Live End-to-End UiPath Robot Verification Script (Non-Destructive PostgreSQL Isolated Environment).
Runs a live Uvicorn backend on 127.0.0.1:8011 connected to dedicated PostgreSQL DB `camppulse_verify`
+ isolated scratch Excel data dir, then invokes AI.HealthCamp.Registration.2.0.0.nupkg via UiRobot.exe.
"""

import io
import json
import os
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

from dotenv import load_dotenv
import httpx
import openpyxl
from PIL import Image, ImageDraw
import sqlalchemy as sa

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from config import ROBOT_API_KEY, UIPATH_V2_PACKAGE_PATH
from uipath_service import get_uipath_exe

SCRATCH_ROOT = PROJECT_ROOT / "data" / "_uipath_verify_tmp"
PORT = 8011
BASE_URL = f"http://127.0.0.1:{PORT}"


def wait_for_port(host: str, port: int, timeout: float = 20.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection((host, port), timeout=1.0):
                return
        except OSError:
            time.sleep(0.25)
    raise RuntimeError(f"Server did not listen on {host}:{port} within {timeout}s")


def make_fictional_rx_png() -> bytes:
    """Create a synthetic high-resolution printed fictional prescription image."""
    img = Image.new("RGB", (900, 620), "white")
    draw = ImageDraw.Draw(img)
    lines = [
        "CampPulse Community Outreach Clinic (Fictional Demo)",
        "Dr. Meera Nair | Reg No: MC-DEMO-2026",
        "Patient: Ananya Sharma | Date: 2026-12-22",
        "Rx:",
        "1. Tab Paracetamol 500mg - 1 tab TDS after food x 5 days",
        "2. Tab Amoxicillin 500mg - 1 tab BD x 5 days",
        "Follow-up after 5 days.",
    ]
    y = 40
    for line in lines:
        draw.text((40, y), line, fill="black")
        y += 55
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def main() -> int:
    if SCRATCH_ROOT.exists():
        shutil.rmtree(SCRATCH_ROOT, ignore_errors=True)
    data_dir = SCRATCH_ROOT / "data"
    for sub in ("pending", "results", "confirmations", "reports", "vault"):
        (data_dir / sub).mkdir(parents=True, exist_ok=True)
    shutil.copy2(PROJECT_ROOT / "data" / "registrations.xlsx", data_dir / "registrations.xlsx")

    raw_db_url = os.getenv("DATABASE_URL", "").strip()
    verify_pg_url = (
        sa.engine.make_url(raw_db_url)
        .set(drivername="postgresql+psycopg", database="camppulse_verify")
        .render_as_string(hide_password=False)
    )
    env = os.environ.copy()
    env["DATA_PATH"] = str(data_dir)
    env["PRIVATE_STORAGE_PATH"] = str(data_dir / "vault")
    env["DATABASE_URL"] = verify_pg_url

    # Reset camppulse_verify PostgreSQL schema and seed cleanly
    python_exe = sys.executable
    init_code = (
        "import sqlalchemy as sa, db, db_models, seed; "
        "c = db.engine.connect(); "
        "c.execute(sa.text('DROP SCHEMA IF EXISTS public CASCADE')); "
        "c.execute(sa.text('CREATE SCHEMA public')); "
        "c.commit(); c.close(); "
        "db.Base.metadata.create_all(bind=db.engine); "
        "s = db.SessionLocal(); "
        "print('SEED:', seed.seed_platform_data(s)); "
        "s.close()"
    )
    subprocess.run([python_exe, "-c", init_code], cwd=str(BACKEND_DIR), env=env, check=True)

    server_proc = subprocess.Popen(
        [python_exe, "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", str(PORT), "--log-level", "warning"],
        cwd=str(BACKEND_DIR),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )

    try:
        wait_for_port("127.0.0.1", PORT, timeout=25.0)
        uirobot = get_uipath_exe()
        pkg = UIPATH_V2_PACKAGE_PATH
        assert pkg.is_file(), f"UiPath v2 package missing: {pkg}"

        headers_robot = {"X-Robot-Key": ROBOT_API_KEY}

        with httpx.Client(base_url=BASE_URL, timeout=30.0) as client:
            health = client.get("/api/v1/health")
            assert health.status_code == 200, health.text

            # Log in as Super Admin and Patient for setup calls
            admin_login = client.post(
                "/api/v1/auth/login",
                json={"email": "admin@camppulse.demo", "password": os.environ.get("DEMO_DEV_PASSWORD", "CampPulse@Demo2026")},
            )
            assert admin_login.status_code == 200, admin_login.text
            admin_token = admin_login.json()["access_token"]
            admin_headers = {"Authorization": f"Bearer {admin_token}"}

            patient_login = client.post(
                "/api/v1/auth/login",
                json={"email": "patient@camppulse.demo", "password": os.environ.get("DEMO_DEV_PASSWORD", "CampPulse@Demo2026")},
            )
            assert patient_login.status_code == 200, patient_login.text
            patient_token = patient_login.json()["access_token"]
            patient_headers = {"Authorization": f"Bearer {patient_token}"}

            # ------------------------------------------------------------------
            # RUN A: File-based Registration + Duplicate Prevention + Heartbeat
            # ------------------------------------------------------------------
            pending_file_1 = data_dir / "pending" / "req_rpa_live_01.json"
            pending_file_1.write_text(
                json.dumps(
                    {
                        "request_id": "req_rpa_live_01",
                        "full_name": "Aarav Verma",
                        "age": 34,
                        "gender": "Male",
                        "mobile_number": "9876543210",
                        "address": "Civil Lines Demo",
                        "health_service": "General Checkup",
                    }
                ),
                encoding="utf-8",
            )

            input_payload = {
                "in_BackendBaseUrl": BASE_URL,
                "in_RobotApiKey": ROBOT_API_KEY,
                "in_DataPath": str(data_dir),
                "in_JobUid": "",
                "in_RequestId": "req_rpa_live_01",
            }
            t0 = time.time()
            res_a = subprocess.run(
                [str(uirobot), "execute", "--file", str(pkg), "--input", json.dumps(input_payload)],
                capture_output=True,
                text=True,
                timeout=120,
            )
            run_a_ms = int((time.time() - t0) * 1000)
            print(f"[RUN A RegisterPatient] exit={res_a.returncode} duration_ms={run_a_ms}")
            if res_a.stdout.strip():
                print("STDOUT A:", res_a.stdout.strip()[:1000])
            if res_a.stderr.strip():
                print("STDERR A:", res_a.stderr.strip()[:1000])
            assert res_a.returncode == 0, f"UiRobot Run A failed: {res_a.stderr}"

            res_file_1 = data_dir / "results" / "req_rpa_live_01.json"
            assert res_file_1.is_file(), "Missing results/req_rpa_live_01.json"
            res_data_1 = json.loads(res_file_1.read_text(encoding="utf-8"))
            print("Result JSON A1:", res_data_1)
            assert res_data_1["status"] == "success" and res_data_1["verified"] is True
            reg_id_1 = res_data_1["registration_id"]
            assert (data_dir / "confirmations" / f"{reg_id_1}.txt").is_file()
            assert not pending_file_1.exists(), "Pending file should be deleted after verified write"

            # Verify row directly in Excel with openpyxl
            wb = openpyxl.load_workbook(data_dir / "registrations.xlsx")
            ws = wb["registrations"]
            matched_rows = [
                [c.value for c in row]
                for row in ws.iter_rows(min_row=2, max_row=ws.max_row)
                if row[0].value == reg_id_1
            ]
            assert len(matched_rows) == 1 and matched_rows[0][1] == "Aarav Verma", f"Unexpected Excel rows: {matched_rows}"
            wb.close()

            # Duplicate prevention check (Run A2)
            pending_file_dup = data_dir / "pending" / "req_rpa_live_dup.json"
            pending_file_dup.write_text(
                json.dumps(
                    {
                        "request_id": "req_rpa_live_dup",
                        "full_name": "Aarav Verma",
                        "age": 34,
                        "gender": "Male",
                        "mobile_number": "9876543210",
                        "address": "Civil Lines Demo",
                        "health_service": "General Checkup",
                    }
                ),
                encoding="utf-8",
            )
            res_dup = subprocess.run(
                [str(uirobot), "execute", "--file", str(pkg), "--input", json.dumps(input_payload)],
                capture_output=True,
                text=True,
                timeout=120,
            )
            assert res_dup.returncode == 0
            res_data_dup = json.loads((data_dir / "results" / "req_rpa_live_dup.json").read_text(encoding="utf-8"))
            print("Result JSON A2 (Duplicate Guard):", res_data_dup)
            assert res_data_dup["duplicate_skipped"] is True and res_data_dup["registration_id"] == reg_id_1

            # ------------------------------------------------------------------
            # RUN B: HTTP Queue Dispatch Across 5 Workflows in One Robot Run
            # ------------------------------------------------------------------
            # 1) Upload prescription with auto_extract_now=false so Main.xaml PROCESS_PRESCRIPTION claims & runs it
            rx_png = make_fictional_rx_png()
            up_resp = client.post(
                "/api/v1/prescriptions/upload",
                headers=patient_headers,
                data={"patient_profile_id": "1", "auto_extract_now": "false"},
                files={"file": ("demo_rx.png", rx_png, "image/png")},
            )
            assert up_resp.status_code == 200, up_resp.text
            rx_id = up_resp.json()["prescription"]["id"]

            # 2-5) Enqueue LOOKUP_MEDICINE, SEND_REMINDER, GENERATE_REPORT, RECONCILE_RECORDS
            queued_specs = [
                ("LOOKUP_MEDICINE", {"query": "Paracetamol"}, "Medicine", "Paracetamol"),
                ("SEND_REMINDER", {"idempotency_key": "rem_smoke_2026_01"}, "MedicationReminder", "rem_smoke_2026_01"),
                ("GENERATE_REPORT", {}, "CampReport", "camp_all"),
                ("RECONCILE_RECORDS", {}, "Reconciliation", "db_vs_excel"),
            ]
            created_uids = [up_resp.json()["job_uid"]]
            for jtype, jpayload, etype, eid in queued_specs:
                jr = client.post(
                    "/api/v1/rpa/jobs",
                    headers=headers_robot,
                    json={
                        "job_type": jtype,
                        "payload": jpayload,
                        "related_entity_type": etype,
                        "related_entity_id": eid,
                    },
                )
                assert jr.status_code == 200, jr.text
                created_uids.append(jr.json()["job"]["job_uid"])

            t1 = time.time()
            res_b = subprocess.run(
                [str(uirobot), "execute", "--file", str(pkg), "--input", json.dumps(input_payload)],
                capture_output=True,
                text=True,
                timeout=150,
            )
            run_b_ms = int((time.time() - t1) * 1000)
            print(f"[RUN B Multi-Workflow Queue] exit={res_b.returncode} duration_ms={run_b_ms}")
            if res_b.stdout.strip():
                print("STDOUT B:", res_b.stdout.strip()[:1000])
            if res_b.stderr.strip():
                print("STDERR B:", res_b.stderr.strip()[:1000])
            assert res_b.returncode == 0, f"UiRobot Run B failed: {res_b.stderr}"

            # Verify dashboard metrics, heartbeat & every queued job status == COMPLETED
            dash = client.get("/api/v1/rpa/dashboard", headers=admin_headers)
            assert dash.status_code == 200, dash.text
            dash_data = dash.json()
            jobs_by_uid = {j["job_uid"]: j for j in dash_data["jobs"]}
            for uid in created_uids:
                j = jobs_by_uid.get(uid)
                print(f"Queued Job {uid}: type={j['job_type']} status={j['status']} error={j['error_code']}")
                assert j is not None and j["status"] == "COMPLETED", f"Job {uid} did not complete: {j}"

            # Verify prescription was parsed via UiPath without blocking behind manual clinician review
            rx_detail = client.get(f"/api/v1/prescriptions/{rx_id}", headers=patient_headers)
            assert rx_detail.status_code == 200, rx_detail.text
            rx_obj = rx_detail.json()
            print(f"Rx {rx_id} post-UiPath status={rx_obj['status']} automation_status={rx_obj['automation_status']}")
            assert rx_obj["status"] in ("SCHEDULE_PENDING", "EXTRACTION_COMPLETED")

            report_xlsx = list((data_dir / "reports").glob("UiPath_CampReport_*.xlsx"))
            reconcile_json = list((data_dir / "reports").glob("reconciliation_*.json"))
            assert len(report_xlsx) >= 1, "Missing UiPath_CampReport_*.xlsx generated by GenerateCampReport.xaml"
            assert len(reconcile_json) >= 1, "Missing reconciliation_*.json generated by ReconcileRecords.xaml"

            evidence = {
                "status": "PASSED",
                "uipath_package": str(pkg),
                "uipath_robot_exe": str(uirobot),
                "run_a_ms": run_a_ms,
                "run_b_ms": run_b_ms,
                "registered_excel_id": reg_id_1,
                "duplicate_guard_verified": True,
                "completed_http_jobs": [
                    {"job_uid": uid, "job_type": jobs_by_uid[uid]["job_type"], "status": jobs_by_uid[uid]["status"]}
                    for uid in created_uids
                ],
                "robots_seen": dash_data["robots"],
                "generated_report_xlsx": report_xlsx[0].name,
                "generated_reconcile_json": reconcile_json[0].name,
            }
            print("UIPATH_VERIFICATION_EVIDENCE:", json.dumps(evidence, indent=2))
            return 0
    finally:
        server_proc.terminate()
        try:
            server_proc.wait(timeout=5)
        except Exception:
            server_proc.kill()
        shutil.rmtree(SCRATCH_ROOT, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
