"""
Authentication, User Management, RBAC Roles, Profile & Audit Log Endpoints.
Prefix: /api/v1
"""

from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from db import get_db
from db_models import AuditLog, ConsentRecord, HealthCamp, PatientProfile, Registration, StaffAssignment, User
from security import (
    VALID_ROLES,
    auth_rate_limiter,
    create_access_token,
    get_current_user,
    hash_password,
    require_roles,
    verify_password,
    write_audit_log,
)
from services.email_service import is_smtp_configured, send_smtp_message

router = APIRouter(prefix="/api/v1", tags=["Auth & Users"])


class LoginRequest(BaseModel):
    email: str
    password: str


class RegisterAccountRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=4, max_length=160)
    phone: str = Field(..., min_length=10, max_length=20)
    password: str = Field(..., min_length=8, max_length=128)
    preferred_language: str = "en"
    consent_accepted: bool = True


class ProfileUpdateRequest(BaseModel):
    full_name: Optional[str] = None
    phone: Optional[str] = None
    preferred_language: Optional[str] = None
    timezone: Optional[str] = None
    notification_preferences: Optional[dict] = None


class RoleAssignRequest(BaseModel):
    role_name: str


class DoctorAccountCreateRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=4, max_length=160)
    phone: str = Field(..., min_length=10, max_length=20)
    password: str = Field(..., min_length=8, max_length=128)
    specialty: str = Field(..., min_length=2, max_length=140)
    camp_id: Optional[int] = None


class DoctorSpecialtyUpdateRequest(BaseModel):
    specialty: str = Field(..., min_length=2, max_length=140)


class StatusUpdateRequest(BaseModel):
    is_active: bool


class PasswordResetReq(BaseModel):
    email: str


def _serialize_user(user: User, db: Session) -> dict:
    profiles = (
        db.query(PatientProfile)
        .filter(
            (PatientProfile.owner_user_id == user.id) | (PatientProfile.guardian_user_id == user.id)
        )
        .all()
    )
    latest_reg = (
        db.query(Registration)
        .filter(Registration.user_id == user.id, Registration.status != "CANCELLED")
        .order_by(Registration.created_at.desc())
        .first()
    )
    return {
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "phone": user.phone,
        "role": user.role_name,
        "specialty": user.specialty,
        "is_active": user.is_active,
        "is_demo_seed": user.is_demo_seed,
        "preferred_language": user.preferred_language,
        "timezone": user.timezone,
        "notification_preferences": user.notification_preferences,
        "patient_profiles": [
            {
                "id": p.id,
                "patient_uid": p.patient_uid,
                "full_name": p.full_name,
                "age": p.age if p.age is not None else (latest_reg.age if latest_reg else None),
                "gender": p.gender or (latest_reg.gender if latest_reg else ""),
                "mobile_number": p.mobile_number or user.phone or (latest_reg.mobile_number if latest_reg else ""),
                "address": p.address or (latest_reg.address if latest_reg else ""),
                "blood_group": p.blood_group or "",
                "allergies": p.allergies or "",
                "relationship": p.relationship_to_owner,
            }
            for p in profiles
        ],
    }


@router.post("/auth/login")
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    auth_rate_limiter.check(request.client.host if request.client else "local")
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is deactivated. Contact an administrator.")

    token = create_access_token(user)
    write_audit_log(db, action="LOGIN_SUCCESS", entity_type="User", entity_id=str(user.id), user=user, request=request)
    db.commit()

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": _serialize_user(user, db),
    }


@router.post("/auth/register")
def register_account(payload: RegisterAccountRequest, request: Request, db: Session = Depends(get_db)):
    auth_rate_limiter.check(request.client.host if request.client else "local")
    email = payload.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="An account with this email already exists.")
    if not payload.consent_accepted:
        raise HTTPException(status_code=400, detail="Consent is required to create a patient care account.")

    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        phone=payload.phone.strip(),
        password_hash=hash_password(payload.password),
        role_name="PATIENT",
        preferred_language=payload.preferred_language if payload.preferred_language in ("en", "hi") else "en",
        is_demo_seed=False,
    )
    db.add(user)
    db.flush()

    profile = PatientProfile(
        patient_uid=f"PAT-{user.id:05d}",
        owner_user_id=user.id,
        full_name=user.full_name,
        mobile_number=user.phone or "",
        relationship_to_owner="SELF",
        preferred_language=user.preferred_language,
        is_demo_seed=False,
    )
    db.add(profile)
    db.flush()

    db.add(
        ConsentRecord(
            user_id=user.id,
            patient_profile_id=profile.id,
            consent_type="REGISTRATION_AND_REMINDERS",
            granted=True,
            consent_text="User accepted platform registration and medication support terms.",
        )
    )
    write_audit_log(db, action="ACCOUNT_REGISTERED", entity_type="User", entity_id=str(user.id), user=user, request=request)
    db.commit()

    token = create_access_token(user)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": _serialize_user(user, db),
    }


