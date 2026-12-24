"""
AI Prescription Intelligence, Clinician Verification Workspace,
Verified Medicine Knowledge Engine, AI Medicine Assistant,
Medication Scheduling, Adherence Tracking, Vault Comparison & Notifications.
Prefix: /api/v1
"""

from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Query, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from config import VAULT_PATH
from db import get_db
from db_models import (
    AdherenceRecord,
    AutomationJob,
    DispensingRecord,
    MedicationSchedule,
    MedicineCatalog,
    Notification,
    PatientProfile,
    Prescription,
    PrescriptionDocument,
    PrescriptionExtractionJob,
    PrescriptionMedicine,
    PrescriptionRevision,
    ScheduledDose,
    User,
)
from security import (
    assert_can_access_patient_profile,
    generate_signed_document_token,
    get_current_user,
    get_optional_current_user,
    require_robot_or_admin,
    require_roles,
    upload_rate_limiter,
    verify_signed_document_token,
    write_audit_log,
)
import hmac
from config import ROBOT_API_KEY
from services.medication_scheduler import (
    calculate_adherence_metrics,
    create_and_activate_schedule,
    propose_schedule_candidates,
    trigger_immediate_test_reminder,
    update_medication_schedule_status,
)
from services.medicine_knowledge import (
    answer_medicine_assistant_question,
    get_medicine_guide_for_rx_item,
    lookup_medicine_by_query,
)
from services.pdf_service import generate_prescription_pdf
from services.rpa_queue import enqueue_automation_job
from services.vision_extractor import run_prescription_extraction, store_prescription_document

router = APIRouter(prefix="/api/v1", tags=["Prescriptions, Medicines, Schedules & Adherence"])


class RotateDocRequest(BaseModel):
    rotation_degrees: int


class VerifyMedicineInput(BaseModel):
    id: Optional[int] = None
    medicine_name: str
    generic_name: Optional[str] = None
    strength: Optional[str] = None
    dosage: str
    route: str = "Oral"
    frequency: str
    frequency_abbreviation: Optional[str] = None
    duration_days: Optional[int] = None
    duration_text: Optional[str] = None
    meal_instruction: Optional[str] = "AFTER_MEAL"
    special_instructions: Optional[str] = None
    catalog_medicine_id: Optional[int] = None
    is_verified: bool = True


class VerifyPrescriptionRequest(BaseModel):
    action: str = "APPROVE"  # APPROVE | REJECT
    doctor_name: Optional[str] = None
    clinical_summary: Optional[str] = None
    verification_notes: Optional[str] = None
    medicines: list[VerifyMedicineInput] = Field(default_factory=list)


class ScheduleConfirmRequest(BaseModel):
    prescription_id: int
    prescription_medicine_id: int
    confirmed_times: list[str]
    start_date: date
    end_date: Optional[date] = None
    timezone: str = "Asia/Kolkata"
    frequency_type: str = "DAILY_TIMES"
    weekdays: Optional[list[int]] = None
    is_ongoing: bool = False


class ScheduleStatusUpdateRequest(BaseModel):
    status: str  # ACTIVE | PAUSED | CANCELLED


class DoseActionRequest(BaseModel):
    action: str  # TAKEN | MISSED | SNOOZED
    snooze_minutes: int = 30
    notes: Optional[str] = None


class MedicineAssistantQuery(BaseModel):
    patient_profile_id: int
    question: str
    language: str = "en"


