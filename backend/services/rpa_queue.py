"""
Persistent UiPath RPA Job Queue, Atomic Lease Claiming, Robot Heartbeats,
Execution Logs, and Centralized Exception Management Service.
"""

import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional
from sqlalchemy.orm import Session

from db_models import (
    AutomationExecutionLog,
    AutomationJob,
    PlatformException,
    Registration,
    RpaRobot,
)
from services.email_service import send_registration_confirmation_email


JOB_STATUS_PENDING = "PENDING"
JOB_STATUS_QUEUED = "QUEUED"
JOB_STATUS_CLAIMED = "CLAIMED"
JOB_STATUS_RUNNING = "RUNNING"
JOB_STATUS_COMPLETED = "COMPLETED"
JOB_STATUS_FAILED = "FAILED"
JOB_STATUS_RETRYING = "RETRYING"
JOB_STATUS_REVIEW_REQUIRED = "REVIEW_REQUIRED"
JOB_STATUS_CANCELLED = "CANCELLED"

DEFAULT_LEASE_SECONDS = 180


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def enqueue_automation_job(
    db: Session,
    job_type: str,
    payload: dict,
    related_entity_type: Optional[str] = None,
    related_entity_id: Optional[str] = None,
    idempotency_key: Optional[str] = None,
    priority: int = 5,
    max_retries: int = 3,
    is_simulation: bool = False,
) -> tuple[AutomationJob, bool]:
    """
    Create or retrieve an idempotent persistent automation job.
    Returns (job, created_new).
    """
    idem_key = idempotency_key or f"{job_type}:{related_entity_id or uuid.uuid4().hex[:12]}"
    existing = db.query(AutomationJob).filter(AutomationJob.idempotency_key == idem_key).first()
    if existing and existing.status not in (JOB_STATUS_CANCELLED,):
        return existing, False

    job = AutomationJob(
        job_uid=f"job_{uuid.uuid4().hex[:10]}",
        job_type=job_type,
        related_entity_type=related_entity_type,
        related_entity_id=str(related_entity_id) if related_entity_id is not None else None,
        payload_json=payload or {},
        priority=priority,
        status=JOB_STATUS_QUEUED,
        idempotency_key=idem_key,
        correlation_id=f"corr_{uuid.uuid4().hex[:12]}",
        max_retries=max_retries,
        is_simulation=is_simulation,
    )
    db.add(job)
    db.flush()

    append_job_log(
        db,
        job=job,
        level="INFO",
        workflow_name="JobQueue",
        message=f"Job queued ({job_type}) with idempotency key '{idem_key}'.",
    )
    return job, True


def append_job_log(
    db: Session,
    job: AutomationJob,
    level: str,
    message: str,
    workflow_name: Optional[str] = None,
    metadata: Optional[dict] = None,
) -> AutomationExecutionLog:
    log_entry = AutomationExecutionLog(
        job_id=job.id,
        job_uid=job.job_uid,
        level=level.upper(),
        workflow_name=workflow_name,
        message=message,
        metadata_json=metadata,
    )
    db.add(log_entry)
    return log_entry


def record_robot_heartbeat(
    db: Session,
    robot_id: str,
    machine_name: Optional[str] = None,
    robot_version: Optional[str] = None,
    capabilities: Optional[list] = None,
    status: str = "ONLINE",
    current_job_id: Optional[str] = None,
) -> RpaRobot:
    now = utcnow()
    robot = db.query(RpaRobot).filter(RpaRobot.robot_id == robot_id).first()
    if not robot:
        robot = RpaRobot(
            robot_id=robot_id,
            machine_name=machine_name,
            robot_version=robot_version,
            capabilities=capabilities or [],
            status=status,
            last_heartbeat_at=now,
            current_job_id=current_job_id,
        )
        db.add(robot)
    else:
        if machine_name:
            robot.machine_name = machine_name
        if robot_version:
            robot.robot_version = robot_version
        if capabilities is not None:
            robot.capabilities = capabilities
        robot.status = status
        robot.last_heartbeat_at = now
        robot.current_job_id = current_job_id
    db.flush()
    return robot


