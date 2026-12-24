"""
Patient & Family Profiles, Doctor Consultation Portal, Follow-Ups,
and Transactional Pharmacy Inventory & Dispensing Endpoints.
Prefix: /api/v1
"""

import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from db import get_db
from db_models import (
    ConsentRecord,
    Consultation,
    DispensingRecord,
    FamilyPermission,
    FollowUpAppointment,
    InventoryBatch,
    InventoryTransaction,
    MedicineCatalog,
    Notification,
    PatientProfile,
    Prescription,
    PrescriptionMedicine,
    PrescriptionRevision,
    QueueToken,
    Registration,
    User,
)
from security import assert_can_access_patient_profile, get_current_user, require_roles, write_audit_log
from services.camp_lifecycle import resolve_or_create_patient_profile_for_registration
from services.email_service import dispatch_user_email_notification
from services.medication_scheduler import propose_schedule_candidates
from services.vision_extractor import _match_catalog_medicine

router = APIRouter(prefix="/api/v1", tags=["Patients, Consultations, Follow-Ups & Pharmacy"])


class FamilyProfileCreateRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    age: Optional[int] = Field(None, ge=0, le=120)
    gender: Optional[str] = None
    mobile_number: str = Field(..., min_length=10, max_length=20)
    address: Optional[str] = None
    relationship_to_owner: str = "DEPENDENT"  # PARENT, CHILD, SPOUSE, DEPENDENT
    blood_group: Optional[str] = None
    allergies: Optional[str] = None
    consent_granted: bool = True


class ConsentToggleRequest(BaseModel):
    consent_granted: bool


class ConsultationMedicineInput(BaseModel):
    catalog_medicine_id: Optional[int] = None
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


class ConsultationCreateRequest(BaseModel):
    camp_id: Optional[int] = None
    registration_id: Optional[int] = None
    queue_token_id: Optional[int] = None
    patient_profile_id: int
    chief_complaint: Optional[str] = None
    vitals: Optional[dict] = None
    observations: Optional[str] = None
    clinical_notes: Optional[str] = None
    diagnosis: Optional[str] = None
    recommended_tests: list[str] = Field(default_factory=list)
    follow_up_date: Optional[date] = None
    medicines: list[ConsultationMedicineInput] = Field(default_factory=list)


class InventoryBatchCreateRequest(BaseModel):
    medicine_id: int
    camp_id: Optional[int] = None
    batch_number: str
    supplier: Optional[str] = None
    quantity_available: int = Field(..., ge=0)
    reorder_threshold: int = Field(25, ge=0)
    expiry_date: date


class DispenseRequest(BaseModel):
    prescription_id: int
    prescription_medicine_id: int
    batch_id: int
    quantity_dispensed: int = Field(..., ge=1)


# ==============================================================================
# Patient & Family Care Profiles (With Strict Isolation & Consent)
# ==============================================================================


