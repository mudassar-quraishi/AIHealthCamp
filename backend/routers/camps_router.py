"""
Health Camp Management, Persistent Registration (Manual + Chat),
QR Health Pass Generation/Verification, Check-in, and Live Department Queue Endpoints.
Prefix: /api/v1
"""

import base64
import uuid
import re
from datetime import date, datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from db import get_db
from db_models import (
    AutomationJob,
    CampDepartment,
    CheckIn,
    Consultation,
    HealthCamp,
    Notification,
    PatientProfile,
    QueueToken,
    Registration,
    StaffAssignment,
    User,
)
from config import PENDING_PATH, REGISTRATIONS_XLSX_PATH
from models import HEALTH_SERVICES, RegistrationData
from security import (
    generate_signed_qr_token,
    get_current_user,
    get_optional_current_user,
    require_roles,
    verify_signed_qr_token,
    write_audit_log,
)
from services.camp_lifecycle import (
    compute_queue_wait_summary,
    find_duplicate_camp_registration,
    match_specialist_doctor,
    resolve_or_create_patient_profile_for_registration,
    sync_camp_statuses,
)
from services.email_service import dispatch_user_email_notification
from services.excel_service import remove_excel_registration_row
from services.medication_scheduler import _dispatch_notification_row
from services.pdf_service import generate_health_pass_pdf, generate_qr_png_bytes
from services.qr_decode_service import decode_qr_from_bytes
from uipath_service import dispatch_registration_to_uipath
from validation import clean_mobile_number, normalize_gender, normalize_health_service, validate_registration

router = APIRouter(prefix="/api/v1", tags=["Camps, Registrations, Check-In & Queue"])

VALID_CAMP_STATUSES = [
    "DRAFT",
    "UPCOMING",
    "REGISTRATION_OPEN",
    "REGISTRATION_CLOSED",
    "IN_PROGRESS",
    "COMPLETED",
    "CANCELLED",
]

VALID_QUEUE_STATUSES = [
    "REGISTERED",
    "CHECKED_IN",
    "WAITING",
    "CALLED",
    "IN_CONSULTATION",
    "CONSULTATION_COMPLETED",
    "PHARMACY_PENDING",
    "COMPLETED",
    "CANCELLED",
]


class CampCreateRequest(BaseModel):
    name: str = Field(..., min_length=3, max_length=160)
    description: Optional[str] = None
    location: str = Field(..., min_length=3, max_length=255)
    city: Optional[str] = None
    camp_date: date
    start_time: str = "09:00"
    end_time: str = "17:00"
    capacity: int = Field(200, ge=10, le=10000)
    services_offered: list[str] = Field(default_factory=lambda: list(HEALTH_SERVICES))
    status: str = "REGISTRATION_OPEN"


class CampUpdateRequest(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    location: Optional[str] = None
    city: Optional[str] = None
    camp_date: Optional[date] = None
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    capacity: Optional[int] = None
    services_offered: Optional[list[str]] = None
    status: Optional[str] = None


class StaffAssignRequest(BaseModel):
    user_id: int
    assigned_role: str
    department_id: Optional[int] = None


class DirectRegistrationRequest(BaseModel):
    camp_id: Optional[int] = None
    patient_profile_id: Optional[int] = None
    full_name: str
    age: int
    gender: str
    mobile_number: str
    address: str
    health_service: str
    symptoms: Optional[str] = None
    additional_details: Optional[str] = None
    consent_accepted: bool = True
    registration_source: str = "MANUAL_FORM"


class CheckInScanRequest(BaseModel):
    qr_token: Optional[str] = None
    registration_code: Optional[str] = None
    camp_id: Optional[int] = None
    doctor_id: Optional[int] = None


class QueueUpdateRequest(BaseModel):
    status: Optional[str] = None
    assigned_doctor_id: Optional[int] = None
    department_name: Optional[str] = None
    priority_level: Optional[str] = None


def _serialize_camp(camp: HealthCamp, db: Session) -> dict:
    reg_count = db.query(Registration).filter(Registration.camp_id == camp.id, Registration.status != "CANCELLED").count()
    chk_count = db.query(CheckIn).filter(CheckIn.camp_id == camp.id).count()
    return {
        "id": camp.id,
        "camp_code": camp.camp_code,
        "name": camp.name,
        "description": camp.description,
        "location": camp.location,
        "city": camp.city,
        "camp_date": camp.camp_date.isoformat(),
        "start_time": camp.start_time,
        "end_time": camp.end_time,
        "capacity": camp.capacity,
        "registrations_count": reg_count,
        "checked_in_count": chk_count,
        "services_offered": camp.services_offered,
        "status": camp.status,
        "is_demo_seed": camp.is_demo_seed,
        "departments": [
            {
                "id": d.id,
                "name": d.name,
                "room_or_bay": d.room_or_bay,
                "avg_consult_minutes": d.avg_consult_minutes,
            }
            for d in camp.departments
        ],
    }


@router.get("/camps")
def list_camps(
    search: Optional[str] = None,
    status: Optional[str] = None,
    city: Optional[str] = None,
    sort_by: str = "camp_date",
    page: int = 1,
    page_size: int = 20,
    db: Session = Depends(get_db),
):
    sync_camp_statuses(db)
    q = db.query(HealthCamp)
    if status:
        q = q.filter(HealthCamp.status == status.upper())
    if city:
        q = q.filter(HealthCamp.city.ilike(f"%{city.strip()}%"))
    if search:
        s = f"%{search.strip()}%"
        q = q.filter((HealthCamp.name.ilike(s)) | (HealthCamp.location.ilike(s)) | (HealthCamp.camp_code.ilike(s)))

    total = q.count()
    order_col = HealthCamp.camp_date.asc() if sort_by == "camp_date" else HealthCamp.created_at.desc()
    items = q.order_by(order_col).offset((max(1, page) - 1) * page_size).limit(min(page_size, 100)).all()
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": [_serialize_camp(c, db) for c in items],
    }