def _as_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def release_expired_leases(db: Session) -> int:
    """Re-queue any CLAIMED/RUNNING jobs whose robot lease expired."""
    now = utcnow()
    stuck_jobs = (
        db.query(AutomationJob)
        .filter(
            AutomationJob.status.in_([JOB_STATUS_CLAIMED, JOB_STATUS_RUNNING]),
            AutomationJob.lease_expires_at.isnot(None),
        )
        .all()
    )
    released = 0
    for job in stuck_jobs:
        exp = _as_utc(job.lease_expires_at)
        if exp and exp < now:
            if job.retry_count < job.max_retries:
                job.status = JOB_STATUS_RETRYING
                job.retry_count += 1
                job.scheduled_at = now + timedelta(seconds=min(60, 5 * (2 ** job.retry_count)))
                job.claimed_by_robot_id = None
                job.lease_expires_at = None
                append_job_log(
                    db,
                    job,
                    "WARN",
                    f"Worker lease expired; automatically scheduled retry #{job.retry_count}.",
                    workflow_name="LeaseWatchdog",
                )
            else:
                job.status = JOB_STATUS_FAILED
                job.error_code = "ROBOT_LEASE_EXPIRED"
                job.safe_error_description = "Robot execution lease expired after max retries."
                create_exception(
                    db,
                    related_job_uid=job.job_uid,
                    module="RPA_DISPATCHER",
                    category="RECOVERABLE",
                    severity="HIGH",
                    error_code="ROBOT_LEASE_EXPIRED",
                    safe_description="Robot interrupted before completing leased job; requires recovery review.",
                )
            released += 1
    return released


def claim_next_job(
    db: Session,
    robot_id: str,
    allowed_job_types: Optional[list[str]] = None,
    lease_seconds: int = DEFAULT_LEASE_SECONDS,
) -> Optional[AutomationJob]:
    """
    Atomically claim the highest-priority eligible job whose scheduled time is due.
    Uses optimistic row update filtered on non-claimed state so concurrent robots cannot claim twice.
    """
    release_expired_leases(db)
    now = utcnow()

    query = db.query(AutomationJob).filter(
        AutomationJob.status.in_([JOB_STATUS_QUEUED, JOB_STATUS_PENDING, JOB_STATUS_RETRYING]),
        AutomationJob.scheduled_at <= now,
    )
    if allowed_job_types:
        query = query.filter(AutomationJob.job_type.in_(allowed_job_types))

    candidates = query.order_by(AutomationJob.priority.asc(), AutomationJob.created_at.asc()).limit(5).all()
    for cand in candidates:
        lease_exp = now + timedelta(seconds=lease_seconds)
        updated_rows = (
            db.query(AutomationJob)
            .filter(
                AutomationJob.id == cand.id,
                AutomationJob.status.in_([JOB_STATUS_QUEUED, JOB_STATUS_PENDING, JOB_STATUS_RETRYING]),
            )
            .update(
                {
                    "status": JOB_STATUS_CLAIMED,
                    "claimed_by_robot_id": robot_id,
                    "claimed_at": now,
                    "lease_expires_at": lease_exp,
                },
                synchronize_session=False,
            )
        )
        if updated_rows == 1:
            db.expire(cand)
            claimed = db.query(AutomationJob).filter(AutomationJob.id == cand.id).first()
            record_robot_heartbeat(db, robot_id=robot_id, status="BUSY", current_job_id=claimed.job_uid)
            append_job_log(
                db,
                claimed,
                "INFO",
                f"Job atomically claimed by robot '{robot_id}' (lease {lease_seconds}s).",
                workflow_name="GetNextJob",
            )
            db.commit()
            return claimed
    return None


def renew_job_lease(db: Session, job_uid: str, robot_id: str, lease_seconds: int = DEFAULT_LEASE_SECONDS) -> AutomationJob:
    job = db.query(AutomationJob).filter(AutomationJob.job_uid == job_uid).first()
    if not job:
        raise ValueError("Job not found")
    if job.claimed_by_robot_id and job.claimed_by_robot_id != robot_id:
        raise PermissionError("Lease held by another robot")
    if job.status in (JOB_STATUS_COMPLETED, JOB_STATUS_CANCELLED):
        raise PermissionError("Cannot renew finalized job")
    now = utcnow()
    job.lease_expires_at = now + timedelta(seconds=lease_seconds)
    if job.status == JOB_STATUS_CLAIMED:
        job.status = JOB_STATUS_RUNNING
        job.started_at = job.started_at or now
    record_robot_heartbeat(db, robot_id=robot_id, status="BUSY", current_job_id=job.job_uid)
    db.flush()
    return job


