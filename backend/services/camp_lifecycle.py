"""
Automatic Date & Time Camp Lifecycle Synchronization Service.
- Administrators manually choose among: UPCOMING, REGISTRATION_OPEN, REGISTRATION_CLOSED.
- Other operational lifecycle transitions (IN_PROGRESS during camp date/hours and COMPLETED after camp end time) update automatically from date & time.
"""

from datetime import datetime, time as dtime, timedelta, timezone
from typing import Any, Optional
import uuid
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from config import DEFAULT_TIMEZONE
from db_models import HealthCamp, PatientProfile, Registration, StaffAssignment, User


def parse_camp_hhmm(raw: Optional[str], fallback: dtime) -> dtime:
    try:
        parts = str(raw or "").strip().split(":")
        hh = max(0, min(23, int(parts[0])))
        mm = max(0, min(59, int(parts[1])))
        return dtime(hour=hh, minute=mm)
    except Exception:
        return fallback


def compute_camp_status_for_now(
    camp: HealthCamp,
    now_dt: Optional[datetime] = None,
) -> str:
    """Compute effective camp status from camp_date, start_time, end_time, and current local time."""
    if camp.status in ("CANCELLED", "DRAFT"):
        return camp.status

    tz = ZoneInfo(DEFAULT_TIMEZONE)
    cur = now_dt or datetime.now(tz)
    st = parse_camp_hhmm(camp.start_time, dtime(9, 0))
    et = parse_camp_hhmm(camp.end_time, dtime(17, 0))

    start_dt = datetime.combine(camp.camp_date, st, tzinfo=tz)
    end_dt = datetime.combine(camp.camp_date, et, tzinfo=tz)
    if end_dt <= start_dt:
        end_dt = start_dt + timedelta(hours=1)

    if cur >= end_dt:
        return "COMPLETED"
    if start_dt <= cur < end_dt:
        if camp.status == "REGISTRATION_CLOSED":
            return "REGISTRATION_CLOSED"
        return "IN_PROGRESS"

    # Future camp (before scheduled start_dt): recover if previously auto-completed
    if camp.status == "COMPLETED":
        return "UPCOMING"
    return camp.status


def sync_camp_statuses(db: Session, commit_changes: bool = True) -> int:
    """Synchronize persisted camp statuses against current local date & time."""
    tz = ZoneInfo(DEFAULT_TIMEZONE)
    now_dt = datetime.now(tz)
    changed = 0
    for camp in db.query(HealthCamp).all():
        target = compute_camp_status_for_now(camp, now_dt=now_dt)
        if target != camp.status:
            camp.status = target
            changed += 1
    if changed and commit_changes:
        db.commit()
    return changed


def find_duplicate_camp_registration(
    db: Session,
    camp_id: Optional[int],
    clean_mobile: str,
    current_user: Optional[User] = None,
) -> Optional[Registration]:
    """
    Ensure a patient can register across multiple different camps, but never twice in the same camp.
    Checks both active mobile_number and authenticated patient user_id on the target camp_id.
    """
    if not camp_id:
        return None
    if current_user and current_user.role_name == "PATIENT":
        by_user = (
            db.query(Registration)
            .filter(
                Registration.camp_id == camp_id,
                Registration.user_id == current_user.id,
                Registration.status != "CANCELLED",
            )
            .first()
        )
        if by_user:
            return by_user

    return (
        db.query(Registration)
        .filter(
            Registration.camp_id == camp_id,
            Registration.mobile_number == clean_mobile,
            Registration.status != "CANCELLED",
        )
        .first()
    )


def sync_profile_from_registration(
    profile: Optional[PatientProfile],
    full_name: str,
    age: Optional[int],
    gender: Optional[str],
    mobile_number: str,
    address: str,
    additional_details: Optional[str] = None,
) -> None:
    """Persist missing demographic/operational details back onto PatientProfile for future auto-fill."""
    if not profile:
        return
    if full_name and not profile.full_name:
        profile.full_name = full_name
    if age is not None and profile.age is None:
        profile.age = int(age)
    if gender and not profile.gender:
        profile.gender = gender
    if mobile_number and not profile.mobile_number:
        profile.mobile_number = mobile_number
    if address and not profile.address:
        profile.address = address
    notes = (additional_details or "").strip()
    if notes and notes.lower() not in ("none", "none reported", "na", "n/a", "कोई नहीं"):
        if not profile.allergies:
            profile.allergies = notes[:250]


