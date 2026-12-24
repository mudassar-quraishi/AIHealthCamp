"""
UiPath Service — Bridges FastAPI backend, Persistent AutomationJob Queue, and local UiRobot.exe execution.
Supports both v1 file-based queue (data/pending -> registrations.xlsx -> data/results)
and v2 HTTP Job Queue dispatch (Main.xaml Dispatcher / Workflows).
"""

import json
import os
import subprocess
import sys
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from config import (
    CONFIRMATIONS_PATH,
    DATA_PATH,
    PENDING_PATH,
    PROJECT_ROOT,
    REGISTRATIONS_XLSX_PATH,
    RESULTS_PATH,
    ROBOT_API_KEY,
    UIPATH_EXE_PATH,
    UIPATH_PACKAGE_PATH,
    UIPATH_V2_PACKAGE_PATH,
)
from db import SessionLocal
from db_models import AutomationJob, Registration
from security import generate_signed_qr_token, sanitize_excel_cell
from services.excel_service import ensure_registrations_workbook, verify_excel_registration_row
from services.rpa_queue import (
    JOB_STATUS_COMPLETED,
    append_job_log,
    create_exception,
    enqueue_automation_job,
    finalize_job_result,
    record_robot_heartbeat,
)


def ensure_directories() -> None:
    """Ensure UiPath file handoff directories exist."""
    PENDING_PATH.mkdir(parents=True, exist_ok=True)
    RESULTS_PATH.mkdir(parents=True, exist_ok=True)
    CONFIRMATIONS_PATH.mkdir(parents=True, exist_ok=True)
    ensure_registrations_workbook(REGISTRATIONS_XLSX_PATH)


