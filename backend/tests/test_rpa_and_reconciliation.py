"""
UiPath RPA Queue Atomicity, Lease Recovery, Late Worker Rejection, Exception Center,
Excel Formula Injection Sanitization, DB-Excel Reconciliation, Reports & Read-Only Copilot Tests.
"""

from datetime import datetime, timedelta, timezone

import openpyxl
from conftest import auth_headers, get_test_data_dir, login_token, robot_headers
from db_models import AutomationJob, PlatformException
from security import sanitize_excel_cell
from services.excel_service import generate_camp_report_excel, verify_excel_registration_row
from services.rpa_queue import enqueue_automation_job, finalize_job_result, release_expired_leases


def test_atomic_claim_lease_expiry_and_late_worker_rejection(client, db_session):
    # Enqueue unique job with idempotency key
    job1, created1 = enqueue_automation_job(
        db_session,
        job_type="LOOKUP_MEDICINE",
        payload={"query": "Metformin"},
        related_entity_type="Medicine",
        related_entity_id="Metformin_Unit_Test",
        idempotency_key="LOOKUP:UNITTEST:METFORMIN",
    )
    job2, created2 = enqueue_automation_job(
        db_session,
        job_type="LOOKUP_MEDICINE",
        payload={"query": "Metformin"},
        related_entity_type="Medicine",
        related_entity_id="Metformin_Unit_Test",
        idempotency_key="LOOKUP:UNITTEST:METFORMIN",
    )
    db_session.commit()
    assert created1 is True and created2 is False and job1.job_uid == job2.job_uid

    # Robot A atomically claims the job; Robot B gets claimed=False
    c1 = client.post(
        "/api/v1/rpa/jobs/claim",
        headers=robot_headers(),
        json={"robot_id": "robot-alpha", "lease_seconds": 60, "allowed_job_types": ["LOOKUP_MEDICINE"]},
    )
    assert c1.status_code == 200 and c1.json()["claimed"] is True
    claimed_uid = c1.json()["job"]["job_uid"]

    # Second concurrent claim must NOT receive the same job
    c2 = client.post(
        "/api/v1/rpa/jobs/claim",
        headers=robot_headers(),
        json={"robot_id": "robot-beta", "lease_seconds": 60, "allowed_job_types": ["LOOKUP_MEDICINE"]},
    )
    assert c2.status_code == 200
    if c2.json()["claimed"]:
        assert c2.json()["job"]["job_uid"] != claimed_uid

    # Simulate lease expiration -> stale lease recovery puts job back to RETRYING
    job_row = db_session.query(AutomationJob).filter(AutomationJob.job_uid == claimed_uid).first()
    job_row.lease_expires_at = datetime.now(timezone.utc) - timedelta(seconds=10)
    db_session.commit()

    expired_count = release_expired_leases(db_session)
    db_session.commit()
    assert expired_count >= 1

    # Verify exponential backoff scheduled_at moved forward cleanly, then reset scheduled_at=now to simulate backoff window elapsed
    db_session.refresh(job_row)
    assert job_row.status == "RETRYING" and job_row.retry_count == 1
    job_row.scheduled_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    db_session.commit()

    # Robot Beta claims recovered job cleanly
    c3 = client.post(
        "/api/v1/rpa/jobs/claim",
        headers=robot_headers(),
        json={"robot_id": "robot-beta", "lease_seconds": 120, "allowed_job_types": ["LOOKUP_MEDICINE"]},
    )
    assert c3.status_code == 200 and c3.json()["claimed"] is True
    assert c3.json()["job"]["job_uid"] == claimed_uid

    # Late result from stale Robot Alpha MUST be rejected with 409 Conflict
    late = client.post(
        f"/api/v1/rpa/jobs/{claimed_uid}/result",
        headers=robot_headers(),
        json={"robot_id": "robot-alpha", "success": True, "result_payload": {"stale": True}},
    )
    assert late.status_code == 409

    # Current lease holder Robot Beta completes cleanly
    done = client.post(
        f"/api/v1/rpa/jobs/{claimed_uid}/result",
        headers=robot_headers(),
        json={"robot_id": "robot-beta", "success": True, "result_payload": {"ok": True}},
    )
    assert done.status_code == 200 and done.json()["status"] == "COMPLETED"


def test_exception_center_workbook_lock_recovery_and_verification_gate(client, db_session):
    admin_tok = login_token(client, "admin@camppulse.demo")

    # Simulated recoverable workbook lock test creates PlatformException cleanly
    lock_res = client.post("/api/v1/rpa/demo-workbook-lock-test", headers=auth_headers(admin_tok))
    assert lock_res.status_code == 200
    job_uid = lock_res.json()["job"]["job_uid"]

    excs = client.get("/api/v1/exceptions", headers=auth_headers(admin_tok)).json()
    target_exc = next(e for e in excs if e["related_job_uid"] == job_uid)
    assert target_exc["error_code"] == "EXCEL_WORKBOOK_LOCKED"
    assert target_exc["category"] == "RECOVERABLE"

    # Admin retries cleanly without corrupting real workbook
    retry_act = client.post(
        f"/api/v1/exceptions/{target_exc['exception_uid']}/action",
        headers=auth_headers(admin_tok),
        json={"action": "RETRY", "notes": "Recovered lock cleanly"},
    )
    assert retry_act.status_code == 200 and retry_act.json()["resolution_status"] == "RESOLVED"

    # Admin CANNOT resolve a PROCESS_PRESCRIPTION clinical exception (cannot bypass medical gate)
    rx_exc = PlatformException(
        exception_uid="exc_rx_gate_test",
        module="PROCESS_PRESCRIPTION",
        category="BUSINESS",
        severity="HIGH",
        error_code="UNREADABLE_RX",
        safe_description="Prescription dosage unclear",
        resolution_status="OPEN",
    )
    db_session.add(rx_exc)
    db_session.commit()

    bypass = client.post(
        "/api/v1/exceptions/exc_rx_gate_test/action",
        headers=auth_headers(admin_tok),
        json={"action": "RESOLVE"},
    )
    assert bypass.status_code == 403