def resolve_or_create_patient_profile_for_registration(
    db: Session,
    current_user: Optional[Any],
    full_name: str,
    age: Optional[int],
    gender: Optional[str],
    mobile_number: str,
    address: str,
    additional_details: Optional[str] = None,
    explicit_profile_id: Optional[int] = None,
) -> PatientProfile:
    """Match an existing PatientProfile by participant name or create a distinct profile instead of aliasing another person."""
    normalized_name = " ".join((full_name or "").strip().split())
    target_name = normalized_name.title() if normalized_name else ""
    name_key = normalized_name.lower()
    clean_mobile = (mobile_number or "").strip()

    def _matches_name(prof: PatientProfile) -> bool:
        existing = " ".join((prof.full_name or "").strip().split()).lower()
        return not name_key or not existing or existing == name_key

    if explicit_profile_id and current_user:
        explicit = db.query(PatientProfile).filter(PatientProfile.id == explicit_profile_id).first()
        can_use = bool(
            explicit
            and (
                getattr(current_user, "role_name", None) in ("ADMIN", "DOCTOR")
                or explicit.owner_user_id == current_user.id
                or explicit.guardian_user_id == current_user.id
            )
        )
        if can_use and _matches_name(explicit):
            sync_profile_from_registration(
                explicit,
                full_name=target_name or explicit.full_name,
                age=age,
                gender=gender,
                mobile_number=clean_mobile,
                address=(address or "").strip(),
                additional_details=additional_details,
            )
            return explicit

    if current_user:
        owned = (
            db.query(PatientProfile)
            .filter(
                (PatientProfile.owner_user_id == current_user.id)
                | (PatientProfile.guardian_user_id == current_user.id)
            )
            .order_by(PatientProfile.id.asc())
            .all()
        )
        matched = next(
            (p for p in owned if name_key and " ".join((p.full_name or "").strip().split()).lower() == name_key),
            None,
        )
        if not matched:
            matched = next(
                (p for p in owned if p.relationship_to_owner == "SELF" and not (p.full_name or "").strip()),
                None,
            )
        if matched:
            sync_profile_from_registration(
                matched,
                full_name=target_name or matched.full_name,
                age=age,
                gender=gender,
                mobile_number=clean_mobile,
                address=(address or "").strip(),
                additional_details=additional_details,
            )
            return matched

        has_self = any(p.relationship_to_owner == "SELF" for p in owned)
        created = PatientProfile(
            patient_uid=f"PAT-{uuid.uuid4().hex[:6].upper()}",
            owner_user_id=current_user.id,
            full_name=target_name or (getattr(current_user, "full_name", None) or "Participant"),
            age=int(age) if age is not None else None,
            gender=gender,
            mobile_number=clean_mobile,
            address=(address or "").strip(),
            relationship_to_owner="DEPENDENT" if has_self else "SELF",
            is_demo_seed=False,
        )
        sync_profile_from_registration(
            created,
            full_name=created.full_name,
            age=age,
            gender=gender,
            mobile_number=clean_mobile,
            address=(address or "").strip(),
            additional_details=additional_details,
        )
        db.add(created)
        db.flush()
        return created

    # Anonymous registration: reuse matching mobile + case-insensitive name, or create an unowned profile.
    candidates = db.query(PatientProfile).filter(PatientProfile.mobile_number == clean_mobile).all()
    anon_match = next(
        (p for p in candidates if not name_key or " ".join((p.full_name or "").strip().split()).lower() == name_key),
        None,
    )
    if anon_match:
        sync_profile_from_registration(
            anon_match,
            full_name=target_name or anon_match.full_name,
            age=age,
            gender=gender,
            mobile_number=clean_mobile,
            address=(address or "").strip(),
            additional_details=additional_details,
        )
        return anon_match

    created = PatientProfile(
        patient_uid=f"PAT-{uuid.uuid4().hex[:6].upper()}",
        owner_user_id=None,
        full_name=target_name or "Participant",
        age=int(age) if age is not None else None,
        gender=gender,
        mobile_number=clean_mobile,
        address=(address or "").strip(),
        relationship_to_owner="SELF",
        is_demo_seed=False,
    )
    sync_profile_from_registration(
        created,
        full_name=created.full_name,
        age=age,
        gender=gender,
        mobile_number=clean_mobile,
        address=(address or "").strip(),
        additional_details=additional_details,
    )
    db.add(created)
    db.flush()
    return created


