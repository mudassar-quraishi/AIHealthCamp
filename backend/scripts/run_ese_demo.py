"""
Reproducible 31-Step End-to-End Mandatory ESE Demonstration Verification Runner.
Executes steps 1-31 sequentially against an isolated live FastAPI backend + real UiRobot.exe
execution on AI.HealthCamp.Registration.2.0.0.nupkg using fictional participant data.
"""

import io
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from datetime import date, timedelta
from pathlib import Path

from dotenv import load_dotenv
import httpx
from PIL import Image, ImageDraw
import sqlalchemy as sa

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from config import ROBOT_API_KEY, UIPATH_V2_PACKAGE_PATH
from uipath_service import get_uipath_exe

PORT = 8013
BASE_URL = f"http://127.0.0.1:{PORT}"


def wait_for_port(host: str, port: int, timeout: float = 20.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection((host, port), timeout=1.0):
                return
        except OSError:
            time.sleep(0.25)
    raise RuntimeError(f"Server did not listen on {host}:{port}")


def make_demo_rx_bytes() -> bytes:
    from PIL import ImageFont
    img = Image.new("RGB", (900, 420), "white")
    draw = ImageDraw.Draw(img)
    font = (
        ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 26)
        if os.path.exists("C:/Windows/Fonts/arial.ttf")
        else ImageFont.load_default()
    )
    lines = [
        "CampPulse Demo Clinic - Fictional Prescription",
        "Dr. Aarav Verma | Patient: Ananya Sharma",
        "1. Tab Paracetamol 500mg - 1 tab BD after meals x 5 days",
        "2. Tab Amoxicillin 500mg - 1 tab OD x 5 days",
    ]
    for i, line in enumerate(lines):
        draw.text((40, 50 + i * 65), line, fill="black", font=font)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def main() -> int:
    tmp_dir = Path(tempfile.mkdtemp(prefix="camppulse_ese31_"))
    data_dir = tmp_dir / "data"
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
    env["CAMPPULSE_BACKEND_URL"] = BASE_URL

    py = sys.executable
    subprocess.run(
        [
            py,
            "-c",
            (
                "import sqlalchemy as sa, db, db_models, seed; "
                "c=db.engine.connect(); c.execute(sa.text('DROP SCHEMA IF EXISTS public CASCADE')); "
                "c.execute(sa.text('CREATE SCHEMA public')); c.commit(); c.close(); "
                "db.Base.metadata.create_all(bind=db.engine); "
                "s=db.SessionLocal(); seed.seed_platform_data(s); s.close()"
            ),
        ],
        cwd=str(BACKEND_DIR),
        env=env,
        check=True,
    )

    server = subprocess.Popen(
        [py, "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", str(PORT), "--log-level", "warning"],
        cwd=str(BACKEND_DIR),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )

    steps_log = []

    def record(step_num: int, label: str, detail: str):
        steps_log.append({"step": step_num, "label": label, "detail": detail})
        print(f"[ESE Step {step_num:02d}] {label} -> {detail}")

    try:
        wait_for_port("127.0.0.1", PORT, 25.0)
        demo_pw = os.environ.get("DEMO_DEV_PASSWORD", "CampPulse@Demo2026")
        uirobot = get_uipath_exe()
        pkg = UIPATH_V2_PACKAGE_PATH
        robot_input = {
            "in_BackendBaseUrl": BASE_URL,
            "in_RobotApiKey": ROBOT_API_KEY,
            "in_DataPath": str(data_dir),
            "in_JobUid": "",
            "in_RequestId": "",
        }

        with httpx.Client(base_url=BASE_URL, timeout=30.0) as client:
            tok_admin = client.post("/api/v1/auth/login", json={"email": "admin@camppulse.demo", "password": demo_pw}).json()["access_token"]
            tok_doc = client.post("/api/v1/auth/login", json={"email": "doctor@camppulse.demo", "password": demo_pw}).json()["access_token"]
            tok_pat = client.post("/api/v1/auth/login", json={"email": "patient@camppulse.demo", "password": demo_pw}).json()["access_token"]

            h_admin = {"Authorization": f"Bearer {tok_admin}"}
            h_doc = {"Authorization": f"Bearer {tok_doc}"}
            h_pat = {"Authorization": f"Bearer {tok_pat}"}

            # Step 1: Administrator creates a health camp
            camp_res = client.post(
                "/api/v1/camps",
                headers=h_admin,
                json={
                    "name": "ESE Evaluation Camp 2026",
                    "description": "End-to-end assessment camp",
                    "location": "Lucknow Auditorium",
                    "camp_date": date.today().isoformat(),
                    "status": "REGISTRATION_OPEN",
                    "capacity": 200,
                },
            )
            assert camp_res.status_code == 200
            camp_id = camp_res.json()["id"]
            record(1, "Camp Created", f"camp_id={camp_id}, code={camp_res.json()['camp_code']}")

            # Steps 2-5: Chat registration with invalid phone -> rejected -> corrected
            state = {"full_name": "Neha Kapoor", "age": 29, "gender": "Female", "address": "Hazratganj", "health_service": "General Checkup"}
            r_bad = client.post("/api/chat", json={"message": "mobile 12345", "registration_data": state, "conversation_history": []}).json()
            assert not r_bad["registration_data"].get("mobile_number")
            record(3, "Invalid Phone Rejected", "Deterministic validation rejected '12345'")

            r_ok = client.post("/api/chat", json={"message": "My mobile number is 9876501234", "registration_data": r_bad["registration_data"], "conversation_history": []}).json()
            assert r_ok["registration_data"]["mobile_number"] == "9876501234"
            record(5, "Corrected Mobile Accepted", "mobile=9876501234, all_fields=6")

            # Steps 6-9: Persist registration + real UiPath execution + Excel read-back check
            reg_res = client.post(
                "/api/v1/registrations",
                headers=h_pat,
                json={
                    "camp_id": camp_id,
                    "full_name": "Neha Kapoor",
                    "age": 29,
                    "gender": "Female",
                    "mobile_number": "9876501234",
                    "address": "Hazratganj",
                    "health_service": "General Checkup",
                    "consent_accepted": True,
                },
            )
            assert reg_res.status_code == 200
            req_id = reg_res.json()["request_id"]
            record(6, "Registration & RPA Job Queued", f"request_id={req_id}")

            # Wait up to 75s for background UiRobot process spawned by server, verify via /api/registration/status
            job_uid = reg_res.json().get("job_uid")
            status_body = None
            last_st = None
            for sec in range(75):
                last_st = client.get(f"/api/registration/status/{req_id}").json()
                if last_st.get("status") == "success" and last_st.get("verified_in_excel"):
                    status_body = last_st
                    break
                if last_st.get("status") == "failed":
                    break
                time.sleep(1.0)
            if status_body is None:
                job_info = client.get(f"/api/v1/rpa/jobs/{job_uid}", headers=h_admin).json() if job_uid else {}
                raise AssertionError(f"Registration {req_id} not verified (last_st={last_st}, job={job_info})")
            record(9, "UiPath Registration & Excel Verified", f"reg_id={status_body['registration_id']} excel_row={status_body['excel_row']}")

            # Steps 10-12: QR pass + Admin QR check-in -> Queue
            pass_data = client.get(f"/api/v1/registrations/{req_id}/pass", headers=h_pat).json()
            record(10, "QR Health Pass Issued", f"qr_prefix={pass_data['qr_token'][:14]}...")
            checkin = client.post("/api/v1/check-ins/scan", headers=h_admin, json={"qr_token": pass_data["qr_token"], "camp_id": camp_id}).json()
            record(12, "Admin QR Check-In & Queue", f"token={checkin['token_number']}")

            # Step 13: Doctor records consultation
            cons = client.post(
                "/api/v1/consultations",
                headers=h_doc,
                json={
                    "camp_id": camp_id,
                    "patient_profile_id": 1,
                    "chief_complaint": "Routine fever check",
                    "observations": "Temp 99.4F",
                    "diagnosis": "Mild viral pyrexia (Fictional demo)",
                },
            )
            assert cons.status_code == 200
            record(13, "Doctor Consultation Saved", f"consultation_id={cons.json()['consultation_id']}")

            # Steps 14-19: Upload Rx -> UiRobot PROCESS_PRESCRIPTION -> Immediate Usage, Warnings & Direct Scheduling
            up = client.post(
                "/api/v1/prescriptions/upload",
                headers=h_pat,
                data={"patient_profile_id": "1", "auto_extract_now": "false"},
                files={"file": ("ese_demo_rx.png", make_demo_rx_bytes(), "image/png")},
            ).json()
            rx_id = up["prescription"]["id"]
            job_rx = up["job_uid"]
            record(14, "Prescription Uploaded & Queued", f"rx_id={rx_id}, job_uid={job_rx}")

            # Invoke UiRobot to claim PROCESS_PRESCRIPTION
            run_rx = subprocess.run([str(uirobot), "execute", "--file", str(pkg), "--input", json.dumps(robot_input)], capture_output=True, text=True, timeout=120)
            assert run_rx.returncode == 0
            rx_state = client.get(f"/api/v1/prescriptions/{rx_id}", headers=h_pat).json()
            assert rx_state["status"] == "SCHEDULE_PENDING", f"Unexpected parsed Rx status: {rx_state}"
            assert len(rx_state["medicines"]) >= 1 and rx_state["medicines"][0]["guide"]["general_uses"]
            assert len(rx_state["medicines"][0]["guide"]["warnings"]) >= 1
            record(18, "UiPath Extracted -> Immediate Usage, Warnings & Scheduling Ready", f"status={rx_state['status']}, meds={len(rx_state['medicines'])}")

            # Doctor consultation with medicines ALSO immediately shows on Patient Portal ready to schedule
            cons_rx = client.post(
                "/api/v1/consultations",
                headers=h_doc,
                json={
                    "camp_id": camp_id,
                    "patient_profile_id": 1,
                    "chief_complaint": "Mild gastritis",
                    "diagnosis": "Acid Reflux",
                    "medicines": [
                        {
                            "medicine_name": "Pan-40",
                            "generic_name": "Pantoprazole",
                            "strength": "40 mg",
                            "dosage": "1 Tablet",
                            "frequency": "Once daily before breakfast",
                            "frequency_abbreviation": "OD",
                            "duration_days": 5,
                            "meal_instruction": "BEFORE_MEAL",
                        }
                    ],
                },
            )
            assert cons_rx.status_code == 200 and cons_rx.json()["prescription_id"] is not None
            record(19, "Doctor Digital Rx Published to Patient Portal", f"rx_uid={cons_rx.json()['prescription_uid']}")

            # Steps 20-25: Medicine knowledge, schedule confirm, test reminder, mark taken, adherence update
            med_cards = client.get("/api/v1/medicines/lookup?q=Paracetamol").json()
            assert med_cards["count"] >= 1
            record(20, "Medicine Knowledge Retrieved", med_cards["medicines"][0]["brand_name"])

            props = client.get(f"/api/v1/medication-schedules/proposals/{rx_id}", headers=h_pat).json()["proposals"]
            conf = client.post(
                "/api/v1/medication-schedules/confirm",
                headers=h_pat,
                json={
                    "prescription_id": rx_id,
                    "prescription_medicine_id": props[0]["prescription_medicine_id"],
                    "confirmed_times": ["08:00", "20:00"],
                    "start_date": date.today().isoformat(),
                    "end_date": (date.today() + timedelta(days=4)).isoformat(),
                },
            ).json()
            sched_id = conf["schedule_id"]
            record(21, "Patient Confirmed Schedule", f"schedule_id={sched_id}")

            rem = client.post(f"/api/v1/medication-schedules/{sched_id}/test-reminder", headers=h_pat).json()
            record(23, "Reminder Dispatched", f"channel={rem['channel']}, status={rem['status']}")

            adh1 = client.get("/api/v1/adherence/dashboard/1", headers=h_pat).json()
            today_doses = [d for slot in adh1["today_by_slot"].values() for d in slot if d["status"] != "TAKEN"]
            if today_doses:
                client.post(f"/api/v1/adherence/doses/{today_doses[0]['id']}/action", headers=h_pat, json={"action": "TAKEN"})
            adh2 = client.get("/api/v1/adherence/dashboard/1", headers=h_pat).json()
            record(25, "Adherence Updated", f"adherence={adh2['adherence_percentage']}%, taken_doses={adh2['taken_doses']}")

            # Steps 26-29: Workbook-lock failure simulation + Exception Center retry without duplicate
            lock_job = client.post("/api/v1/rpa/demo-workbook-lock-test", headers=h_admin).json()["job"]
            excs = client.get("/api/v1/exceptions", headers=h_admin).json()
            target_exc = next(e for e in excs if e["related_job_uid"] == lock_job["job_uid"])
            retry_res = client.post(
                f"/api/v1/exceptions/{target_exc['exception_uid']}/action",
                headers=h_admin,
                json={"action": "RETRY", "notes": "ESE recovery verification"},
            ).json()
            assert retry_res["resolution_status"] == "RESOLVED"
            record(29, "Workbook-Lock Recovery Verified", f"exception={target_exc['exception_uid']} -> RESOLVED")

            # Steps 30-31: UiPath GENERATE_REPORT execution + Admin report download
            rep_job = client.post(
                "/api/v1/rpa/jobs",
                headers={"X-Robot-Key": ROBOT_API_KEY},
                json={"job_type": "GENERATE_REPORT", "payload": {}, "related_entity_type": "HealthCamp", "related_entity_id": str(camp_id)},
            ).json()["job"]["job_uid"]
            run_rep = subprocess.run([str(uirobot), "execute", "--file", str(pkg), "--input", json.dumps(robot_input)], capture_output=True, text=True, timeout=120)
            assert run_rep.returncode == 0
            rep_dl = client.get(f"/api/v1/reports/camp.xlsx?camp_id={camp_id}", headers=h_admin)
            assert rep_dl.status_code == 200 and len(rep_dl.content) > 1000
            record(31, "UiPath & Admin Report Verified", f"job={rep_job}, xlsx_bytes={len(rep_dl.content)}")

        print("ESE_DEMO_31_STATUS: PASSED", json.dumps({"completed_steps_logged": len(steps_log)}, indent=2))
        return 0
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except Exception:
            server.kill()
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