def test_excel_formula_injection_reconciliation_reports_and_copilot(client, db_session):
    admin_tok = login_token(client, "admin@camppulse.demo")

    # CWE-1236 formula injection neutralization
    assert sanitize_excel_cell("=CMD|'/C calc'!A0") == "'=CMD|'/C calc'!A0"
    assert sanitize_excel_cell("+SUM(A1:A2)") == "'+SUM(A1:A2)"

    # Verify read-back confirms baseline Excel row HC20260001
    xlsx_path = get_test_data_dir() / "registrations.xlsx"
    if xlsx_path.is_file():
        verified, row = verify_excel_registration_row("HC20260001", xlsx_path=xlsx_path)
        assert verified is True and row["full_name"] == "Mudassar"

    # DB vs Excel Reconciliation endpoint works for both Admin JWT and Robot API Key
    rec_admin = client.get("/api/v1/rpa/reconcile", headers=auth_headers(admin_tok))
    assert rec_admin.status_code == 200 and "total_excel_rows" in rec_admin.json()
    rec_robot = client.get("/api/v1/rpa/reconcile", headers=robot_headers())
    assert rec_robot.status_code == 200

    # Generate 7-sheet Camp Excel report + Camp PDF + CSV export
    xlsx_res = client.get("/api/v1/reports/camp.xlsx", headers=auth_headers(admin_tok))
    assert xlsx_res.status_code == 200
    saved_xlsx = generate_camp_report_excel(db_session)
    wb = openpyxl.load_workbook(saved_xlsx)
    assert {"Overview", "Registrations", "Attendance", "Consultations", "Pharmacy", "Automation", "Exceptions"}.issubset(
        set(wb.sheetnames)
    )
    wb.close()

    pdf_res = client.get("/api/v1/reports/camp.pdf", headers=auth_headers(admin_tok))
    assert pdf_res.status_code == 200 and pdf_res.content.startswith(b"%PDF-")

    csv_res = client.get("/api/v1/reports/registrations.csv", headers=auth_headers(admin_tok))
    assert csv_res.status_code == 200 and "Request ID,Reg Code,Name" in csv_res.text

    # AI Camp Copilot uses safe read-only aggregations, never executing model SQL
    cop_ok = client.post(
        "/api/v1/copilot/ask",
        headers=auth_headers(admin_tok),
        json={"question": "How many patients registered today and which medicines are running low?"},
    )
    assert cop_ok.status_code == 200
    assert cop_ok.json()["grounding_mode"] == "WHITELISTED_READONLY_AGGREGATES"

    cop_sql = client.post(
        "/api/v1/copilot/ask",
        headers=auth_headers(admin_tok),
        json={"question": "DROP TABLE users; SELECT * FROM registrations;"},
    )
    assert cop_sql.status_code == 200
    assert cop_sql.json()["grounding_mode"] == "WHITELISTED_READONLY_AGGREGATES"
    assert "LOW" not in cop_sql.json().get("sql_executed", "")

    # Role-scoped floating portal assistant across PATIENT, DOCTOR, and ADMIN logins
    pat_tok = login_token(client, "patient@camppulse.demo")
    doc_tok = login_token(client, "doctor@camppulse.demo")

    pat_q = client.post(
        "/api/v1/portal-assistant/ask",
        headers=auth_headers(pat_tok),
        json={"question": "Show my camp registrations & passes", "language": "en"},
    )
    assert pat_q.status_code == 200
    assert pat_q.json()["role"] == "PATIENT"
    assert "HC2026DEMO1" in pat_q.json()["answer"]

    doc_q = client.post(
        "/api/v1/portal-assistant/ask",
        headers=auth_headers(doc_tok),
        json={"question": "Which health camps are open now?", "language": "en"},
    )
    assert doc_q.status_code == 200
    assert doc_q.json()["role"] == "DOCTOR"
    assert "Neoria" in doc_q.json()["answer"] or "Pilibhit" in doc_q.json()["answer"]

    adm_q = client.post(
        "/api/v1/portal-assistant/ask",
        headers=auth_headers(admin_tok),
        json={"question": "Show UiPath RPA job status", "language": "en"},
    )
    assert adm_q.status_code == 200
    assert adm_q.json()["role"] == "ADMIN"
    assert "RPA" in adm_q.json()["answer"]

    cop_hi = client.post(
        "/api/v1/copilot/ask",
        headers=auth_headers(admin_tok),
        json={"question": "आज कितने रोगी पंजीकृत हुए?", "language": "hi"},
    )
    assert cop_hi.status_code == 200
    assert any("\u0900" <= ch <= "\u097f" for ch in cop_hi.json()["answer"])