def compute_queue_wait_summary(
    tokens: list[Any],
    dept_avg_map: Optional[dict[tuple[int, str], int]] = None,
    now_utc: Optional[datetime] = None,
) -> dict[int, dict[str, int]]:
    """
    Calculate operational Est. Wait minutes for every queue token in (camp_id, department_name).
    - Uses department configured avg_consult_minutes blended with observed completed consult durations.
    - Accounts for active IN_CONSULTATION / CALLED tokens occupying the station desk and manual priorities.
    - Returns 0 min for active-desk (CALLED, IN_CONSULTATION) and finished/cancelled tokens.
    """
    cur_utc = now_utc or datetime.now(timezone.utc)
    dept_cfg = dept_avg_map or {}
    priority_rank = {"URGENT_MANUAL": 3, "PRIORITY": 2, "NORMAL": 1}

    by_dept: dict[tuple[int, str], list[Any]] = {}
    for tok in tokens:
        by_dept.setdefault((tok.camp_id, tok.department_name), []).append(tok)

    result: dict[int, dict[str, int]] = {}
    for (cid, dept_name), d_tokens in by_dept.items():
        base_avg = max(2, int(dept_cfg.get((cid, dept_name), 10) or 10))
        observed_mins: list[float] = []
        for t in d_tokens:
            if t.status in ("COMPLETED", "CONSULTATION_COMPLETED", "PHARMACY_PENDING") and t.completed_at:
                start_ts = t.started_at or t.called_at
                if start_ts:
                    s_u = start_ts if start_ts.tzinfo else start_ts.replace(tzinfo=timezone.utc)
                    c_u = t.completed_at if t.completed_at.tzinfo else t.completed_at.replace(tzinfo=timezone.utc)
                    mins = (c_u - s_u).total_seconds() / 60.0
                    if 1.0 <= mins <= 60.0:
                        observed_mins.append(mins)

        if observed_mins:
            obs_avg = sum(observed_mins) / len(observed_mins)
            dept_pace = max(2, int(round((base_avg + obs_avg) / 2.0)))
        else:
            dept_pace = base_avg

        in_consult = [t for t in d_tokens if t.status in ("IN_CONSULTATION", "CALLED")]
        active_rem_mins = 0
        if in_consult:
            primary_active = next((t for t in in_consult if t.status == "IN_CONSULTATION"), in_consult[0])
            if primary_active.status == "IN_CONSULTATION" and primary_active.started_at:
                s_u = primary_active.started_at if primary_active.started_at.tzinfo else primary_active.started_at.replace(tzinfo=timezone.utc)
                elapsed = max(0.0, (cur_utc - s_u).total_seconds() / 60.0)
                active_rem_mins = max(2, int(round(dept_pace - elapsed)))
            else:
                active_rem_mins = dept_pace

        waiting = sorted(
            [t for t in d_tokens if t.status in ("REGISTERED", "CHECKED_IN", "WAITING")],
            key=lambda t: (-priority_rank.get(t.priority_level, 1), t.sequence_num, t.id),
        )

        busy_slots = 1 if in_consult else 0
        for idx, wt in enumerate(waiting):
            ahead = busy_slots + idx
            est_mins = (active_rem_mins if busy_slots else 0) + (idx * dept_pace)
            result[wt.id] = {
                "patients_ahead": ahead,
                "queue_position": ahead + 1,
                "estimated_wait_minutes": est_mins,
                "dept_pace_minutes": dept_pace,
            }

        for tok in d_tokens:
            if tok.id not in result:
                result[tok.id] = {
                    "patients_ahead": 0,
                    "queue_position": 0,
                    "estimated_wait_minutes": 0,
                    "dept_pace_minutes": dept_pace,
                }

    return result