def create_pending_request(registration: dict, request_id: Optional[str] = None) -> str:
    """
    Write sanitized JSON request file into data/pending/<request_id>.json
    compatible with both HealthCampRegistration v1 and v2 Main.xaml / RegisterPatient.xaml.
    """
    ensure_directories()
    req_id = request_id or f"req_{uuid.uuid4().hex[:8]}"

    if "registration_data" in registration and isinstance(registration["registration_data"], dict):
        reg = registration["registration_data"]
    else:
        reg = registration

    payload = {
        "request_id": req_id,
        "full_name": sanitize_excel_cell(reg.get("full_name", "")),
        "age": reg.get("age", ""),
        "gender": sanitize_excel_cell(reg.get("gender", "")),
        "mobile_number": sanitize_excel_cell(reg.get("mobile_number", "")),
        "address": sanitize_excel_cell(reg.get("address", "")),
        "health_service": sanitize_excel_cell(reg.get("health_service", "")),
        "submitted_at": datetime.now(timezone.utc).isoformat(),
    }

    file_path = PENDING_PATH / f"{req_id}.json"
    with file_path.open("w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)

    return req_id


def get_uipath_exe() -> Path:
    """Resolve UiRobot.exe from config or auto-detect installed version on Windows host."""
    if UIPATH_EXE_PATH:
        exe_path = Path(UIPATH_EXE_PATH)
        if exe_path.is_file():
            return exe_path

    search_dirs = [
        Path(r"C:\Program Files\UiPathPlatform\Robot"),
        Path(r"C:\Program Files\UiPath\Studio"),
        Path(os.path.expandvars(r"%LOCALAPPDATA%\Programs\UiPath\Studio")),
    ]
    for base_dir in search_dirs:
        if base_dir.exists():
            matches = list(base_dir.glob("**/UiRobot.exe"))
            if matches:
                return sorted(matches, key=lambda p: p.stat().st_mtime, reverse=True)[0]

    raise RuntimeError(f"UiRobot.exe not found at configured path or standard directories: {UIPATH_EXE_PATH}")


def get_active_uipath_package() -> Path:
    """Prefer upgraded HealthCampRegistration v2 package if built; fallback to v1 .nupkg."""
    if UIPATH_V2_PACKAGE_PATH.is_file():
        return UIPATH_V2_PACKAGE_PATH
    if UIPATH_PACKAGE_PATH:
        pkg = Path(UIPATH_PACKAGE_PATH)
        if pkg.is_file():
            return pkg
    raise RuntimeError(f"No UiPath .nupkg found at {UIPATH_V2_PACKAGE_PATH} or {UIPATH_PACKAGE_PATH}")


def inspect_uipath_environment() -> dict:
    """Report real local availability of UiRobot.exe, .nupkg package, and registrations.xlsx."""
    exe_found = None
    exe_err = None
    try:
        exe_found = str(get_uipath_exe())
    except Exception as exc:
        exe_err = str(exc)

    pkg_found = None
    pkg_err = None
    try:
        pkg_found = str(get_active_uipath_package())
    except Exception as exc:
        pkg_err = str(exc)

    return {
        "uipath_robot_available": bool(exe_found),
        "uipath_exe_path": exe_found,
        "uipath_exe_error": exe_err,
        "uipath_package_available": bool(pkg_found),
        "uipath_package_path": pkg_found,
        "uipath_package_error": pkg_err,
        "registrations_xlsx_exists": REGISTRATIONS_XLSX_PATH.is_file(),
        "registrations_xlsx_path": str(REGISTRATIONS_XLSX_PATH),
    }


def _watch_robot_process(
    proc: subprocess.Popen,
    job_uid: str,
    request_id: Optional[str] = None,
    input_args: Optional[dict] = None,
) -> None:
    """
    Background monitor thread capturing actual UiRobot.exe exit status & output
    and syncing verification results to PostgreSQL without fabricating success.
    """
    t0 = time.time()
    try:
        stdout_data, stderr_data = proc.communicate(timeout=150)
        duration_ms = max(1, int((time.time() - t0) * 1000))
        rc = proc.returncode

        db = SessionLocal()
        try:
            job = db.query(AutomationJob).filter(AutomationJob.job_uid == job_uid).first()
            if not job:
                return

            record_robot_heartbeat(
                db,
                robot_id="local-uirobot-host",
                machine_name=os.environ.get("COMPUTERNAME", "LOCALHOST"),
                robot_version="27.0.208.0",
                capabilities=["REGISTER_PATIENT", "PROCESS_PRESCRIPTION", "SEND_REMINDER", "GENERATE_REPORT", "RECONCILE_RECORDS"],
                status="ONLINE",
                current_job_id=None,
            )

            if stdout_data and stdout_data.strip():
                append_job_log(db, job, "INFO", f"UiRobot stdout: {stdout_data.strip()[:400]}", workflow_name="UiRobot")
            if stderr_data and stderr_data.strip():
                append_job_log(db, job, "WARN", f"UiRobot stderr: {stderr_data.strip()[:400]}", workflow_name="UiRobot")

            if rc == 0 and request_id:
                res = _read_and_verify_result_file(request_id)
                if res.get("status") == "success":
                    verified, excel_row = verify_excel_registration_row(
                        registration_id=res.get("registration_id"),
                        xlsx_path=REGISTRATIONS_XLSX_PATH,
                    )
                    if verified:
                        finalize_job_result(
                            db,
                            job_uid=job_uid,
                            robot_id=job.claimed_by_robot_id,
                            success=True,
                            result_payload={
                                "registration_id": res.get("registration_id"),
                                "confirmation_file": res.get("confirmation_file"),
                                "excel_row": excel_row["row_number"] if excel_row else None,
                                "verified": True,
                            },
                            duration_ms=duration_ms,
                        )
                        reg = db.query(Registration).filter(Registration.request_id == request_id).first()
                        if reg:
                            reg.rpa_verified = True
                            reg.registration_code = res.get("registration_id")
                            reg.confirmation_file = res.get("confirmation_file")
                            reg.excel_row_number = excel_row["row_number"] if excel_row else None
                            if not reg.qr_token and reg.registration_code:
                                reg.qr_token = generate_signed_qr_token(reg.registration_code, reg.camp_id)
                            if reg.status in ("PENDING_RPA", "RPA_PROCESSING"):
                                reg.status = "REGISTERED"
                    else:
                        finalize_job_result(
                            db,
                            job_uid=job_uid,
                            robot_id=job.claimed_by_robot_id,
                            success=False,
                            error_code="EXCEL_VERIFICATION_MISSING",
                            error_message="UiRobot exited 0 but registration row was not confirmed in registrations.xlsx.",
                            error_category="RECOVERABLE",
                            duration_ms=duration_ms,
                        )
                elif res.get("status") == "failed":
                    finalize_job_result(
                        db,
                        job_uid=job_uid,
                        robot_id=job.claimed_by_robot_id,
                        success=False,
                        error_code="UIPATH_WORKFLOW_FAILED",
                        error_message=res.get("message") or "UiPath reported workflow failure.",
                        error_category="RECOVERABLE",
                        duration_ms=duration_ms,
                    )
            elif rc != 0:
                if "Orchestrator" in (stderr_data or "") and (job.retry_count or 0) < 2:
                    job.retry_count = (job.retry_count or 0) + 1
                    job.status = "RETRYING"
                    append_job_log(
                        db,
                        job,
                        "WARN",
                        f"Transient UiPath Cloud IPC error ('{stderr_data.strip()}'); auto-retrying attempt #{job.retry_count}.",
                        workflow_name="UiPathService",
                    )
                    db.commit()
                    time.sleep(2.0)
                    start_uipath(job_uid=job_uid, request_id=request_id, input_args=input_args)
                    return
                if job.status != JOB_STATUS_COMPLETED:
                    finalize_job_result(
                        db,
                        job_uid=job_uid,
                        robot_id=job.claimed_by_robot_id,
                        success=False,
                        error_code=f"UIROBOT_EXIT_{rc}",
                        error_message=(stderr_data or stdout_data or f"UiRobot exited with code {rc}")[:400],
                        error_category="SYSTEM",
                        duration_ms=duration_ms,
                    )
            db.commit()
        finally:
            db.close()
    except subprocess.TimeoutExpired:
        proc.kill()
        db = SessionLocal()
        try:
            job = db.query(AutomationJob).filter(AutomationJob.job_uid == job_uid).first()
            if job and job.status != JOB_STATUS_COMPLETED:
                finalize_job_result(
                    db,
                    job_uid=job_uid,
                    robot_id=job.claimed_by_robot_id,
                    success=False,
                    error_code="UIROBOT_TIMEOUT",
                    error_message="UiRobot execution timed out after 150 seconds.",
                    error_category="RECOVERABLE",
                )
                db.commit()
        finally:
            db.close()
    except Exception as exc:
        print(f"[UiPath Monitor Error] {exc}")


def start_uipath(
    job_uid: Optional[str] = None,
    request_id: Optional[str] = None,
    input_args: Optional[dict] = None,
) -> subprocess.Popen:
    """
    Execute real local UiPath Robot (UiRobot.exe) in background on the configured .nupkg.
    """
    exe_path = get_uipath_exe()
    pkg_path = get_active_uipath_package()

    creation_flags = 0
    if sys.platform == "win32" and hasattr(subprocess, "CREATE_NO_WINDOW"):
        creation_flags = subprocess.CREATE_NO_WINDOW

    cmd = [str(exe_path), "execute", "--file", str(pkg_path)]
    if input_args and pkg_path == UIPATH_V2_PACKAGE_PATH:
        cmd.extend(["--input", json.dumps(input_args)])

    print(f"[UiPath Service] Spawning UiRobot: {' '.join(cmd)}")
    proc = subprocess.Popen(
        cmd,
        cwd=str(PROJECT_ROOT),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        creationflags=creation_flags,
    )

    if job_uid:
        t = threading.Thread(target=_watch_robot_process, args=(proc, job_uid, request_id, input_args), daemon=True)
        t.start()

    return proc


def dispatch_registration_to_uipath(db, registration: Registration) -> AutomationJob:
    """Create persistent AutomationJob, write data/pending JSON, and spawn UiRobot.exe."""
    pending_payload = {
        "request_id": registration.request_id,
        "full_name": registration.full_name,
        "age": registration.age,
        "gender": registration.gender,
        "mobile_number": registration.mobile_number,
        "address": registration.address,
        "health_service": registration.health_service,
    }
    create_pending_request(pending_payload, request_id=registration.request_id)

    job, _ = enqueue_automation_job(
        db,
        job_type="REGISTER_PATIENT",
        payload=pending_payload,
        related_entity_type="Registration",
        related_entity_id=registration.request_id,
        idempotency_key=f"REGISTER_PATIENT:{registration.request_id}",
        priority=2,
    )
    job.status = "RUNNING"
    job.started_at = datetime.now(timezone.utc)
    job.claimed_by_robot_id = "local-uirobot-host"

    try:
        start_uipath(
            job_uid=job.job_uid,
            request_id=registration.request_id,
            input_args={
                "in_BackendBaseUrl": os.getenv("CAMPPULSE_BACKEND_URL", "http://127.0.0.1:8001"),
                "in_RobotApiKey": ROBOT_API_KEY,
                "in_DataPath": str(DATA_PATH),
                "in_JobUid": job.job_uid,
                "in_RequestId": registration.request_id,
            },
        )
        registration.status = "RPA_PROCESSING"
        append_job_log(db, job, "INFO", "Spawned local UiRobot.exe process.", workflow_name="UiPathService")
    except Exception as exc:
        job.status = "FAILED"
        job.error_code = "UIROBOT_SPAWN_FAILED"
        job.safe_error_description = str(exc)[:480]
        registration.status = "FAILED"
        append_job_log(db, job, "ERROR", f"Failed to spawn UiRobot.exe: {exc}", workflow_name="UiPathService")
        create_exception(
            db,
            related_job_uid=job.job_uid,
            module="REGISTER_PATIENT",
            category="SYSTEM",
            severity="HIGH",
            error_code="UIROBOT_SPAWN_FAILED",
            safe_description=str(exc)[:480],
        )
    db.flush()
    return job


def _read_and_verify_result_file(request_id: str) -> dict:
    """
    Pure filesystem + Excel read-back check without opening nested DB write locks.
    Never claims success if Excel persistence fails read-back verification.
    """
    ensure_directories()
    result_file = RESULTS_PATH / f"{request_id}.json"

    if not result_file.is_file():
        return {
            "request_id": request_id,
            "status": "processing",
            "message": "UiPath Robot is updating registrations.xlsx...",
        }

    try:
        with result_file.open("r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception as e:
        return {
            "request_id": request_id,
            "status": "processing",
            "message": f"Reading results: {str(e)}",
        }

    if data.get("status") == "success" and data.get("registration_id"):
        verified, row = verify_excel_registration_row(
            registration_id=data["registration_id"],
            xlsx_path=REGISTRATIONS_XLSX_PATH,
        )
        if not verified:
            return {
                "request_id": request_id,
                "status": "failed",
                "message": "Result JSON present, but row was not found in registrations.xlsx during read-back verification.",
            }
        data["verified_in_excel"] = True
        data["excel_row"] = row["row_number"] if row else None
    return data


def get_registration_status(request_id: str) -> dict:
    """
    Check data/results/<request_id>.json AND sync verified persistence into PostgreSQL.
    Avoids nested DB locks safely.
    """
    data = _read_and_verify_result_file(request_id)
    if data.get("status") != "success" or not data.get("verified_in_excel"):
        return data

    db = SessionLocal()
    try:
        reg = db.query(Registration).filter(Registration.request_id == request_id).first()
        changed = False
        if reg and not reg.rpa_verified:
            reg.registration_code = data.get("registration_id")
            reg.confirmation_file = data.get("confirmation_file")
            reg.excel_row_number = data.get("excel_row")
            reg.rpa_verified = True
            if not reg.qr_token and reg.registration_code:
                reg.qr_token = generate_signed_qr_token(reg.registration_code, reg.camp_id)
            if reg.status in ("PENDING_RPA", "RPA_PROCESSING"):
                reg.status = "REGISTERED"
            data["qr_token"] = reg.qr_token
            changed = True
        elif reg and reg.qr_token:
            data["qr_token"] = reg.qr_token

        job = (
            db.query(AutomationJob)
            .filter(AutomationJob.related_entity_id == request_id, AutomationJob.job_type == "REGISTER_PATIENT")
            .first()
        )
        if job and job.status != JOB_STATUS_COMPLETED:
            finalize_job_result(
                db,
                job_uid=job.job_uid,
                robot_id=None,
                success=True,
                result_payload={
                    "registration_id": data.get("registration_id"),
                    "confirmation_file": data.get("confirmation_file"),
                    "excel_row": data.get("excel_row"),
                    "verified": True,
                },
            )
            changed = True

        if changed:
            db.commit()
    finally:
        db.close()

    return data