@router.post("/auth/logout")
def logout(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    current_user.token_version += 1
    write_audit_log(db, action="LOGOUT", entity_type="User", entity_id=str(current_user.id), user=current_user)
    db.commit()
    return {"status": "logged_out"}


@router.get("/auth/me")
def get_me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _serialize_user(current_user, db)


@router.patch("/auth/me")
def update_me(payload: ProfileUpdateRequest, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if payload.full_name:
        current_user.full_name = payload.full_name.strip()
    if payload.phone:
        current_user.phone = payload.phone.strip()
    if payload.preferred_language in ("en", "hi"):
        current_user.preferred_language = payload.preferred_language
    if payload.timezone:
        current_user.timezone = payload.timezone.strip()
    if payload.notification_preferences is not None:
        merged = dict(current_user.notification_preferences or {})
        merged.update(payload.notification_preferences)
        current_user.notification_preferences = merged
    write_audit_log(db, action="PROFILE_UPDATED", entity_type="User", entity_id=str(current_user.id), user=current_user)
    db.commit()
    return _serialize_user(current_user, db)


@router.post("/auth/password-reset-request")
def password_reset_request(payload: PasswordResetReq, db: Session = Depends(get_db)):
    if not is_smtp_configured(db):
        return {
            "status": "adapter_unavailable",
            "message": "External email (SMTP) is not configured in this local environment. Please ask a Super Administrator to configure SMTP or reset credentials.",
        }
    target_email = (payload.email or "").strip().lower()
    user = db.query(User).filter(User.email == target_email, User.is_active.is_(True)).first()
    if user:
        send_smtp_message(
            db,
            to_email=user.email,
            subject="CampPulse AI — Password Assistance Request",
            text_body=(
                f"Hello {user.full_name},\n\n"
                "A password assistance request was received for your CampPulse AI account.\n"
                "Please contact your Camp Administrator to verify identity and complete a credential reset if you requested this.\n"
                "If you did not initiate this request, no action is needed."
            ),
        )
    return {
        "status": "accepted",
        "message": "If an active account exists for that email, password assistance instructions have been dispatched via SMTP.",
    }


@router.get("/auth/demo-accounts")
def list_demo_accounts(db: Session = Depends(get_db)):
    """List fictional development accounts clearly labeled for evaluation/viva (no passwords exposed)."""
    demo_users = db.query(User).filter(User.is_demo_seed.is_(True), User.is_active.is_(True)).all()
    return {
        "warning": "Fictional local demonstration accounts only.",
        "accounts": [
            {"email": u.email, "full_name": u.full_name, "role": u.role_name}
            for u in demo_users
        ],
    }


@router.get("/users")
def list_users(
    role: Optional[str] = None,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
):
    q = db.query(User)
    if role:
        q = q.filter(User.role_name == role.upper())
    users = q.order_by(User.id.asc()).all()
    return [
        {
            "id": u.id,
            "email": u.email,
            "full_name": u.full_name,
            "phone": u.phone,
            "role": u.role_name,
            "specialty": u.specialty,
            "is_active": u.is_active,
            "is_demo_seed": u.is_demo_seed,
            "created_at": u.created_at.isoformat() if u.created_at else None,
        }
        for u in users
    ]


@router.get("/doctors")
def list_active_doctors(
    current_user: User = Depends(require_roles("ADMIN", "DOCTOR")),
    db: Session = Depends(get_db),
):
    """List active clinical doctors with their medical specialties for camp assignment and specialist check-in."""
    docs = (
        db.query(User)
        .filter(User.role_name == "DOCTOR", User.is_active.is_(True))
        .order_by(User.id.asc())
        .all()
    )
    assignments = (
        db.query(StaffAssignment)
        .filter(StaffAssignment.assigned_role == "DOCTOR")
        .all()
    )
    camps_by_doc: dict[int, list[int]] = {}
    for sa in assignments:
        camps_by_doc.setdefault(sa.user_id, []).append(sa.camp_id)

    return [
        {
            "id": d.id,
            "full_name": d.full_name,
            "email": d.email,
            "phone": d.phone,
            "specialty": d.specialty or "General Medicine",
            "assigned_camp_ids": camps_by_doc.get(d.id, []),
        }
        for d in docs
    ]


@router.post("/users/doctors")
def create_doctor_account(
    payload: DoctorAccountCreateRequest,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
):
    """Allow Camp Admins to create specialist doctor accounts with their medical specialty."""
    email = payload.email.strip().lower()
    if "@" not in email:
        raise HTTPException(status_code=400, detail="Please provide a valid doctor email address.")
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="An account with this email already exists.")

    specialty = payload.specialty.strip()
    doc = User(
        email=email,
        full_name=payload.full_name.strip(),
        phone=payload.phone.strip(),
        password_hash=hash_password(payload.password),
        role_name="DOCTOR",
        specialty=specialty,
        preferred_language="en",
        is_active=True,
        is_demo_seed=False,
    )
    db.add(doc)
    db.flush()

    assigned_camps: list[int] = []
    if payload.camp_id:
        camp = db.query(HealthCamp).filter(HealthCamp.id == payload.camp_id).first()
        if not camp:
            raise HTTPException(status_code=404, detail="Target health camp not found.")
        db.add(StaffAssignment(camp_id=camp.id, user_id=doc.id, assigned_role="DOCTOR"))
        assigned_camps.append(camp.id)

    write_audit_log(
        db,
        action="DOCTOR_ACCOUNT_CREATED",
        entity_type="User",
        entity_id=str(doc.id),
        user=current_user,
        metadata={"specialty": specialty, "camp_id": payload.camp_id},
    )
    db.commit()
    return {
        "id": doc.id,
        "email": doc.email,
        "full_name": doc.full_name,
        "phone": doc.phone,
        "role": doc.role_name,
        "specialty": doc.specialty,
        "assigned_camp_ids": assigned_camps,
        "is_active": doc.is_active,
    }


@router.patch("/users/{user_id}/specialty")
def update_doctor_specialty(
    user_id: int,
    payload: DoctorSpecialtyUpdateRequest,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
):
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    old_spec = target.specialty
    target.specialty = payload.specialty.strip()
    write_audit_log(
        db,
        action="DOCTOR_SPECIALTY_UPDATED",
        entity_type="User",
        entity_id=str(user_id),
        user=current_user,
        metadata={"old_specialty": old_spec, "new_specialty": target.specialty},
    )
    db.commit()
    return {"id": target.id, "full_name": target.full_name, "specialty": target.specialty}


@router.patch("/users/{user_id}/role")
def assign_user_role(
    user_id: int,
    payload: RoleAssignRequest,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
):
    target_role = payload.role_name.strip().upper()
    if target_role not in VALID_ROLES:
        raise HTTPException(status_code=400, detail=f"Invalid role. Allowed: {', '.join(VALID_ROLES)}")
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    old_role = target.role_name
    target.role_name = target_role
    target.token_version += 1
    write_audit_log(
        db,
        action="ROLE_CHANGED",
        entity_type="User",
        entity_id=str(user_id),
        user=current_user,
        metadata={"old_role": old_role, "new_role": target_role},
    )
    db.commit()
    return {"id": target.id, "email": target.email, "role": target.role_name}


@router.patch("/users/{user_id}/status")
def set_user_active_status(
    user_id: int,
    payload: StatusUpdateRequest,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
):
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if target.id == current_user.id and not payload.is_active:
        raise HTTPException(status_code=400, detail="Administrators cannot deactivate their own active session.")
    target.is_active = payload.is_active
    target.token_version += 1
    write_audit_log(
        db,
        action="ACCOUNT_STATUS_CHANGED",
        entity_type="User",
        entity_id=str(user_id),
        user=current_user,
        metadata={"is_active": payload.is_active},
    )
    db.commit()
    return {"id": target.id, "is_active": target.is_active}


@router.get("/audit")
def list_audit_logs(
    limit: int = 100,
    current_user: User = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
):
    logs = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(min(limit, 500)).all()
    return [
        {
            "id": l.id,
            "actor_user_id": l.actor_user_id,
            "actor_role": l.actor_role,
            "action": l.action,
            "entity_type": l.entity_type,
            "entity_id": l.entity_id,
            "ip_address": l.ip_address,
            "metadata": l.metadata_json,
            "created_at": l.created_at.isoformat() if l.created_at else None,
        }
        for l in logs
    ]