@router.get("/camps/{camp_id}")
def get_camp_detail(camp_id: int, db: Session = Depends(get_db)):
    sync_camp_statuses(db)
    camp = db.query(HealthCamp).filter(HealthCamp.id == camp_id).first()
    if not camp:
        raise HTTPException(status_code=404, detail="Health camp not found.")
    return _serialize_camp(camp, db)


@router.post("/camps")
def create_camp(
    payload: CampCreateRequest,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
):
    st = payload.status.upper()
    if st not in VALID_CAMP_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid camp status. Allowed: {', '.join(VALID_CAMP_STATUSES)}")
    code = f"CAMP-{payload.camp_date.year}-{uuid.uuid4().hex[:6].upper()}"
    camp = HealthCamp(
        camp_code=code,
        name=payload.name.strip(),
        description=payload.description,
        location=payload.location.strip(),
        city=payload.city.strip() if payload.city else None,
        camp_date=payload.camp_date,
        start_time=payload.start_time,
        end_time=payload.end_time,
        capacity=payload.capacity,
        services_offered=payload.services_offered,
        status=st,
        created_by=current_user.id,
        is_demo_seed=False,
    )
    db.add(camp)
    db.flush()

    for idx, svc in enumerate(payload.services_offered, start=1):
        db.add(CampDepartment(camp_id=camp.id, name=svc, room_or_bay=f"Station {idx}", avg_consult_minutes=10))

    sync_camp_statuses(db, commit_changes=False)
    write_audit_log(db, action="CAMP_CREATED", entity_type="HealthCamp", entity_id=str(camp.id), user=current_user)
    db.commit()
    return _serialize_camp(camp, db)


@router.patch("/camps/{camp_id}")
def update_camp(
    camp_id: int,
    payload: CampUpdateRequest,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
):
    camp = db.query(HealthCamp).filter(HealthCamp.id == camp_id).first()
    if not camp:
        raise HTTPException(status_code=404, detail="Health camp not found.")
    data = payload.model_dump(exclude_none=True)
    if "status" in data:
        st = data["status"].upper()
        if st not in VALID_CAMP_STATUSES:
            raise HTTPException(status_code=400, detail="Invalid camp status.")
        data["status"] = st
    for k, v in data.items():
        setattr(camp, k, v)
    sync_camp_statuses(db, commit_changes=False)
    write_audit_log(db, action="CAMP_UPDATED", entity_type="HealthCamp", entity_id=str(camp.id), user=current_user, metadata=data)
    db.commit()
    return _serialize_camp(camp, db)