SPECIALIST_AFFINITY_MAP = {
    "eye": ("eye", "ophthalm", "optom", "vision", "cataract", "glaucoma", "retina"),
    "dental": ("dent", "oral", "tooth", "teeth", "gum", "orthodont"),
    "blood_pressure": ("cardio", "blood pressure", "hypertension", "bp", "vascular", "heart"),
    "diabetes": ("diabet", "endocrin", "sugar", "glucose", "insulin", "metabolic", "thyroid"),
    "general": ("general", "internal", "family", "physician", "mbbs", "primary"),
}


def _detect_illness_buckets(health_service: str, symptoms: Optional[str] = None) -> list[str]:
    text = f"{health_service or ''} {symptoms or ''}".lower()
    buckets: list[str] = []
    if any(k in text for k in ("eye", "vision", "blur", "sight", "spectacle", "cataract", "neetr", "आंख")):
        buckets.append("eye")
    if any(k in text for k in ("dental", "tooth", "teeth", "gum", "cavity", "oral", "दांत")):
        buckets.append("dental")
    if any(k in text for k in ("blood pressure", "bp", "hypertension", "heart", "chest", "cardio", "palpitation", "बीपी", "रक्तचाप")):
        buckets.append("blood_pressure")
    if any(k in text for k in ("diabetes", "sugar", "glucose", "insulin", "endocrin", "शुगर", "मधुमेह")):
        buckets.append("diabetes")
    if any(k in text for k in ("general", "fever", "cough", "cold", "weakness", "headache", "बुखार")) or not buckets:
        buckets.append("general")
    return buckets


def match_specialist_doctor(
    db: Session,
    camp_id: Optional[int],
    health_service: str,
    symptoms: Optional[str] = None,
    explicit_doctor_id: Optional[int] = None,
) -> Optional[User]:
    """
    Match the best active DOCTOR for a patient's illness/service & camp:
    - Honors explicit_doctor_id if selected by Admin at check-in.
    - Scores doctors by medical specialty affinity (Ophthalmology, Cardiology, Diabetology, Dentistry, General Medicine).
    - Breaks ties cleanly in favor of doctors assigned to the target camp.
    """
    if explicit_doctor_id:
        explicit_doc = (
            db.query(User)
            .filter(User.id == explicit_doctor_id, User.role_name == "DOCTOR", User.is_active.is_(True))
            .first()
        )
        if explicit_doc:
            return explicit_doc

    doctors = (
        db.query(User)
        .filter(User.role_name == "DOCTOR", User.is_active.is_(True))
        .order_by(User.id.asc())
        .all()
    )
    if not doctors:
        return None

    camp_doc_ids: set[int] = set()
    if camp_id:
        camp_doc_ids = {
            sa.user_id
            for sa in db.query(StaffAssignment)
            .filter(StaffAssignment.camp_id == camp_id, StaffAssignment.assigned_role == "DOCTOR")
            .all()
        }

    buckets = _detect_illness_buckets(health_service, symptoms)
    primary_bucket = buckets[0]

    best_doc: Optional[User] = None
    best_score = -1
    for doc in doctors:
        spec = (doc.specialty or "").lower()
        score = 0
        # Primary illness bucket match gets highest weight
        if any(kw in spec for kw in SPECIALIST_AFFINITY_MAP.get(primary_bucket, ())):
            score += 20
        # Secondary symptom/service bucket match
        for b in buckets[1:]:
            if any(kw in spec for kw in SPECIALIST_AFFINITY_MAP.get(b, ())):
                score += 10
        # Direct health-service token overlap (e.g. 'cardiology' or 'dental')
        for tok in (health_service or "").lower().split():
            if len(tok) >= 3 and tok != "check" and tok != "checkup" and tok in spec:
                score += 8
        # Prefer doctors specifically assigned to this camp when specialties tie
        if doc.id in camp_doc_ids:
            score += 5
        if score > best_score:
            best_score = score
            best_doc = doc

    return best_doc or doctors[0]