@router.get("/patients")
def list_authorized_patients(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if current_user.role_name in ("ADMIN", "DOCTOR"):
        profiles = db.query(PatientProfile).order_by(PatientProfile.id.asc()).limit(250).all()
    else:
        shared_ids = [
            fp.patient_profile_id
            for fp in db.query(FamilyPermission)
            .filter(
                FamilyPermission.caregiver_user_id == current_user.id,
                FamilyPermission.consent_granted.is_(True),
                FamilyPermission.revoked_at.is_(None),
            )
            .all()
        ]
        profiles = (
            db.query(PatientProfile)
            .filter(
                (PatientProfile.owner_user_id == current_user.id)
                | (PatientProfile.guardian_user_id == current_user.id)
                | (PatientProfile.id.in_(shared_ids or [-1]))
            )
            .order_by(PatientProfile.id.asc())
            .all()
        )
    return [
        {
            "id": p.id,
            "patient_uid": p.patient_uid,
            "full_name": p.full_name,
            "age": p.age,
            "gender": p.gender,
            "mobile_number": p.mobile_number,
            "address": p.address,
            "relationship_to_owner": p.relationship_to_owner,
            "blood_group": p.blood_group,
            "allergies": p.allergies,
            "preferred_language": p.preferred_language,
            "is_demo_seed": p.is_demo_seed,
        }
        for p in profiles
    ]


@router.get("/patients/{patient_profile_id}")
def get_patient_profile_detail(
    patient_profile_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = assert_can_access_patient_profile(db, current_user, patient_profile_id)
    consultations = (
        db.query(Consultation)
        .filter(Consultation.patient_profile_id == profile.id)
        .order_by(Consultation.created_at.desc())
        .all()
    )
    return {
        "id": profile.id,
        "patient_uid": profile.patient_uid,
        "full_name": profile.full_name,
        "age": profile.age,
        "gender": profile.gender,
        "mobile_number": profile.mobile_number,
        "address": profile.address,
        "relationship_to_owner": profile.relationship_to_owner,
        "blood_group": profile.blood_group,
        "allergies": profile.allergies,
        "consultations": [
            {
                "id": c.id,
                "diagnosis": c.diagnosis,
                "observations": c.observations,
                "clinical_notes": c.clinical_notes,
                "vitals": c.vitals_json,
                "recommended_tests": c.recommended_tests,
                "follow_up_date": c.follow_up_date.isoformat() if c.follow_up_date else None,
                "created_at": c.created_at.isoformat() if c.created_at else None,
            }
            for c in consultations
        ],
    }


@router.post("/patients/family")
def create_family_profile(
    payload: FamilyProfileCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not payload.consent_granted:
        raise HTTPException(status_code=400, detail="Explicit guardian/member consent must be recorded.")

    rel = payload.relationship_to_owner.upper().strip()
    if rel not in ("PARENT", "CHILD", "SPOUSE", "DEPENDENT"):
        rel = "DEPENDENT"

    profile = PatientProfile(
        patient_uid=f"PAT-FAM-{uuid.uuid4().hex[:6].upper()}",
        owner_user_id=current_user.id,
        guardian_user_id=current_user.id,
        full_name=payload.full_name.strip(),
        age=payload.age,
        gender=payload.gender,
        mobile_number=payload.mobile_number.strip(),
        address=payload.address,
        relationship_to_owner=rel,
        blood_group=payload.blood_group,
        allergies=payload.allergies,
        preferred_language=current_user.preferred_language,
    )
    db.add(profile)
    db.flush()

    db.add(
        FamilyPermission(
            patient_profile_id=profile.id,
            caregiver_user_id=current_user.id,
            relationship_label=rel,
            can_view_prescriptions=True,
            can_manage_reminders=True,
            can_receive_alerts=True,
            consent_granted=True,
        )
    )
    db.add(
        ConsentRecord(
            user_id=current_user.id,
            patient_profile_id=profile.id,
            consent_type="FAMILY_PROFILE_MANAGEMENT",
            granted=True,
            consent_text=f"Caregiver consent recorded for {rel} profile {profile.full_name}.",
        )
    )
    write_audit_log(db, action="FAMILY_PROFILE_CREATED", entity_type="PatientProfile", entity_id=profile.patient_uid, user=current_user)
    db.commit()
    return {"id": profile.id, "patient_uid": profile.patient_uid, "full_name": profile.full_name, "relationship": rel}


@router.patch("/patients/{patient_profile_id}/family-consent")
def update_family_consent(
    patient_profile_id: int,
    payload: ConsentToggleRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = assert_can_access_patient_profile(db, current_user, patient_profile_id)
    perms = (
        db.query(FamilyPermission)
        .filter(
            FamilyPermission.patient_profile_id == profile.id,
            FamilyPermission.caregiver_user_id == current_user.id,
        )
        .all()
    )
    now = datetime.now(timezone.utc)
    for fp in perms:
        fp.consent_granted = payload.consent_granted
        fp.revoked_at = None if payload.consent_granted else now
    write_audit_log(
        db,
        action="FAMILY_CONSENT_UPDATED",
        entity_type="PatientProfile",
        entity_id=profile.patient_uid,
        user=current_user,
        metadata={"consent_granted": payload.consent_granted},
    )
    db.commit()
    return {"patient_profile_id": profile.id, "consent_granted": payload.consent_granted}


# ==============================================================================
# Doctor Consultation & Digital Prescription Builder
# ==============================================================================


@router.get("/consultations")
def list_consultations(
    patient_profile_id: Optional[int] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(Consultation)
    if current_user.role_name == "PATIENT":
        my_ids = [
            p.id
            for p in db.query(PatientProfile)
            .filter((PatientProfile.owner_user_id == current_user.id) | (PatientProfile.guardian_user_id == current_user.id))
            .all()
        ]
        q = q.filter(Consultation.patient_profile_id.in_(my_ids or [-1]))
    elif patient_profile_id:
        q = q.filter(Consultation.patient_profile_id == patient_profile_id)

    items = q.order_by(Consultation.created_at.desc()).limit(100).all()
    profiles = {p.id: p.full_name for p in db.query(PatientProfile).all()}
    doctors = {u.id: u.full_name for u in db.query(User).filter(User.role_name == "DOCTOR").all()}
    return [
        {
            "id": c.id,
            "camp_id": c.camp_id,
            "patient_profile_id": c.patient_profile_id,
            "patient_name": profiles.get(c.patient_profile_id, "Patient"),
            "doctor_name": doctors.get(c.doctor_user_id, "Camp Doctor"),
            "chief_complaint": c.chief_complaint,
            "vitals": c.vitals_json,
            "observations": c.observations,
            "clinical_notes": c.clinical_notes,
            "diagnosis": c.diagnosis,
            "recommended_tests": c.recommended_tests,
            "follow_up_date": c.follow_up_date.isoformat() if c.follow_up_date else None,
            "status": c.status,
            "created_at": c.created_at.isoformat() if c.created_at else None,
        }
        for c in items
    ]


@router.post("/consultations")
def create_consultation(
    payload: ConsultationCreateRequest,
    current_user: User = Depends(require_roles("DOCTOR")),
    db: Session = Depends(get_db),
):
    profile = db.query(PatientProfile).filter(PatientProfile.id == payload.patient_profile_id).first()
    if not profile:
        raise HTTPException(status_code=404, detail="Patient profile not found.")

    linked_reg = None
    if payload.registration_id:
        linked_reg = db.query(Registration).filter(Registration.id == payload.registration_id).first()
    elif payload.queue_token_id:
        qt_lookup = db.query(QueueToken).filter(QueueToken.id == payload.queue_token_id).first()
        if qt_lookup and qt_lookup.registration_id:
            linked_reg = db.query(Registration).filter(Registration.id == qt_lookup.registration_id).first()

    if linked_reg and linked_reg.patient_profile_id == profile.id:
        reg_name_key = " ".join((linked_reg.full_name or "").strip().split()).lower()
        prof_name_key = " ".join((profile.full_name or "").strip().split()).lower()
        if reg_name_key and prof_name_key and reg_name_key != prof_name_key:
            owner_uid = linked_reg.user_id or profile.owner_user_id
            owner_user = db.query(User).filter(User.id == owner_uid).first() if owner_uid else None
            profile = resolve_or_create_patient_profile_for_registration(
                db,
                current_user=owner_user,
                full_name=linked_reg.full_name,
                age=linked_reg.age,
                gender=linked_reg.gender,
                mobile_number=linked_reg.mobile_number,
                address=linked_reg.address,
            )
            linked_reg.patient_profile_id = profile.id
            if payload.queue_token_id:
                qt_fix = db.query(QueueToken).filter(QueueToken.id == payload.queue_token_id).first()
                if qt_fix:
                    qt_fix.patient_profile_id = profile.id

    consult = Consultation(
        camp_id=payload.camp_id,
        registration_id=payload.registration_id,
        patient_profile_id=profile.id,
        doctor_user_id=current_user.id,
        chief_complaint=payload.chief_complaint,
        vitals_json=payload.vitals,
        observations=payload.observations,
        clinical_notes=payload.clinical_notes,
        diagnosis=payload.diagnosis,
        recommended_tests=payload.recommended_tests,
        follow_up_date=payload.follow_up_date,
        status="COMPLETED",
        is_demo_seed=False,
    )
    db.add(consult)
    db.flush()

    created_rx = None
    if payload.medicines:
        rx_uid = f"RX-{uuid.uuid4().hex[:8].upper()}"
        created_rx = Prescription(
            prescription_uid=rx_uid,
            patient_profile_id=profile.id,
            consultation_id=consult.id,
            camp_id=payload.camp_id,
            source_type="DOCTOR_DIGITAL",
            doctor_name=current_user.full_name,
            clinic_or_hospital="CampPulse Digital Consultation Clinic",
            prescription_date=date.today(),
            follow_up_date=payload.follow_up_date,
            clinical_summary=payload.clinical_notes or payload.diagnosis,
            status="VERIFIED",
            automation_status="NOT_REQUIRED",
            verified_by_user_id=current_user.id,
            verified_at=datetime.now(timezone.utc),
            verification_notes="Clinician-authored digital prescription.",
        )
        db.add(created_rx)
        db.flush()

        for m in payload.medicines:
            cat_id = m.catalog_medicine_id
            if not cat_id:
                cat = _match_catalog_medicine(db, m.medicine_name, m.generic_name, m.strength)
                cat_id = cat.id if cat else None
            abbrev = (m.frequency_abbreviation or "").upper().strip() or None
            db.add(
                PrescriptionMedicine(
                    prescription_id=created_rx.id,
                    catalog_medicine_id=cat_id,
                    medicine_name=m.medicine_name,
                    brand_name=m.medicine_name,
                    generic_name=m.generic_name or (cat.generic_name if cat and not m.generic_name else None),
                    strength=m.strength,
                    dosage=m.dosage,
                    route=m.route,
                    frequency=m.frequency,
                    frequency_abbreviation=abbrev,
                    duration_days=m.duration_days,
                    duration_text=m.duration_text,
                    meal_instruction=m.meal_instruction,
                    special_instructions=m.special_instructions,
                    is_prn=abbrev in ("SOS", "PRN"),
                    is_verified=True,
                    requires_verification=False,
                    verified_by_user_id=current_user.id,
                )
            )
        db.add(
            PrescriptionRevision(
                prescription_id=created_rx.id,
                version=1,
                reviewer_user_id=current_user.id,
                action="VERIFIED",
                snapshot_json={"doctor": current_user.full_name, "medicines_count": len(payload.medicines)},
                notes="Created digitally during doctor consultation.",
            )
        )
        db.flush()
        if profile.owner_user_id:
            rx_title = f"New Prescription from {current_user.full_name} ({created_rx.prescription_uid})"
            rx_body = (
                f"{len(payload.medicines)} medicine(s) prescribed for {profile.full_name}. "
                "Open Prescriptions or Medication Schedule in your portal to review usage, warnings, and set reminders."
            )
            db.add(
                Notification(
                    user_id=profile.owner_user_id,
                    patient_profile_id=profile.id,
                    channel="IN_APP",
                    category="PRESCRIPTION_READY",
                    idempotency_key=f"doctor_rx:{created_rx.id}:{profile.id}",
                    title=rx_title,
                    body=rx_body,
                    status="SENT",
                    dispatched_by="DOCTOR_PORTAL",
                    provider_message="Published immediately to patient portal.",
                    sent_at=datetime.now(timezone.utc),
                )
            )
            owner_user = db.query(User).filter(User.id == profile.owner_user_id).first()
            med_summary = "\n".join(
                f"- {m.medicine_name}{f' ({m.strength})' if m.strength else ''}: {m.dosage}, {m.frequency}, {m.duration_days} day(s)"
                for m in payload.medicines
            )
            fu_note = f"\nRecommended Follow-Up Date: {payload.follow_up_date.isoformat()}" if payload.follow_up_date else ""
            hide_rx_email = bool((owner_user.notification_preferences or {}).get("lock_screen_hide_medicine", False)) if owner_user else False
            email_text = (
                f"Hello {profile.full_name},\n\n{rx_body}{fu_note}"
                if hide_rx_email
                else f"Hello {profile.full_name},\n\n{current_user.full_name} has issued digital prescription {created_rx.prescription_uid}.\n\nPrescribed Medicines:\n{med_summary}{fu_note}\n\nOpen CampPulse AI to view medicine usage guides and set daily medication reminders."
            )
            dispatch_user_email_notification(
                db,
                user=owner_user,
                category="PRESCRIPTION_READY",
                title=rx_title,
                text_body=email_text,
                patient_profile_id=profile.id,
                dispatched_by="DOCTOR_PORTAL",
                idempotency_key=f"doctor_rx_email:{created_rx.id}:{profile.id}",
            )

    if payload.follow_up_date:
        db.add(
            FollowUpAppointment(
                patient_profile_id=profile.id,
                camp_id=payload.camp_id,
                doctor_user_id=current_user.id,
                reason=payload.diagnosis or "Doctor recommended follow-up visit",
                recommended_tests=payload.recommended_tests,
                due_date=payload.follow_up_date,
                status="SCHEDULED",
            )
        )

    now_utc = datetime.now(timezone.utc)
    qt = None
    if payload.queue_token_id:
        qt = db.query(QueueToken).filter(QueueToken.id == payload.queue_token_id).first()
    elif payload.registration_id:
        qt = (
            db.query(QueueToken)
            .filter(
                QueueToken.registration_id == payload.registration_id,
                QueueToken.status.notin_(["COMPLETED", "CANCELLED"]),
            )
            .order_by(QueueToken.id.desc())
            .first()
        )
    if qt:
        qt.status = "COMPLETED"
        qt.completed_at = now_utc
        reg_done = db.query(Registration).filter(Registration.id == qt.registration_id).first()
        if reg_done and reg_done.status in ("REGISTERED", "CHECKED_IN"):
            reg_done.status = "COMPLETED"
    elif payload.registration_id:
        reg_done = db.query(Registration).filter(Registration.id == payload.registration_id).first()
        if reg_done and reg_done.status in ("REGISTERED", "CHECKED_IN"):
            reg_done.status = "COMPLETED"

    write_audit_log(
        db,
        action="CONSULTATION_RECORDED",
        entity_type="Consultation",
        entity_id=str(consult.id),
        user=current_user,
        metadata={"prescription_uid": created_rx.prescription_uid if created_rx else None},
    )
    db.commit()

    proposals = []
    if created_rx:
        try:
            proposals = propose_schedule_candidates(created_rx)
        except ValueError:
            proposals = []

    return {
        "consultation_id": consult.id,
        "patient_profile_id": profile.id,
        "patient_name": profile.full_name,
        "prescription_id": created_rx.id if created_rx else None,
        "prescription_uid": created_rx.prescription_uid if created_rx else None,
        "schedule_proposals": proposals,
        "queue_status": qt.status if qt else "COMPLETED",
        "status": "COMPLETED",
    }


@router.get("/follow-ups")
def list_follow_ups(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    q = db.query(FollowUpAppointment)
    if current_user.role_name == "PATIENT":
        my_ids = [
            p.id
            for p in db.query(PatientProfile)
            .filter((PatientProfile.owner_user_id == current_user.id) | (PatientProfile.guardian_user_id == current_user.id))
            .all()
        ]
        q = q.filter(FollowUpAppointment.patient_profile_id.in_(my_ids or [-1]))
    items = q.order_by(FollowUpAppointment.due_date.asc()).all()
    profiles = {p.id: p.full_name for p in db.query(PatientProfile).all()}
    return [
        {
            "id": f.id,
            "patient_profile_id": f.patient_profile_id,
            "patient_name": profiles.get(f.patient_profile_id, "Patient"),
            "reason": f.reason,
            "recommended_tests": f.recommended_tests,
            "due_date": f.due_date.isoformat(),
            "status": f.status,
        }
        for f in items
    ]


# ==============================================================================
# Pharmacy Inventory, Alerts & Transactional Dispensing
# ==============================================================================


@router.get("/pharmacy/inventory")
def get_pharmacy_inventory(
    current_user: User = Depends(require_roles("DOCTOR", "ADMIN")),
    db: Session = Depends(get_db),
):
    today = date.today()
    soon_cutoff = today + timedelta(days=45)
    meds_map = {m.id: m for m in db.query(MedicineCatalog).all()}
    batches = db.query(InventoryBatch).order_by(InventoryBatch.expiry_date.asc()).all()

    items = []
    low_stock_alerts = []
    expiry_alerts = []

    for b in batches:
        med = meds_map.get(b.medicine_id)
        is_low = b.quantity_available <= b.reorder_threshold
        is_expiring = b.expiry_date <= soon_cutoff
        is_expired = b.expiry_date < today

        entry = {
            "batch_id": b.id,
            "medicine_id": b.medicine_id,
            "brand_name": med.brand_name if med else "Unknown",
            "generic_name": med.generic_name if med else "Unknown",
            "strength": med.strength if med else "",
            "camp_id": b.camp_id,
            "batch_number": b.batch_number,
            "supplier": b.supplier,
            "quantity_available": b.quantity_available,
            "reorder_threshold": b.reorder_threshold,
            "expiry_date": b.expiry_date.isoformat(),
            "low_stock": is_low,
            "expiring_soon": is_expiring,
            "expired": is_expired,
            "is_demo_seed": b.is_demo_seed,
        }
        items.append(entry)
        if is_low:
            low_stock_alerts.append(entry)
        if is_expiring:
            expiry_alerts.append(entry)

    return {
        "batches": items,
        "low_stock_alerts": low_stock_alerts,
        "expiry_alerts": expiry_alerts,
    }


@router.post("/pharmacy/batches")
def add_inventory_batch(
    payload: InventoryBatchCreateRequest,
    current_user: User = Depends(require_roles("DOCTOR", "ADMIN")),
    db: Session = Depends(get_db),
):
    med = db.query(MedicineCatalog).filter(MedicineCatalog.id == payload.medicine_id).first()
    if not med:
        raise HTTPException(status_code=404, detail="Catalog medicine not found.")

    batch = InventoryBatch(
        medicine_id=payload.medicine_id,
        camp_id=payload.camp_id,
        batch_number=payload.batch_number.strip(),
        supplier=payload.supplier,
        quantity_available=payload.quantity_available,
        reorder_threshold=payload.reorder_threshold,
        expiry_date=payload.expiry_date,
        is_demo_seed=False,
    )
    db.add(batch)
    db.flush()
    db.add(
        InventoryTransaction(
            batch_id=batch.id,
            medicine_id=med.id,
            tx_type="STOCK_IN",
            quantity_delta=payload.quantity_available,
            reference_id=payload.batch_number,
            performed_by_user_id=current_user.id,
            notes="New pharmacy stock batch received",
        )
    )
    write_audit_log(db, action="PHARMACY_STOCK_ADDED", entity_type="InventoryBatch", entity_id=batch.batch_number, user=current_user)
    db.commit()
    return {"batch_id": batch.id, "batch_number": batch.batch_number, "quantity_available": batch.quantity_available}


@router.post("/pharmacy/dispense")
def dispense_medicine(
    payload: DispenseRequest,
    current_user: User = Depends(require_roles("DOCTOR")),
    db: Session = Depends(get_db),
):
    """
    Transactional stock dispensing:
    - Requires verified prescription medicine.
    - Prevents dispensing expired batches or different medicine (never substitutes).
    - Atomically prevents negative inventory.
    """
    rx = db.query(Prescription).filter(Prescription.id == payload.prescription_id).first()
    if not rx or rx.status not in ("VERIFIED", "SCHEDULE_PENDING", "SCHEDULE_ACTIVE", "COMPLETED"):
        raise HTTPException(status_code=400, detail="Cannot dispense from an unverified prescription.")

    rx_med = (
        db.query(PrescriptionMedicine)
        .filter(PrescriptionMedicine.id == payload.prescription_medicine_id, PrescriptionMedicine.prescription_id == rx.id)
        .first()
    )
    if not rx_med or not rx_med.is_verified:
        raise HTTPException(status_code=400, detail="Prescribed medicine item is not medically verified.")

    batch = db.query(InventoryBatch).filter(InventoryBatch.id == payload.batch_id).first()
    if not batch:
        raise HTTPException(status_code=404, detail="Inventory batch not found.")
    if batch.expiry_date < date.today():
        raise HTTPException(status_code=400, detail="Safety block: Cannot dispense from an expired medicine batch.")

    # Prevent unauthorized automatic substitution
    if rx_med.catalog_medicine_id and rx_med.catalog_medicine_id != batch.medicine_id:
        raise HTTPException(
            status_code=400,
            detail="Safety block: Selected batch medicine does not match the prescribed medicine. Automatic substitution is forbidden.",
        )

    updated = (
        db.query(InventoryBatch)
        .filter(InventoryBatch.id == batch.id, InventoryBatch.quantity_available >= payload.quantity_dispensed)
        .update(
            {"quantity_available": InventoryBatch.quantity_available - payload.quantity_dispensed},
            synchronize_session=False,
        )
    )
    if updated != 1:
        raise HTTPException(status_code=409, detail="Insufficient stock in selected batch (negative inventory blocked).")

    db.expire(batch)
    disp = DispensingRecord(
        prescription_id=rx.id,
        prescription_medicine_id=rx_med.id,
        batch_id=batch.id,
        patient_profile_id=rx.patient_profile_id,
        dispensed_by_user_id=current_user.id,
        quantity_dispensed=payload.quantity_dispensed,
    )
    db.add(disp)
    db.add(
        InventoryTransaction(
            batch_id=batch.id,
            medicine_id=batch.medicine_id,
            tx_type="DISPENSE",
            quantity_delta=-payload.quantity_dispensed,
            reference_id=rx.prescription_uid,
            performed_by_user_id=current_user.id,
            notes=f"Dispensed for {rx.prescription_uid}",
        )
    )
    write_audit_log(
        db,
        action="MEDICINE_DISPENSED",
        entity_type="DispensingRecord",
        entity_id=rx.prescription_uid,
        user=current_user,
        metadata={"batch_id": batch.id, "qty": payload.quantity_dispensed},
    )
    db.commit()
    refreshed = db.query(InventoryBatch).filter(InventoryBatch.id == batch.id).first()
    return {
        "status": "dispensed",
        "prescription_uid": rx.prescription_uid,
        "batch_number": batch.batch_number,
        "quantity_dispensed": payload.quantity_dispensed,
        "remaining_stock": refreshed.quantity_available if refreshed else 0,
    }


@router.get("/pharmacy/transactions")
def list_inventory_transactions(
    current_user: User = Depends(require_roles("DOCTOR", "ADMIN")),
    db: Session = Depends(get_db),
):
    txs = db.query(InventoryTransaction).order_by(InventoryTransaction.created_at.desc()).limit(150).all()
    meds = {m.id: m.brand_name for m in db.query(MedicineCatalog).all()}
    return [
        {
            "id": t.id,
            "batch_id": t.batch_id,
            "medicine": meds.get(t.medicine_id, f"Med#{t.medicine_id}"),
            "tx_type": t.tx_type,
            "quantity_delta": t.quantity_delta,
            "reference_id": t.reference_id,
            "notes": t.notes,
            "created_at": t.created_at.isoformat() if t.created_at else None,
        }
        for t in txs
    ]