@router.post("/camps/{camp_id}/assign-staff")
def assign_staff_to_camp(
    camp_id: int,
    payload: StaffAssignRequest,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
):
    camp = db.query(HealthCamp).filter(HealthCamp.id == camp_id).first()
    if not camp:
        raise HTTPException(status_code=404, detail="Health camp not found.")
    user = db.query(User).filter(User.id == payload.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    existing = (
        db.query(StaffAssignment)
        .filter(StaffAssignment.camp_id == camp_id, StaffAssignment.user_id == payload.user_id)
        .first()
    )
    if existing:
        existing.assigned_role = payload.assigned_role.upper()
        existing.department_id = payload.department_id
    else:
        db.add(
            StaffAssignment(
                camp_id=camp_id,
                user_id=payload.user_id,
                department_id=payload.department_id,
                assigned_role=payload.assigned_role.upper(),
            )
        )
    write_audit_log(db, action="STAFF_ASSIGNED", entity_type="HealthCamp", entity_id=str(camp_id), user=current_user)
    db.commit()
    return {"status": "assigned", "camp_id": camp_id, "user_id": payload.user_id}


@router.get("/registrations")
def list_registrations(
    camp_id: Optional[int] = None,
    status: Optional[str] = None,
    search: Optional[str] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(Registration)
    if current_user.role_name == "PATIENT":
        profile_ids = [
            p.id
            for p in db.query(PatientProfile)
            .filter((PatientProfile.owner_user_id == current_user.id) | (PatientProfile.guardian_user_id == current_user.id))
            .all()
        ]
        q = q.filter((Registration.user_id == current_user.id) | (Registration.patient_profile_id.in_(profile_ids or [-1])))

    if camp_id:
        q = q.filter(Registration.camp_id == camp_id)
    if status:
        q = q.filter(Registration.status == status.upper())
    if search:
        s = f"%{search.strip()}%"
        q = q.filter(
            (Registration.full_name.ilike(s))
            | (Registration.mobile_number.ilike(s))
            | (Registration.registration_code.ilike(s))
            | (Registration.request_id.ilike(s))
        )

    regs = q.order_by(Registration.created_at.desc()).limit(200).all()
    camps_map = {c.id: c for c in db.query(HealthCamp).all()}
    tokens_map = {qt.registration_id: qt for qt in db.query(QueueToken).all()}
    doctors_map = {
        u.id: u
        for u in db.query(User).filter(User.role_name == "DOCTOR").all()
    }
    include_doc_match = current_user.role_name in ("ADMIN", "DOCTOR")

    out = []
    for r in regs:
        c = camps_map.get(r.camp_id)
        qt = tokens_map.get(r.id)
        assigned_doc = doctors_map.get(qt.assigned_doctor_id) if (qt and qt.assigned_doctor_id) else None
        rec_doc = (
            match_specialist_doctor(db, r.camp_id, r.health_service, r.symptoms)
            if (include_doc_match and not qt)
            else None
        )
        out.append(
            {
                "id": r.id,
                "request_id": r.request_id,
                "registration_code": r.registration_code,
                "camp_id": r.camp_id,
                "camp_name": c.name if c else "General Community Camp",
                "camp_date": c.camp_date.isoformat() if c and c.camp_date else None,
                "camp_status": c.status if c else None,
                "patient_profile_id": r.patient_profile_id,
                "full_name": r.full_name,
                "age": r.age,
                "gender": r.gender,
                "mobile_number": r.mobile_number,
                "address": r.address,
                "health_service": r.health_service,
                "symptoms": r.symptoms,
                "status": r.status,
                "rpa_verified": r.rpa_verified,
                "qr_token": r.qr_token,
                "token_number": qt.token_number if qt else None,
                "queue_status": qt.status if qt else None,
                "assigned_doctor_id": assigned_doc.id if assigned_doc else None,
                "assigned_doctor_name": assigned_doc.full_name if assigned_doc else None,
                "assigned_doctor_specialty": assigned_doc.specialty if assigned_doc else None,
                "recommended_doctor": (
                    {
                        "id": rec_doc.id,
                        "full_name": rec_doc.full_name,
                        "specialty": rec_doc.specialty or "General Medicine",
                    }
                    if rec_doc
                    else None
                ),
                "registration_source": r.registration_source,
                "is_demo_seed": r.is_demo_seed,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
        )
    return out


@router.post("/registrations")
def create_direct_registration(
    payload: DirectRegistrationRequest,
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    """
    Create persistent registration (used by manual form or camp selector), prevent duplicates,
    and enqueue/execute real UiPath registration automation.
    """
    if not payload.consent_accepted:
        raise HTTPException(status_code=400, detail="Consent must be accepted before registration.")

    _, norm_gender = normalize_gender(payload.gender)
    norm_svc = normalize_health_service(payload.health_service)
    clean_mobile = clean_mobile_number(payload.mobile_number)

    reg_data = RegistrationData(
        full_name=payload.full_name.strip().title(),
        age=payload.age,
        gender=norm_gender or payload.gender,
        mobile_number=clean_mobile,
        address=payload.address.strip(),
        health_service=norm_svc,
    )
    ok, errors = validate_registration(reg_data)
    if not ok:
        raise HTTPException(status_code=400, detail="; ".join(errors))

    # Resolve target camp after date/time status sync
    sync_camp_statuses(db)
    camp = None
    if payload.camp_id:
        camp = db.query(HealthCamp).filter(HealthCamp.id == payload.camp_id).first()
        if not camp:
            raise HTTPException(status_code=404, detail="Selected health camp not found.")
        if camp.status not in ("REGISTRATION_OPEN", "IN_PROGRESS"):
            raise HTTPException(status_code=400, detail=f"Registration is not open for this camp (status: {camp.status}).")
        active_regs = db.query(Registration).filter(Registration.camp_id == camp.id, Registration.status != "CANCELLED").count()
        if camp.capacity and active_regs >= camp.capacity:
            raise HTTPException(status_code=400, detail="Selected health camp has reached full capacity.")
    else:
        camp = db.query(HealthCamp).filter(HealthCamp.status.in_(["REGISTRATION_OPEN", "IN_PROGRESS"])).order_by(HealthCamp.camp_date.asc()).first()

    # Duplicate registration check (same camp + same mobile OR same patient account + active status)
    if camp:
        existing_dup = find_duplicate_camp_registration(db, camp.id, clean_mobile, current_user)
        if existing_dup:
            raise HTTPException(
                status_code=409,
                detail=f"Duplicate registration prevented: you are already registered for '{camp.name}' (Request ID: {existing_dup.registration_code or existing_dup.request_id}). A patient can only hold one active entry per camp.",
            )

    # Link existing matching-name PatientProfile or create a dedicated PatientProfile
    profile = resolve_or_create_patient_profile_for_registration(
        db,
        current_user=current_user,
        full_name=reg_data.full_name or "",
        age=reg_data.age,
        gender=reg_data.gender,
        mobile_number=clean_mobile,
        address=reg_data.address or "",
        additional_details=payload.additional_details,
        explicit_profile_id=payload.patient_profile_id,
    )

    sym_clean = (payload.symptoms or "").strip()
    add_clean = (payload.additional_details or "").strip()
    combined_symptoms = sym_clean
    if add_clean and add_clean.lower() not in ("none", "none reported", "na", "n/a", "कोई नहीं"):
        combined_symptoms = f"{sym_clean} | Additional Details: {add_clean}" if sym_clean else f"Additional Details: {add_clean}"

    req_id = f"req_{uuid.uuid4().hex[:8]}"
    reg = Registration(
        request_id=req_id,
        camp_id=camp.id if camp else None,
        patient_profile_id=profile.id,
        user_id=current_user.id if current_user else None,
        full_name=reg_data.full_name,
        age=reg_data.age,
        gender=reg_data.gender,
        mobile_number=clean_mobile,
        address=reg_data.address,
        health_service=reg_data.health_service,
        symptoms=combined_symptoms,
        consent_accepted=True,
        registration_source=payload.registration_source,
        status="PENDING_RPA",
        rpa_verified=False,
    )
    db.add(reg)
    db.flush()

    job = dispatch_registration_to_uipath(db, reg)
    write_audit_log(
        db,
        action="REGISTRATION_SUBMITTED",
        entity_type="Registration",
        entity_id=req_id,
        user=current_user,
        metadata={"camp_id": reg.camp_id, "job_uid": job.job_uid},
    )
    db.commit()

    return {
        "request_id": req_id,
        "job_uid": job.job_uid,
        "status": reg.status,
        "rpa_verified": reg.rpa_verified,
        "message": "Registration saved and UiPath Robot initiated. Health pass activates upon confirmation.",
    }


@router.delete("/registrations/{identifier}")
def delete_registration(
    identifier: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Allow an authenticated patient (owner) or admin to delete a camp registration cleanly."""
    clean_id = (identifier or "").strip()
    reg = db.query(Registration).filter(Registration.request_id == clean_id).first()
    if not reg and clean_id.isdigit():
        reg = db.query(Registration).filter(Registration.id == int(clean_id)).first()
    if not reg:
        raise HTTPException(status_code=404, detail="Registration not found.")

    if current_user.role_name == "PATIENT":
        owned_profile_ids = {
            p.id
            for p in db.query(PatientProfile)
            .filter(
                (PatientProfile.owner_user_id == current_user.id)
                | (PatientProfile.guardian_user_id == current_user.id)
            )
            .all()
        }
        is_owner = (reg.user_id == current_user.id) or (
            reg.patient_profile_id in owned_profile_ids
        )
        if not is_owner:
            raise HTTPException(status_code=403, detail="Not authorized to delete another patient's registration.")
    elif current_user.role_name != "ADMIN":
        raise HTTPException(status_code=403, detail="Only the registered patient or an administrator can delete registrations.")

    req_id = reg.request_id
    reg_code = reg.registration_code
    camp_id = reg.camp_id

    # Preserve completed clinical consultations while safely detaching deleted registration FK
    db.query(Consultation).filter(Consultation.registration_id == reg.id).update(
        {"registration_id": None}, synchronize_session=False
    )
    db.query(CheckIn).filter(CheckIn.registration_id == reg.id).delete(synchronize_session=False)
    db.query(QueueToken).filter(QueueToken.registration_id == reg.id).delete(synchronize_session=False)
    db.query(AutomationJob).filter(
        AutomationJob.related_entity_id == req_id,
        AutomationJob.status.in_(["PENDING", "QUEUED", "RETRYING"]),
    ).update({"status": "CANCELLED"}, synchronize_session=False)

    pending_file = PENDING_PATH / f"{req_id}.json"
    if pending_file.is_file():
        try:
            pending_file.unlink()
        except Exception:
            pass

    if reg_code:
        try:
            remove_excel_registration_row(reg_code, REGISTRATIONS_XLSX_PATH)
        except Exception:
            pass

    db.delete(reg)
    write_audit_log(
        db,
        action="REGISTRATION_DELETED",
        entity_type="Registration",
        entity_id=req_id,
        user=current_user,
        metadata={"camp_id": camp_id, "registration_code": reg_code},
    )
    db.commit()
    return {
        "deleted": True,
        "request_id": req_id,
        "registration_code": reg_code,
        "camp_id": camp_id,
        "message": "Registration deleted successfully.",
    }


@router.get("/registrations/{request_id}/pass")
def get_health_pass_details(
    request_id: str,
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    reg = db.query(Registration).filter(Registration.request_id == request_id).first()
    if not reg:
        raise HTTPException(status_code=404, detail="Registration not found.")
    if current_user and current_user.role_name == "PATIENT" and reg.user_id and reg.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Unauthorized to view another patient's pass.")

    if not reg.registration_code:
        raise HTTPException(status_code=409, detail="Official registration ID is not issued yet; waiting for RPA verification.")

    if not reg.qr_token:
        reg.qr_token = generate_signed_qr_token(reg.registration_code, reg.camp_id)
        db.commit()

    camp = db.query(HealthCamp).filter(HealthCamp.id == reg.camp_id).first()
    qt = db.query(QueueToken).filter(QueueToken.registration_id == reg.id).first()
    qr_png = generate_qr_png_bytes(reg.qr_token)
    qr_data_url = f"data:image/png;base64,{base64.b64encode(qr_png).decode('ascii')}"

    return {
        "request_id": reg.request_id,
        "registration_code": reg.registration_code,
        "patient_name": reg.full_name,
        "age": reg.age,
        "gender": reg.gender,
        "mobile_number": reg.mobile_number,
        "health_service": reg.health_service,
        "camp_name": camp.name if camp else "Community Health Camp",
        "camp_location": camp.location if camp else reg.address,
        "camp_date": camp.camp_date.isoformat() if camp else datetime.now().date().isoformat(),
        "token_number": qt.token_number if qt else "Assigned at Check-in",
        "status": reg.status,
        "rpa_verified": reg.rpa_verified,
        "qr_token": reg.qr_token,
        "qr_image_data_url": qr_data_url,
    }


@router.get("/registrations/{request_id}/pass.pdf")
def download_health_pass_pdf(request_id: str, db: Session = Depends(get_db)):
    reg = db.query(Registration).filter(Registration.request_id == request_id).first()
    if not reg or not reg.registration_code:
        raise HTTPException(status_code=404, detail="Verified health pass not found yet.")
    if not reg.qr_token:
        reg.qr_token = generate_signed_qr_token(reg.registration_code, reg.camp_id)
        db.commit()
    camp = db.query(HealthCamp).filter(HealthCamp.id == reg.camp_id).first()
    qt = db.query(QueueToken).filter(QueueToken.registration_id == reg.id).first()
    pdf_bytes = generate_health_pass_pdf(
        registration_code=reg.registration_code,
        full_name=reg.full_name,
        age=reg.age,
        gender=reg.gender,
        mobile_number=reg.mobile_number,
        health_service=reg.health_service,
        camp_name=camp.name if camp else "Community Health Camp",
        camp_location=camp.location if camp else reg.address,
        camp_date=camp.camp_date.isoformat() if camp else datetime.now().date().isoformat(),
        token_number=qt.token_number if qt else "Check-In Desk",
        status_label=reg.status,
        qr_token=reg.qr_token,
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="HealthPass_{reg.registration_code}.pdf"'},
    )


def _resolve_registration_from_scan(db: Session, raw_value: str) -> tuple[Optional[Registration], str]:
    clean_val = (raw_value or "").strip()
    clean_val = re.sub(r"^(?:Pass\s*ID|ID)\s*:\s*", "", clean_val, flags=re.IGNORECASE).strip()
    if not clean_val:
        return None, "QR_SCAN"

    if clean_val.startswith("CP2."):
        parsed = verify_signed_qr_token(clean_val)
        if parsed and parsed.get("r"):
            reg = db.query(Registration).filter(Registration.registration_code == parsed["r"]).first()
            return reg, "QR_SCAN"
        raise HTTPException(status_code=400, detail="Invalid or tampered QR pass token.")

    reg = (
        db.query(Registration)
        .filter(
            (Registration.registration_code.ilike(clean_val))
            | (Registration.request_id.ilike(clean_val))
        )
        .first()
    )
    return reg, "MANUAL_ID"


def _perform_check_in(
    db: Session,
    reg: Registration,
    current_user: User,
    camp_id: Optional[int],
    method: str,
    doctor_id: Optional[int] = None,
) -> dict:
    existing_checkin = db.query(CheckIn).filter(CheckIn.registration_id == reg.id).first()
    if existing_checkin:
        existing_token = db.query(QueueToken).filter(QueueToken.registration_id == reg.id).first()
        raise HTTPException(
            status_code=409,
            detail=f"Duplicate check-in blocked: {reg.full_name} ({reg.registration_code}) was already checked in at {existing_checkin.checked_in_at.isoformat()} (Token: {existing_token.token_number if existing_token else 'N/A'}).",
        )

    target_camp_id = camp_id or reg.camp_id
    if not target_camp_id:
        default_camp = db.query(HealthCamp).first()
        target_camp_id = default_camp.id if default_camp else 1

    # Ensure Registration links to a PatientProfile whose name matches the checked-in participant.
    linked_profile = (
        db.query(PatientProfile).filter(PatientProfile.id == reg.patient_profile_id).first()
        if reg.patient_profile_id
        else None
    )
    reg_name_key = " ".join((reg.full_name or "").strip().split()).lower()
    prof_name_key = " ".join((linked_profile.full_name or "").strip().split()).lower() if linked_profile else ""
    if not linked_profile or (reg_name_key and prof_name_key and reg_name_key != prof_name_key):
        owner_user_id = reg.user_id or (linked_profile.owner_user_id if linked_profile else None)
        owner_user = db.query(User).filter(User.id == owner_user_id).first() if owner_user_id else None
        resolved_profile = resolve_or_create_patient_profile_for_registration(
            db,
            current_user=owner_user,
            full_name=reg.full_name,
            age=reg.age,
            gender=reg.gender,
            mobile_number=reg.mobile_number,
            address=reg.address,
        )
        reg.patient_profile_id = resolved_profile.id

    checkin = CheckIn(
        registration_id=reg.id,
        camp_id=target_camp_id,
        checked_in_by_user_id=current_user.id,
        check_in_method=method,
    )
    db.add(checkin)

    dept = reg.health_service or "General Checkup"
    prefix = "".join(w[0] for w in dept.split()[:2]).upper() or "CP"
    last_seq = (
        db.query(QueueToken)
        .filter(QueueToken.camp_id == target_camp_id, QueueToken.department_name == dept)
        .count()
    )
    seq_num = last_seq + 1
    token_num = f"{prefix}-{seq_num:03d}"

    specialist_doc = match_specialist_doctor(
        db,
        camp_id=target_camp_id,
        health_service=dept,
        symptoms=reg.symptoms,
        explicit_doctor_id=doctor_id,
    )
    qt = QueueToken(
        camp_id=target_camp_id,
        department_name=dept,
        registration_id=reg.id,
        patient_profile_id=reg.patient_profile_id,
        assigned_doctor_id=specialist_doc.id if specialist_doc else None,
        token_number=token_num,
        sequence_num=seq_num,
        priority_level="NORMAL",
        status="WAITING",
    )
    db.add(qt)
    reg.status = "CHECKED_IN"

    write_audit_log(
        db,
        action="PATIENT_CHECKED_IN",
        entity_type="CheckIn",
        entity_id=reg.registration_code or reg.request_id,
        user=current_user,
        metadata={
            "token_number": token_num,
            "method": method,
            "assigned_doctor_id": specialist_doc.id if specialist_doc else None,
        },
    )
    db.commit()

    return {
        "status": "checked_in",
        "registration_code": reg.registration_code,
        "patient_name": reg.full_name,
        "department": dept,
        "token_number": token_num,
        "assigned_doctor_id": specialist_doc.id if specialist_doc else None,
        "assigned_doctor_name": specialist_doc.full_name if specialist_doc else None,
        "assigned_doctor_specialty": (specialist_doc.specialty or "General Medicine") if specialist_doc else None,
        "checked_in_at": checkin.checked_in_at.isoformat(),
    }


@router.post("/check-ins/scan")
def scan_and_check_in(
    payload: CheckInScanRequest,
    current_user: User = Depends(require_roles("ADMIN", "DOCTOR")),
    db: Session = Depends(get_db),
):
    """
    Staff/Admin QR or registration check-in endpoint:
    - Verifies HMAC-signed opaque qr_token (or registration_code / request_id)
    - Prevents duplicate check-in
    - Auto-matches or assigns the specialist Doctor by patient illness & service
    """
    raw_input = (payload.qr_token or payload.registration_code or "").strip()
    if not raw_input:
        raise HTTPException(status_code=400, detail="Provide qr_token or registration_code.")

    reg, method = _resolve_registration_from_scan(db, raw_input)
    if not reg:
        raise HTTPException(status_code=404, detail="Registration record not found for scanned pass.")

    return _perform_check_in(db, reg, current_user, payload.camp_id, method, doctor_id=payload.doctor_id)


@router.post("/check-ins/scan-upload")
async def scan_uploaded_qr_or_pass(
    file: UploadFile = File(...),
    camp_id: Optional[int] = Form(None),
    doctor_id: Optional[int] = Form(None),
    current_user: User = Depends(require_roles("ADMIN", "DOCTOR")),
    db: Session = Depends(get_db),
):
    """Decode uploaded QR image or Digital Health Pass PDF and check the participant in cleanly."""
    raw_bytes = await file.read()
    if not raw_bytes or len(raw_bytes) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Uploaded pass file must be non-empty and under 10 MB.")

    decoded = decode_qr_from_bytes(raw_bytes, file.filename or "")
    if not decoded:
        raise HTTPException(
            status_code=400,
            detail="Could not detect a readable QR code in this image or PDF. Try cropping closer or use the camera scanner.",
        )

    reg, _ = _resolve_registration_from_scan(db, decoded)
    if not reg:
        raise HTTPException(status_code=404, detail=f"Decoded value '{decoded}' does not match any camp registration.")

    result = _perform_check_in(db, reg, current_user, camp_id, method="QR_FILE_UPLOAD", doctor_id=doctor_id)
    result["decoded_value"] = decoded
    return result


@router.get("/queue")
def get_live_queue(
    camp_id: Optional[int] = None,
    department: Optional[str] = None,
    doctor_only_mine: bool = False,
    current_user: User = Depends(require_roles("ADMIN", "DOCTOR")),
    db: Session = Depends(get_db),
):
    q = db.query(QueueToken)
    if camp_id:
        q = q.filter(QueueToken.camp_id == camp_id)
    if department:
        q = q.filter(QueueToken.department_name == department)
    if doctor_only_mine and current_user.role_name == "DOCTOR":
        q = q.filter(QueueToken.assigned_doctor_id == current_user.id)

    tokens = q.order_by(QueueToken.sequence_num.asc()).all()
    all_dept_tokens = db.query(QueueToken).all() if not camp_id else db.query(QueueToken).filter(QueueToken.camp_id == camp_id).all()
    dept_avg_map = {
        (d.camp_id, d.name): d.avg_consult_minutes
        for d in db.query(CampDepartment).all()
    }
    wait_map = compute_queue_wait_summary(all_dept_tokens, dept_avg_map)
    regs = {r.id: r for r in db.query(Registration).all()}
    docs_map = {u.id: u for u in db.query(User).filter(User.role_name == "DOCTOR").all()}

    result = []
    for t in tokens:
        reg = regs.get(t.registration_id)
        doc = docs_map.get(t.assigned_doctor_id) if t.assigned_doctor_id else None
        wait_info = wait_map.get(t.id, {})
        est_wait_mins = wait_info.get("estimated_wait_minutes", 0)

        result.append(
            {
                "id": t.id,
                "camp_id": t.camp_id,
                "department_name": t.department_name,
                "token_number": t.token_number,
                "sequence_num": t.sequence_num,
                "priority_level": t.priority_level,
                "status": t.status,
                "assigned_doctor_id": t.assigned_doctor_id,
                "assigned_doctor_name": doc.full_name if doc else None,
                "assigned_doctor_specialty": (doc.specialty or "General Medicine") if doc else None,
                "estimated_wait_minutes": est_wait_mins,
                "patients_ahead": wait_info.get("patients_ahead", 0),
                "registration_id": t.registration_id,
                "registration_code": reg.registration_code if reg else None,
                "patient_profile_id": t.patient_profile_id,
                "patient_name": reg.full_name if reg else "Participant",
                "age": reg.age if reg else None,
                "gender": reg.gender if reg else None,
                "symptoms": reg.symptoms if reg else None,
            }
        )
    return result


@router.get("/queue/my-position")
def get_my_camp_day_queue_position(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Patient-scoped queue status for TODAY's active health camp(s) only.
    Returns strictly the authenticated patient's (or family profiles') own token,
    current position in line, currently serving token, and estimated wait time.
    """
    today = date.today()
    my_profile_ids = [
        p.id
        for p in db.query(PatientProfile)
        .filter((PatientProfile.owner_user_id == current_user.id) | (PatientProfile.guardian_user_id == current_user.id))
        .all()
    ]
    my_reg_ids = [
        r.id
        for r in db.query(Registration)
        .filter(
            (Registration.user_id == current_user.id)
            | (Registration.patient_profile_id.in_(my_profile_ids or [-1]))
        )
        .all()
    ]
    if not my_profile_ids and not my_reg_ids:
        return []

    today_camps = {
        c.id: c
        for c in db.query(HealthCamp).filter(HealthCamp.camp_date == today).all()
    }
    if not today_camps:
        return []

    my_tokens = (
        db.query(QueueToken)
        .filter(
            QueueToken.camp_id.in_(list(today_camps.keys())),
            QueueToken.status.in_(["REGISTERED", "CHECKED_IN", "WAITING", "CALLED", "IN_CONSULTATION"]),
            (QueueToken.patient_profile_id.in_(my_profile_ids or [-1]))
            | (QueueToken.registration_id.in_(my_reg_ids or [-1])),
        )
        .order_by(QueueToken.sequence_num.asc())
        .all()
    )
    if not my_tokens:
        return []

    regs_by_id = {
        r.id: r
        for r in db.query(Registration).filter(Registration.id.in_([t.registration_id for t in my_tokens])).all()
    }
    depts = {
        (d.camp_id, d.name): d.avg_consult_minutes
        for d in db.query(CampDepartment).filter(CampDepartment.camp_id.in_(list(today_camps.keys()))).all()
    }
    all_today_tokens = (
        db.query(QueueToken)
        .filter(QueueToken.camp_id.in_(list(today_camps.keys())))
        .all()
    )
    wait_map = compute_queue_wait_summary(all_today_tokens, depts)

    items = []
    for tok in my_tokens:
        camp = today_camps[tok.camp_id]
        dept_tokens = [dt for dt in all_today_tokens if dt.camp_id == tok.camp_id and dt.department_name == tok.department_name]
        serving = next(
            (dt.token_number for dt in dept_tokens if dt.status == "IN_CONSULTATION"),
            next((dt.token_number for dt in dept_tokens if dt.status == "CALLED"), None),
        )
        w = wait_map.get(tok.id, {})
        reg = regs_by_id.get(tok.registration_id)
        items.append(
            {
                "queue_token_id": tok.id,
                "camp_id": camp.id,
                "camp_name": camp.name,
                "camp_date": camp.camp_date.isoformat(),
                "location": camp.location,
                "patient_name": reg.full_name if reg else current_user.full_name,
                "department_name": tok.department_name,
                "token_number": tok.token_number,
                "status": tok.status,
                "queue_position": w.get("queue_position", 0),
                "patients_ahead": w.get("patients_ahead", 0),
                "currently_serving_token": serving,
                "estimated_wait_minutes": w.get("estimated_wait_minutes", 0),
            }
        )
    return items


def _resolve_queue_recipient_users(
    db: Session, qt: QueueToken, reg: Optional[Registration]
) -> tuple[list[int], Optional[int]]:
    """Find every authenticated patient/guardian account linked to a queue token."""
    recipient_ids: list[int] = []
    profile: Optional[PatientProfile] = None
    profile_id = qt.patient_profile_id or (reg.patient_profile_id if reg else None)
    if profile_id:
        profile = db.query(PatientProfile).filter(PatientProfile.id == profile_id).first()

    if reg and reg.user_id:
        recipient_ids.append(reg.user_id)
    if profile:
        if profile.owner_user_id:
            recipient_ids.append(profile.owner_user_id)
        if profile.guardian_user_id:
            recipient_ids.append(profile.guardian_user_id)

    if not recipient_ids and reg and reg.mobile_number:
        matched_prof = (
            db.query(PatientProfile)
            .filter(PatientProfile.mobile_number == reg.mobile_number)
            .first()
        )
        if matched_prof:
            profile_id = profile_id or matched_prof.id
            if matched_prof.owner_user_id:
                recipient_ids.append(matched_prof.owner_user_id)
        matched_user = db.query(User).filter(User.phone == reg.mobile_number).first()
        if matched_user:
            recipient_ids.append(matched_user.id)

    seen: set[int] = set()
    unique_ids: list[int] = []
    for uid in recipient_ids:
        if uid and uid not in seen:
            seen.add(uid)
            unique_ids.append(uid)
    return unique_ids, profile_id


def _send_queue_call_notification(
    db: Session,
    qt: QueueToken,
    caller: User,
    now: datetime,
) -> int:
    """Persist and dispatch an immediate IN_APP patient notification when called."""
    reg = db.query(Registration).filter(Registration.id == qt.registration_id).first()
    camp = db.query(HealthCamp).filter(HealthCamp.id == qt.camp_id).first()
    user_ids, profile_id = _resolve_queue_recipient_users(db, qt, reg)
    if not user_ids:
        return 0

    patient_name = reg.full_name if reg else "Participant"
    camp_txt = f" at {camp.name}" if camp else ""
    caller_name = caller.full_name or caller.role_name
    title = f"Your Turn Now: Token {qt.token_number} Called"
    body = (
        f"{patient_name}, please proceed to the {qt.department_name} consultation desk"
        f"{camp_txt} (called by {caller_name})."
    )

    created_count = 0
    for uid in user_ids:
        notif = Notification(
            idempotency_key=f"queue_call:{qt.id}:{uid}:{uuid.uuid4().hex[:8]}",
            user_id=uid,
            patient_profile_id=profile_id,
            channel="IN_APP",
            category="QUEUE_CALL",
            title=title,
            body=body,
            status="QUEUED",
            scheduled_for_utc=now,
            dispatched_by=f"{caller.role_name}_QUEUE",
        )
        db.add(notif)
        db.flush()
        _dispatch_notification_row(db, notif)
        created_count += 1

        rec_user = db.query(User).filter(User.id == uid).first()
        dispatch_user_email_notification(
            db,
            user=rec_user,
            category="QUEUE_CALL",
            title=title,
            text_body=body,
            patient_profile_id=profile_id,
            dispatched_by=f"{caller.role_name}_QUEUE",
        )
    return created_count


@router.patch("/queue/{token_id}")
def update_queue_token(
    token_id: int,
    payload: QueueUpdateRequest,
    current_user: User = Depends(require_roles("ADMIN", "DOCTOR")),
    db: Session = Depends(get_db),
):
    qt = db.query(QueueToken).filter(QueueToken.id == token_id).first()
    if not qt:
        raise HTTPException(status_code=404, detail="Queue token not found.")

    now = datetime.now(timezone.utc)
    notifications_created = 0
    if payload.status:
        st = payload.status.upper()
        if st not in VALID_QUEUE_STATUSES:
            raise HTTPException(status_code=400, detail="Invalid queue status.")
        qt.status = st
        if st == "CALLED":
            qt.called_at = now
            notifications_created = _send_queue_call_notification(db, qt, current_user, now)
        elif st == "IN_CONSULTATION":
            qt.started_at = now
        elif st in ("CONSULTATION_COMPLETED", "COMPLETED"):
            qt.completed_at = now
            reg = db.query(Registration).filter(Registration.id == qt.registration_id).first()
            if reg and st == "COMPLETED":
                reg.status = "COMPLETED"

    assigned_doc = None
    if payload.assigned_doctor_id is not None:
        if payload.assigned_doctor_id <= 0:
            qt.assigned_doctor_id = None
        else:
            assigned_doc = db.query(User).filter(User.id == payload.assigned_doctor_id).first()
            if not assigned_doc or (assigned_doc.role_name or "").upper() != "DOCTOR":
                raise HTTPException(status_code=400, detail="Assigned clinician must be a valid Doctor account.")
            qt.assigned_doctor_id = assigned_doc.id
    elif qt.assigned_doctor_id:
        assigned_doc = db.query(User).filter(User.id == qt.assigned_doctor_id).first()

    if payload.department_name:
        qt.department_name = payload.department_name
    if payload.priority_level:
        qt.priority_level = payload.priority_level.upper()

    write_audit_log(
        db,
        action="QUEUE_UPDATED",
        entity_type="QueueToken",
        entity_id=qt.token_number,
        user=current_user,
        metadata={
            "status": qt.status,
            "priority": qt.priority_level,
            "assigned_doctor_id": qt.assigned_doctor_id,
            "notifications_created": notifications_created,
        },
    )
    db.commit()
    return {
        "id": qt.id,
        "token_number": qt.token_number,
        "status": qt.status,
        "priority_level": qt.priority_level,
        "assigned_doctor_id": qt.assigned_doctor_id,
        "assigned_doctor_name": assigned_doc.full_name if assigned_doc else None,
        "assigned_doctor_specialty": assigned_doc.specialty if assigned_doc else None,
        "notification_sent": notifications_created > 0,
        "notifications_created": notifications_created,
    }