def _serialize_prescription(rx: Prescription, db: Session, language: str = "en") -> dict:
    doc = rx.documents[0] if rx.documents else None
    latest_ext = (
        db.query(PrescriptionExtractionJob)
        .filter(PrescriptionExtractionJob.prescription_id == rx.id)
        .order_by(PrescriptionExtractionJob.created_at.desc())
        .first()
    )
    revs = (
        db.query(PrescriptionRevision)
        .filter(PrescriptionRevision.prescription_id == rx.id)
        .order_by(PrescriptionRevision.version.desc(), PrescriptionRevision.created_at.desc())
        .all()
    )
    active_scheds = (
        db.query(MedicationSchedule)
        .filter(MedicationSchedule.prescription_id == rx.id, MedicationSchedule.status == "ACTIVE")
        .all()
    )
    active_sched_by_med = {s.prescription_medicine_id: s for s in active_scheds}
    signed_tok = generate_signed_document_token(doc.id, expires_seconds=1800) if doc else None

    return {
        "id": rx.id,
        "prescription_uid": rx.prescription_uid,
        "patient_profile_id": rx.patient_profile_id,
        "camp_id": rx.camp_id,
        "source_type": rx.source_type,
        "doctor_name": rx.doctor_name,
        "clinic_or_hospital": rx.clinic_or_hospital,
        "prescription_date": rx.prescription_date.isoformat() if rx.prescription_date else None,
        "follow_up_date": rx.follow_up_date.isoformat() if rx.follow_up_date else None,
        "clinical_summary": rx.clinical_summary,
        "status": rx.status,
        "automation_status": rx.automation_status,
        "verified_by_user_id": rx.verified_by_user_id,
        "verified_at": rx.verified_at.isoformat() if rx.verified_at else None,
        "verification_notes": rx.verification_notes,
        "version": rx.version,
        "is_demo_seed": rx.is_demo_seed,
        "has_active_schedule": len(active_scheds) > 0,
        "active_schedules_count": len(active_scheds),
        "created_at": rx.created_at.isoformat() if rx.created_at else None,
        "document": {
            "id": doc.id,
            "original_filename": doc.original_filename,
            "mime_type": doc.mime_type,
            "file_size_bytes": doc.file_size_bytes,
            "page_count": doc.page_count,
            "rotation_degrees": doc.rotation_degrees,
            "quality_assessment": doc.quality_assessment,
            "signed_url": f"/api/v1/prescriptions/documents/{doc.id}?token={signed_tok}",
        } if doc else None,
        "extraction": {
            "provider_used": latest_ext.provider_used,
            "uncertainty_flags": latest_ext.uncertainty_flags,
            "processing_ms": latest_ext.processing_ms,
            "raw_structured_json": latest_ext.raw_structured_json,
        } if latest_ext else None,
        "medicines": [
            {
                "id": m.id,
                "catalog_medicine_id": m.catalog_medicine_id,
                "medicine_name": m.medicine_name,
                "brand_name": m.brand_name,
                "generic_name": m.generic_name,
                "strength": m.strength,
                "dosage": m.dosage,
                "route": m.route,
                "frequency": m.frequency,
                "frequency_abbreviation": m.frequency_abbreviation,
                "duration_days": m.duration_days,
                "duration_text": m.duration_text,
                "meal_instruction": m.meal_instruction,
                "special_instructions": m.special_instructions,
                "source_text_snippet": m.source_text_snippet,
                "is_prn": m.is_prn,
                "uncertainty_reason": m.uncertainty_reason,
                "requires_verification": m.requires_verification,
                "is_verified": m.is_verified,
                "active_schedule_id": active_sched_by_med[m.id].id if m.id in active_sched_by_med else None,
                "active_schedule_times": active_sched_by_med[m.id].confirmed_times if m.id in active_sched_by_med else None,
                "guide": get_medicine_guide_for_rx_item(db, m, language=language, source_type=rx.source_type),
            }
            for m in rx.medicines
        ],
        "revisions": [
            {
                "version": r.version,
                "action": r.action,
                "notes": r.notes,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in revs
        ],
    }


@router.get("/prescriptions")
def list_prescriptions(
    status: Optional[str] = None,
    patient_profile_id: Optional[int] = None,
    search: Optional[str] = None,
    language: str = "en",
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(Prescription)
    if current_user.role_name == "PATIENT":
        my_ids = [
            p.id
            for p in db.query(PatientProfile)
            .filter((PatientProfile.owner_user_id == current_user.id) | (PatientProfile.guardian_user_id == current_user.id))
            .all()
        ]
        q = q.filter(Prescription.patient_profile_id.in_(my_ids or [-1]))
    elif patient_profile_id:
        q = q.filter(Prescription.patient_profile_id == patient_profile_id)

    if status:
        q = q.filter(Prescription.status == status.upper())
    if search:
        s = f"%{search.strip()}%"
        q = q.filter(
            (Prescription.prescription_uid.ilike(s))
            | (Prescription.doctor_name.ilike(s))
            | (Prescription.clinic_or_hospital.ilike(s))
        )

    rxs = q.order_by(Prescription.created_at.desc()).limit(100).all()
    return [_serialize_prescription(rx, db, language=language) for rx in rxs]


@router.get("/prescriptions/{prescription_id}")
def get_prescription_detail(
    prescription_id: int,
    language: str = "en",
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rx = db.query(Prescription).filter(Prescription.id == prescription_id).first()
    if not rx:
        raise HTTPException(status_code=404, detail="Prescription not found.")
    assert_can_access_patient_profile(db, current_user, rx.patient_profile_id)
    return _serialize_prescription(rx, db, language=language)


@router.post("/prescriptions/upload")
async def upload_prescription(
    file: UploadFile = File(...),
    patient_profile_id: int = Form(...),
    camp_id: Optional[int] = Form(None),
    allow_duplicate_override: bool = Form(False),
    auto_extract_now: bool = Form(True),
    language: str = Form("en"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Step 1–5 of Prescription Processing Pipeline:
    Validate file -> store securely in private vault -> create Prescription & UiPath job ->
    optionally run initial candidate extraction (keeping medical verification separate).
    """
    upload_rate_limiter.check(f"upload:{current_user.id}")
    assert_can_access_patient_profile(db, current_user, patient_profile_id)

    raw_bytes = await file.read()
    try:
        rx, doc, is_dup = store_prescription_document(
            db,
            patient_profile_id=patient_profile_id,
            uploaded_by_user_id=current_user.id,
            file_bytes=raw_bytes,
            filename=file.filename or "prescription.png",
            content_type=file.content_type or "",
            camp_id=camp_id,
            allow_duplicate_override=allow_duplicate_override,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if is_dup:
        is_blurry = bool((doc.quality_assessment or {}).get("is_blurry"))
        reanalyzed = False
        if auto_extract_now and len(rx.medicines) == 0 and not is_blurry:
            rx.status = "PROCESSING"
            rx.automation_status = "PROCESSING"
            run_prescription_extraction(db, rx)
            db.commit()
            db.refresh(rx)
            reanalyzed = len(rx.medicines) > 0
        dup_proposals = []
        try:
            dup_proposals = propose_schedule_candidates(rx)
        except ValueError:
            dup_proposals = []
        dup_msg = (
            f"Identical document already in vault as {rx.prescription_uid}. Re-analyzed and extracted medicines cleanly."
            if reanalyzed
            else f"Identical document already uploaded as {rx.prescription_uid}. Loaded existing parsed medicines, warnings & schedule options."
        )
        return {
            "duplicate_detected": True,
            "message": dup_msg,
            "schedule_proposals": dup_proposals,
            "prescription": _serialize_prescription(rx, db, language=language),
        }

    try:
        job, _ = enqueue_automation_job(
            db,
            job_type="PROCESS_PRESCRIPTION",
            payload={"prescription_id": rx.id, "prescription_uid": rx.prescription_uid, "document_id": doc.id},
            related_entity_type="Prescription",
            related_entity_id=rx.prescription_uid,
            idempotency_key=f"PROCESS_PRESCRIPTION:{rx.id}:{doc.id}",
            priority=1,
        )

        if auto_extract_now:
            rx.status = "PROCESSING"
            rx.automation_status = "PROCESSING"
            run_prescription_extraction(db, rx, automation_job_id=job.id)
            job.status = "COMPLETED"
            job.completed_at = datetime.now(timezone.utc)
            job.result_json = {"prescription_uid": rx.prescription_uid, "medical_status": rx.status}
        else:
            rx.status = "QUEUED"

        write_audit_log(
            db,
            action="PRESCRIPTION_UPLOADED",
            entity_type="Prescription",
            entity_id=rx.prescription_uid,
            user=current_user,
            metadata={"job_uid": job.job_uid, "auto_extract_now": auto_extract_now},
        )
        db.commit()
        db.refresh(rx)
    except HTTPException:
        db.rollback()
        orphan_path = VAULT_PATH / doc.stored_rel_path
        if orphan_path.is_file():
            orphan_path.unlink(missing_ok=True)
        raise
    except Exception as exc:
        db.rollback()
        orphan_path = VAULT_PATH / doc.stored_rel_path
        if orphan_path.is_file():
            orphan_path.unlink(missing_ok=True)
        raise HTTPException(
            status_code=500,
            detail=f"Failed to process uploaded prescription cleanly: {str(exc)[:220]}",
        )
    schedule_proposals = []
    try:
        schedule_proposals = propose_schedule_candidates(rx)
    except ValueError:
        schedule_proposals = []
    return {
        "duplicate_detected": False,
        "job_uid": job.job_uid,
        "schedule_proposals": schedule_proposals,
        "prescription": _serialize_prescription(rx, db, language=language),
    }


@router.get("/prescriptions/documents/{document_id}")
def serve_prescription_document(
    document_id: int,
    token: Optional[str] = Query(None),
    x_robot_key: Optional[str] = Header(default=None, alias="X-Robot-Key"),
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    """Serve private vault document ONLY via expiring signed token, X-Robot-Key, or authorized user."""
    doc = db.query(PrescriptionDocument).filter(PrescriptionDocument.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    rx = db.query(Prescription).filter(Prescription.id == doc.prescription_id).first()

    authorized = False
    if x_robot_key and hmac.compare_digest(x_robot_key, ROBOT_API_KEY):
        authorized = True
    elif token and verify_signed_document_token(token, document_id):
        authorized = True
    elif current_user and rx:
        assert_can_access_patient_profile(db, current_user, rx.patient_profile_id)
        authorized = True

    if not authorized:
        raise HTTPException(status_code=401, detail="Authorized user session or valid signed document token required.")

    file_path = VAULT_PATH / doc.stored_rel_path
    if not file_path.is_file():
        raise HTTPException(status_code=404, detail="Stored file missing from private vault.")
    return FileResponse(path=file_path, media_type=doc.mime_type, filename=doc.original_filename)


@router.patch("/prescriptions/{prescription_id}/rotate")
def rotate_prescription_document(
    prescription_id: int,
    payload: RotateDocRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rx = db.query(Prescription).filter(Prescription.id == prescription_id).first()
    if not rx or not rx.documents:
        raise HTTPException(status_code=404, detail="Document not found.")
    assert_can_access_patient_profile(db, current_user, rx.patient_profile_id)
    doc = rx.documents[0]
    doc.rotation_degrees = payload.rotation_degrees % 360
    db.commit()
    return {"document_id": doc.id, "rotation_degrees": doc.rotation_degrees}


@router.post("/prescriptions/{prescription_id}/extract")
def trigger_or_run_extraction(
    prescription_id: int,
    language: str = "en",
    x_robot_key: Optional[str] = Header(default=None, alias="X-Robot-Key"),
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    rx = db.query(Prescription).filter(Prescription.id == prescription_id).first()
    if not rx:
        raise HTTPException(status_code=404, detail="Prescription not found.")
    is_robot = bool(x_robot_key and hmac.compare_digest(x_robot_key, ROBOT_API_KEY))
    if not is_robot:
        if not current_user:
            raise HTTPException(status_code=401, detail="Authentication or valid X-Robot-Key required.")
        assert_can_access_patient_profile(db, current_user, rx.patient_profile_id)

    ext = run_prescription_extraction(db, rx)
    db.commit()
    return {
        "extraction_job_id": ext.id,
        "provider_used": ext.provider_used,
        "prescription": _serialize_prescription(rx, db, language=language),
    }


@router.delete("/prescriptions/{prescription_id}")
def delete_uploaded_prescription(
    prescription_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Allow authenticated owner (or ADMIN) to delete an uploaded prescription and its stored file cleanly."""
    rx = db.query(Prescription).filter(Prescription.id == prescription_id).first()
    if not rx:
        raise HTTPException(status_code=404, detail="Prescription not found.")
    assert_can_access_patient_profile(db, current_user, rx.patient_profile_id)

    if rx.source_type == "DOCTOR_DIGITAL" and current_user.role_name != "ADMIN":
        raise HTTPException(
            status_code=403,
            detail="Doctor-issued prescriptions are clinical records and cannot be deleted by patients.",
        )

    rx_uid = rx.prescription_uid
    file_paths = [VAULT_PATH / doc.stored_rel_path for doc in (rx.documents or []) if doc.stored_rel_path]

    sched_ids = [
        s.id
        for s in db.query(MedicationSchedule.id).filter(MedicationSchedule.prescription_id == rx.id).all()
    ]
    if sched_ids:
        dose_ids = [
            d.id
            for d in db.query(ScheduledDose.id).filter(ScheduledDose.schedule_id.in_(sched_ids)).all()
        ]
        if dose_ids:
            db.query(Notification).filter(Notification.scheduled_dose_id.in_(dose_ids)).update(
                {"scheduled_dose_id": None}, synchronize_session=False
            )
            db.query(AdherenceRecord).filter(AdherenceRecord.scheduled_dose_id.in_(dose_ids)).delete(
                synchronize_session=False
            )
            db.query(ScheduledDose).filter(ScheduledDose.id.in_(dose_ids)).delete(synchronize_session=False)
        db.query(MedicationSchedule).filter(MedicationSchedule.id.in_(sched_ids)).delete(synchronize_session=False)

    db.query(DispensingRecord).filter(DispensingRecord.prescription_id == rx.id).delete(synchronize_session=False)
    db.query(PrescriptionExtractionJob).filter(PrescriptionExtractionJob.prescription_id == rx.id).delete(
        synchronize_session=False
    )
    db.query(PrescriptionRevision).filter(PrescriptionRevision.prescription_id == rx.id).delete(
        synchronize_session=False
    )
    db.query(AutomationJob).filter(
        AutomationJob.related_entity_id == rx_uid,
        AutomationJob.status.in_(["PENDING", "QUEUED", "RETRYING"]),
    ).update({"status": "CANCELLED"}, synchronize_session=False)

    db.delete(rx)
    write_audit_log(
        db,
        action="PRESCRIPTION_DELETED",
        entity_type="Prescription",
        entity_id=rx_uid,
        user=current_user,
    )
    db.commit()

    for fp in file_paths:
        if fp.is_file():
            try:
                fp.unlink()
            except Exception:
                pass

    return {
        "deleted": True,
        "id": prescription_id,
        "prescription_uid": rx_uid,
        "message": "Uploaded prescription deleted cleanly.",
    }


@router.post("/prescriptions/{prescription_id}/verify")
def verify_or_reject_prescription(
    prescription_id: int,
    payload: VerifyPrescriptionRequest,
    current_user: User = Depends(require_roles("DOCTOR")),
    db: Session = Depends(get_db),
):
    """
    Clinician / Pharmacist Verification Gate:
    Updates corrected medicines, records revision audit trail, and sets VERIFIED or REJECTED.
    Patients CANNOT approve their own AI extractions.
    """
    rx = db.query(Prescription).filter(Prescription.id == prescription_id).first()
    if not rx:
        raise HTTPException(status_code=404, detail="Prescription not found.")

    action = payload.action.upper().strip()
    if action not in ("APPROVE", "REJECT"):
        raise HTTPException(status_code=400, detail="Verification action must be APPROVE or REJECT.")

    if payload.doctor_name:
        rx.doctor_name = payload.doctor_name.strip()
    if payload.clinical_summary:
        rx.clinical_summary = payload.clinical_summary.strip()
    rx.verification_notes = payload.verification_notes
    rx.verified_by_user_id = current_user.id
    rx.verified_at = datetime.now(timezone.utc)
    rx.version += 1

    if action == "REJECT":
        rx.status = "REJECTED"
        db.add(
            PrescriptionRevision(
                prescription_id=rx.id,
                version=rx.version,
                reviewer_user_id=current_user.id,
                action="REJECTED",
                snapshot_json={"notes": payload.verification_notes},
                notes=payload.verification_notes or "Document unreadable or unsafe — re-upload requested.",
            )
        )
        write_audit_log(db, action="PRESCRIPTION_REJECTED", entity_type="Prescription", entity_id=rx.prescription_uid, user=current_user)
        db.commit()
        return _serialize_prescription(rx, db)

    if not payload.medicines:
        raise HTTPException(status_code=400, detail="At least one verified medicine row is required to approve.")

    # Replace medicine rows cleanly with clinician-verified rows
    db.query(PrescriptionMedicine).filter(PrescriptionMedicine.prescription_id == rx.id).delete(synchronize_session=False)
    for item in payload.medicines:
        cat_id = item.catalog_medicine_id
        if not cat_id:
            cat = db.query(MedicineCatalog).filter(MedicineCatalog.brand_name.ilike(f"%{item.medicine_name.split()[0]}%")).first()
            cat_id = cat.id if cat else None
        abbrev = (item.frequency_abbreviation or "").upper().strip() or None
        db.add(
            PrescriptionMedicine(
                prescription_id=rx.id,
                catalog_medicine_id=cat_id,
                medicine_name=item.medicine_name.strip(),
                brand_name=item.medicine_name.strip(),
                generic_name=item.generic_name,
                strength=item.strength,
                dosage=item.dosage,
                route=item.route,
                frequency=item.frequency,
                frequency_abbreviation=abbrev,
                duration_days=item.duration_days,
                duration_text=item.duration_text,
                meal_instruction=item.meal_instruction,
                special_instructions=item.special_instructions,
                is_prn=abbrev in ("SOS", "PRN"),
                requires_verification=False,
                is_verified=True,
                verified_by_user_id=current_user.id,
            )
        )

    rx.status = "VERIFIED"
    db.add(
        PrescriptionRevision(
            prescription_id=rx.id,
            version=rx.version,
            reviewer_user_id=current_user.id,
            action="VERIFIED",
            snapshot_json={"medicines": [m.model_dump() for m in payload.medicines]},
            notes=payload.verification_notes or "Verified by authorized healthcare professional.",
        )
    )
    write_audit_log(db, action="PRESCRIPTION_VERIFIED", entity_type="Prescription", entity_id=rx.prescription_uid, user=current_user)
    db.commit()
    return _serialize_prescription(rx, db)


@router.get("/prescriptions/{prescription_id}/pdf")
def download_prescription_pdf(
    prescription_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rx = db.query(Prescription).filter(Prescription.id == prescription_id).first()
    if not rx:
        raise HTTPException(status_code=404, detail="Prescription not found.")
    profile = assert_can_access_patient_profile(db, current_user, rx.patient_profile_id)
    pdf_bytes = generate_prescription_pdf(
        prescription_uid=rx.prescription_uid,
        patient_name=profile.full_name,
        patient_age=profile.age,
        patient_gender=profile.gender,
        doctor_name=rx.doctor_name or "Attending Physician",
        clinic_name=rx.clinic_or_hospital or "CampPulse Community Clinic",
        rx_date=rx.prescription_date.isoformat() if rx.prescription_date else date.today().isoformat(),
        diagnosis=None,
        clinical_summary=rx.clinical_summary,
        medicines=[
            {
                "medicine_name": m.medicine_name,
                "generic_name": m.generic_name,
                "strength": m.strength,
                "dosage": m.dosage,
                "frequency": m.frequency,
                "duration_days": m.duration_days,
                "duration_text": m.duration_text,
                "meal_instruction": m.meal_instruction,
                "special_instructions": m.special_instructions,
            }
            for m in rx.medicines
        ],
        follow_up_date=rx.follow_up_date.isoformat() if rx.follow_up_date else None,
        verification_status=rx.status,
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{rx.prescription_uid}.pdf"'},
    )


@router.get("/prescriptions/compare/{rx_a_id}/{rx_b_id}")
def compare_prescriptions(
    rx_a_id: int,
    rx_b_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rx_a = db.query(Prescription).filter(Prescription.id == rx_a_id).first()
    rx_b = db.query(Prescription).filter(Prescription.id == rx_b_id).first()
    if not rx_a or not rx_b:
        raise HTTPException(status_code=404, detail="One or both prescriptions not found.")
    assert_can_access_patient_profile(db, current_user, rx_a.patient_profile_id)
    assert_can_access_patient_profile(db, current_user, rx_b.patient_profile_id)

    meds_a = {(m.medicine_name or "").lower(): m for m in rx_a.medicines}
    meds_b = {(m.medicine_name or "").lower(): m for m in rx_b.medicines}

    added = [meds_b[k].medicine_name for k in meds_b if k not in meds_a]
    removed = [meds_a[k].medicine_name for k in meds_a if k not in meds_b]
    changed = []
    for k in meds_a:
        if k in meds_b:
            ma, mb = meds_a[k], meds_b[k]
            if (ma.dosage != mb.dosage) or (ma.frequency != mb.frequency) or (ma.strength != mb.strength):
                changed.append(
                    {
                        "medicine": mb.medicine_name,
                        "previous": f"{ma.strength or ''} | {ma.dosage or ''} | {ma.frequency or ''}",
                        "current": f"{mb.strength or ''} | {mb.dosage or ''} | {mb.frequency or ''}",
                    }
                )
    return {
        "prescription_a": rx_a.prescription_uid,
        "prescription_b": rx_b.prescription_uid,
        "added_medicines": added,
        "removed_medicines": removed,
        "modified_instructions": changed,
        "disclaimer": "Informational comparison only. Never alter medications without consulting your prescribing clinician.",
    }


# ==============================================================================
# Medicine Knowledge Engine & Contextual AI Medicine Assistant
# ==============================================================================


@router.get("/medicines/lookup")
def lookup_medicines(q: str = "", language: str = "en", db: Session = Depends(get_db)):
    cards = lookup_medicine_by_query(db, q=q, language=language)
    return {"query": q, "count": len(cards), "medicines": cards}


@router.post("/medicines/assistant")
def query_medicine_assistant(
    payload: MedicineAssistantQuery,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    assert_can_access_patient_profile(db, current_user, payload.patient_profile_id)
    return answer_medicine_assistant_question(
        db,
        patient_profile_id=payload.patient_profile_id,
        question=payload.question,
        language=payload.language,
    )


# ==============================================================================
# Medication Scheduling, Persistent Reminders & Adherence Dashboard
# ==============================================================================


@router.get("/medication-schedules/proposals/{prescription_id}")
def get_schedule_proposals(
    prescription_id: int,
    language: str = "en",
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rx = db.query(Prescription).filter(Prescription.id == prescription_id).first()
    if not rx:
        raise HTTPException(status_code=404, detail="Prescription not found.")
    assert_can_access_patient_profile(db, current_user, rx.patient_profile_id)
    try:
        proposals = propose_schedule_candidates(rx)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    med_by_id = {m.id: m for m in (rx.medicines or [])}
    enriched = [
        {
            **p,
            "guide": (
                get_medicine_guide_for_rx_item(db, med_by_id[p["prescription_medicine_id"]], language=language, source_type=rx.source_type)
                if p.get("prescription_medicine_id") in med_by_id
                else None
            ),
        }
        for p in proposals
    ]
    return {"prescription_id": rx.id, "prescription_uid": rx.prescription_uid, "proposals": enriched}


@router.post("/medication-schedules/confirm")
def confirm_medication_schedule(
    payload: ScheduleConfirmRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rx = db.query(Prescription).filter(Prescription.id == payload.prescription_id).first()
    if not rx:
        raise HTTPException(status_code=404, detail="Prescription not found.")
    assert_can_access_patient_profile(db, current_user, rx.patient_profile_id)

    try:
        sched = create_and_activate_schedule(
            db,
            prescription_id=payload.prescription_id,
            prescription_medicine_id=payload.prescription_medicine_id,
            confirmed_times=payload.confirmed_times,
            start_date_val=payload.start_date,
            end_date_val=payload.end_date,
            timezone_name=payload.timezone,
            frequency_type=payload.frequency_type,
            weekdays=payload.weekdays,
            is_ongoing=payload.is_ongoing,
        )
        write_audit_log(
            db,
            action="SCHEDULE_ACTIVATED",
            entity_type="MedicationSchedule",
            entity_id=str(sched.id),
            user=current_user,
        )
        db.commit()
        return {
            "schedule_id": sched.id,
            "medicine_display_name": sched.medicine_display_name,
            "confirmed_times": sched.confirmed_times,
            "status": sched.status,
            "is_as_needed": sched.is_as_needed,
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/medication-schedules")
def list_medication_schedules(
    patient_profile_id: Optional[int] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(MedicationSchedule)
    if patient_profile_id:
        assert_can_access_patient_profile(db, current_user, patient_profile_id)
        q = q.filter(MedicationSchedule.patient_profile_id == patient_profile_id)
    elif current_user.role_name == "PATIENT":
        my_ids = [
            p.id
            for p in db.query(PatientProfile)
            .filter((PatientProfile.owner_user_id == current_user.id) | (PatientProfile.guardian_user_id == current_user.id))
            .all()
        ]
        q = q.filter(MedicationSchedule.patient_profile_id.in_(my_ids or [-1]))

    schedules = q.order_by(MedicationSchedule.created_at.desc()).all()
    return [
        {
            "id": s.id,
            "patient_profile_id": s.patient_profile_id,
            "prescription_id": s.prescription_id,
            "medicine_display_name": s.medicine_display_name,
            "verified_dosage": s.verified_dosage,
            "frequency_label": s.frequency_label,
            "frequency_type": s.frequency_type,
            "confirmed_times": s.confirmed_times,
            "meal_instruction": s.meal_instruction,
            "is_as_needed": s.is_as_needed,
            "start_date": s.start_date.isoformat(),
            "end_date": s.end_date.isoformat() if s.end_date else None,
            "timezone": s.timezone,
            "status": s.status,
            "revision_number": s.revision_number,
        }
        for s in schedules
    ]


@router.patch("/medication-schedules/{schedule_id}/status")
def patch_medication_schedule_status(
    schedule_id: int,
    payload: ScheduleStatusUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sched = db.query(MedicationSchedule).filter(MedicationSchedule.id == schedule_id).first()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found.")
    assert_can_access_patient_profile(db, current_user, sched.patient_profile_id)
    try:
        updated = update_medication_schedule_status(db, sched, payload.status)
        write_audit_log(
            db,
            action=f"SCHEDULE_{updated.status}",
            entity_type="MedicationSchedule",
            entity_id=str(updated.id),
            user=current_user,
        )
        db.commit()
        return {"id": updated.id, "status": updated.status}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/medication-schedules/{schedule_id}/test-reminder")
def dispatch_test_reminder(
    schedule_id: int,
    channel: str = "LOCAL_TEST_ADAPTER",
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sched = db.query(MedicationSchedule).filter(MedicationSchedule.id == schedule_id).first()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found.")
    assert_can_access_patient_profile(db, current_user, sched.patient_profile_id)

    notif = trigger_immediate_test_reminder(db, schedule_id=schedule_id, user=current_user, channel=channel)
    return {
        "notification_id": notif.id,
        "idempotency_key": notif.idempotency_key,
        "channel": notif.channel,
        "status": notif.status,
        "delivered_confirmed": notif.delivered_confirmed,
        "provider_message": notif.provider_message,
        "title": notif.title,
        "body": notif.body,
    }


@router.get("/adherence/dashboard/{patient_profile_id}")
def get_adherence_dashboard(
    patient_profile_id: int,
    days: int = 30,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    assert_can_access_patient_profile(db, current_user, patient_profile_id)
    return calculate_adherence_metrics(db, patient_profile_id=patient_profile_id, days=days)


@router.post("/adherence/doses/{dose_id}/action")
def record_dose_action(
    dose_id: int,
    payload: DoseActionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    dose = db.query(ScheduledDose).filter(ScheduledDose.id == dose_id).first()
    if not dose:
        raise HTTPException(status_code=404, detail="Scheduled dose not found.")
    assert_can_access_patient_profile(db, current_user, dose.patient_profile_id)

    action = payload.action.upper().strip()
    if action not in ("TAKEN", "MISSED", "SNOOZED"):
        raise HTTPException(status_code=400, detail="Action must be TAKEN, MISSED, or SNOOZED.")

    now = datetime.now(timezone.utc)
    verification_type = "CLINICIAN_VERIFIED" if current_user.role_name == "DOCTOR" else "PATIENT_REPORTED"

    dose.status = action
    dose.action_taken_at = now
    dose.reported_source = verification_type
    if action == "SNOOZED":
        dose.snoozed_until_utc = now + timedelta(minutes=max(5, min(120, payload.snooze_minutes)))

    db.add(
        AdherenceRecord(
            scheduled_dose_id=dose.id,
            patient_profile_id=dose.patient_profile_id,
            recorded_by_user_id=current_user.id,
            action=action,
            verification_type=verification_type,
            notes=payload.notes,
        )
    )
    write_audit_log(db, action=f"DOSE_{action}", entity_type="ScheduledDose", entity_id=str(dose.id), user=current_user)
    db.commit()
    return {
        "dose_id": dose.id,
        "status": dose.status,
        "reported_source": dose.reported_source,
        "action_taken_at": dose.action_taken_at.isoformat(),
    }


@router.get("/notifications")
def list_user_notifications(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    items = (
        db.query(Notification)
        .filter(Notification.user_id == current_user.id)
        .order_by(Notification.created_at.desc())
        .limit(60)
        .all()
    )
    return [
        {
            "id": n.id,
            "channel": n.channel,
            "category": n.category,
            "title": n.title,
            "body": n.body,
            "is_read": n.is_read,
            "status": n.status,
            "delivered_confirmed": n.delivered_confirmed,
            "dispatched_by": n.dispatched_by,
            "provider_message": n.provider_message,
            "created_at": n.created_at.isoformat() if n.created_at else None,
        }
        for n in items
    ]


@router.patch("/notifications/read-all")
def mark_all_notifications_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    updated = (
        db.query(Notification)
        .filter(Notification.user_id == current_user.id, Notification.is_read.is_(False))
        .update({"is_read": True}, synchronize_session=False)
    )
    db.commit()
    return {"updated": int(updated or 0), "all_read": True}


@router.patch("/notifications/{notification_id}/read")
def mark_notification_read(
    notification_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    n = db.query(Notification).filter(Notification.id == notification_id, Notification.user_id == current_user.id).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found.")
    n.is_read = True
    db.commit()
    return {"id": n.id, "is_read": True}