def finalize_job_result(
    db: Session,
    job_uid: str,
    robot_id: Optional[str],
    success: bool,
    result_payload: Optional[dict] = None,
    error_code: Optional[str] = None,
    error_message: Optional[str] = None,
    error_category: str = "SYSTEM",
    duration_ms: Optional[int] = None,
) -> AutomationJob:
    """
    Record job execution outcome safely. Rejects late results from expired/superseded workers
    and avoids overwriting COMPLETED outcomes.
    """
    job = db.query(AutomationJob).filter(AutomationJob.job_uid == job_uid).first()
    if not job:
        raise ValueError("Job not found")

    # Late execution protection
    if job.status == JOB_STATUS_COMPLETED:
        append_job_log(
            db,
            job,
            "WARN",
            f"Ignored duplicate/late completion payload from worker '{robot_id or 'unknown'}'.",
            workflow_name="UpdateJobStatus",
        )
        return job

    if robot_id and job.claimed_by_robot_id and job.claimed_by_robot_id != robot_id:
        raise PermissionError(f"Rejected late result: job lease belongs to '{job.claimed_by_robot_id}'.")

    now = utcnow()
    if duration_ms is None and job.started_at:
        start_utc = _as_utc(job.started_at)
        if start_utc:
            duration_ms = max(1, int((now - start_utc).total_seconds() * 1000))

    job.execution_duration_ms = duration_ms
    job.lease_expires_at = None

    if success:
        job.status = JOB_STATUS_COMPLETED
        job.completed_at = now
        job.result_json = result_payload or {}
        job.error_code = None
        job.safe_error_description = None
        append_job_log(
            db,
            job,
            "INFO",
            f"Job completed successfully by '{robot_id or 'system'}'.",
            workflow_name="UpdateJobStatus",
            metadata=result_payload,
        )
        # Update related Registration status if verified
        if job.job_type == "REGISTER_PATIENT" and job.related_entity_id:
            reg = db.query(Registration).filter(Registration.request_id == job.related_entity_id).first()
            if reg and result_payload and result_payload.get("verified") is True:
                reg.registration_code = result_payload.get("registration_id") or reg.registration_code
                reg.confirmation_file = result_payload.get("confirmation_file") or reg.confirmation_file
                reg.excel_row_number = result_payload.get("excel_row") or reg.excel_row_number
                reg.rpa_verified = True
                if reg.status in ("PENDING_RPA", "RPA_PROCESSING", "FAILED"):
                    reg.status = "REGISTERED"
                send_registration_confirmation_email(db, reg)
    else:
        job.error_code = error_code or "RPA_EXECUTION_ERROR"
        job.safe_error_description = (error_message or "Execution failed")[:480]
        if error_category == "REVIEW_REQUIRED":
            job.status = JOB_STATUS_REVIEW_REQUIRED
        else:
            job.status = JOB_STATUS_FAILED
            job.completed_at = now

        append_job_log(
            db,
            job,
            "ERROR",
            f"Job failed ({job.error_code}): {job.safe_error_description}",
            workflow_name="HandleException",
        )
        create_exception(
            db,
            related_job_uid=job.job_uid,
            module=job.job_type,
            category=error_category,
            severity="HIGH" if error_category in ("SYSTEM", "RECOVERABLE") else "MEDIUM",
            error_code=job.error_code,
            safe_description=job.safe_error_description,
        )

    if robot_id:
        record_robot_heartbeat(db, robot_id=robot_id, status="ONLINE", current_job_id=None)

    db.flush()
    return job


def retry_job(db: Session, job_uid: str) -> AutomationJob:
    job = db.query(AutomationJob).filter(AutomationJob.job_uid == job_uid).first()
    if not job:
        raise ValueError("Job not found")
    if job.status in (JOB_STATUS_COMPLETED, JOB_STATUS_RUNNING, JOB_STATUS_CLAIMED):
        raise ValueError(f"Job cannot be retried while in status '{job.status}'.")
    if job.retry_count >= job.max_retries:
        job.max_retries += 1  # Authorized operator explicitly triggers extra recovery attempt

    now = utcnow()
    job.retry_count += 1
    job.status = JOB_STATUS_RETRYING
    job.scheduled_at = now
    job.claimed_by_robot_id = None
    job.lease_expires_at = None
    job.error_code = None
    job.safe_error_description = None
    append_job_log(
        db,
        job,
        "INFO",
        f"Authorized retry queued (attempt #{job.retry_count}/{job.max_retries}).",
        workflow_name="RecoverFailedJob",
    )
    db.flush()
    return job


def create_exception(
    db: Session,
    module: str,
    category: str,
    error_code: str,
    safe_description: str,
    related_job_uid: Optional[str] = None,
    severity: str = "MEDIUM",
) -> PlatformException:
    exc = PlatformException(
        exception_uid=f"exc_{uuid.uuid4().hex[:8]}",
        related_job_uid=related_job_uid,
        module=module,
        category=category,
        severity=severity,
        error_code=error_code,
        safe_description=safe_description[:480],
        resolution_status="OPEN",
        resolution_history=[
            {
                "action": "CREATED",
                "timestamp": utcnow().isoformat(),
                "notes": safe_description[:240],
            }
        ],
    )
    db.add(exc)
    db.flush()
    return exc


def compute_robot_effective_status(robot: RpaRobot, offline_after_seconds: int = 90) -> str:
    """Derive actual availability from recent heartbeat timestamp (never fabricated)."""
    hb = _as_utc(robot.last_heartbeat_at)
    if not hb:
        return "OFFLINE"
    age = (utcnow() - hb).total_seconds()
    if age > offline_after_seconds:
        return "OFFLINE"
    return robot.status or "ONLINE"
