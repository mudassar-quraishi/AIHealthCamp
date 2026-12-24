"""
Normalized relational database models for CampPulse AI 2.0.
Covers Identity/RBAC, Health Camps, Patient Profiles, Registrations, QR Check-ins,
Live Queues, Consultations, Prescriptions & AI Extraction, Verified Medicine Catalog,
Medication Schedules & Adherence, Persistent Notifications, Pharmacy Inventory,
UiPath RPA Jobs/Logs, and Exception Management.
"""

from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


# ==============================================================================
# 1. IDENTITY, RBAC, AUDIT & SETTINGS
# ==============================================================================


class Role(Base):
    __tablename__ = "roles"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(50), unique=True, nullable=False)  # ADMIN, DOCTOR, PATIENT
    description = Column(String(255), nullable=True)


class Permission(Base):
    __tablename__ = "permissions"

    id = Column(Integer, primary_key=True)
    code = Column(String(100), unique=True, nullable=False)
    description = Column(String(255), nullable=True)


class RolePermission(Base):
    __tablename__ = "role_permissions"
    __table_args__ = (UniqueConstraint("role_id", "permission_id", name="uq_role_perm"),)

    id = Column(Integer, primary_key=True)
    role_id = Column(Integer, ForeignKey("roles.id", ondelete="CASCADE"), nullable=False)
    permission_id = Column(Integer, ForeignKey("permissions.id", ondelete="CASCADE"), nullable=False)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(160), unique=True, nullable=False, index=True)
    full_name = Column(String(120), nullable=False)
    phone = Column(String(20), nullable=True, index=True)
    password_hash = Column(String(255), nullable=False)
    role_name = Column(String(50), nullable=False, default="PATIENT", index=True)
    specialty = Column(String(120), nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    is_demo_seed = Column(Boolean, default=False, nullable=False)
    token_version = Column(Integer, default=1, nullable=False)
    preferred_language = Column(String(10), default="en", nullable=False)
    timezone = Column(String(64), default="Asia/Kolkata", nullable=False)
    notification_preferences = Column(
        JSON,
        default=lambda: {
            "in_app": True,
            "browser_push": True,
            "email": True,
            "whatsapp": False,
            "lock_screen_hide_medicine": False,
            "caregiver_alerts": False,
        },
        nullable=False,
    )
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    actor_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    actor_role = Column(String(50), nullable=True)
    action = Column(String(100), nullable=False, index=True)
    entity_type = Column(String(80), nullable=False, index=True)
    entity_id = Column(String(80), nullable=True, index=True)
    ip_address = Column(String(64), nullable=True)
    metadata_json = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class ConsentRecord(Base):
    __tablename__ = "consent_records"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    patient_profile_id = Column(Integer, ForeignKey("patient_profiles.id", ondelete="CASCADE"), nullable=True, index=True)
    consent_type = Column(String(80), nullable=False)  # REGISTRATION, PRESCRIPTION_AI, CAREGIVER_ALERTS, REMINDERS
    granted = Column(Boolean, default=True, nullable=False)
    consent_text = Column(Text, nullable=True)
    granted_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    revoked_at = Column(DateTime(timezone=True), nullable=True)


class ApplicationSetting(Base):
    __tablename__ = "application_settings"

    key = Column(String(100), primary_key=True)
    value_json = Column(JSON, nullable=True)
    description = Column(String(255), nullable=True)
    updated_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


# ==============================================================================
# 2. PATIENT PROFILES & FAMILY CARE PERMISSIONS
# ==============================================================================


class PatientProfile(Base):
    __tablename__ = "patient_profiles"

    id = Column(Integer, primary_key=True, index=True)
    patient_uid = Column(String(40), unique=True, nullable=False, index=True)
    owner_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    full_name = Column(String(120), nullable=False)
    age = Column(Integer, nullable=True)
    date_of_birth = Column(Date, nullable=True)
    gender = Column(String(20), nullable=True)
    mobile_number = Column(String(20), nullable=False, index=True)
    address = Column(String(255), nullable=True)
    relationship_to_owner = Column(String(40), default="SELF", nullable=False)  # SELF, PARENT, CHILD, SPOUSE, DEPENDENT
    guardian_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    blood_group = Column(String(10), nullable=True)
    allergies = Column(Text, nullable=True)
    preferred_language = Column(String(10), default="en", nullable=False)
    timezone = Column(String(64), default="Asia/Kolkata", nullable=False)
    is_demo_seed = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class FamilyPermission(Base):
    __tablename__ = "family_permissions"
    __table_args__ = (UniqueConstraint("patient_profile_id", "caregiver_user_id", name="uq_family_perm"),)

    id = Column(Integer, primary_key=True)
    patient_profile_id = Column(Integer, ForeignKey("patient_profiles.id", ondelete="CASCADE"), nullable=False)
    caregiver_user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    relationship_label = Column(String(40), nullable=False)
    can_view_prescriptions = Column(Boolean, default=True, nullable=False)
    can_manage_reminders = Column(Boolean, default=True, nullable=False)
    can_receive_alerts = Column(Boolean, default=False, nullable=False)
    consent_granted = Column(Boolean, default=True, nullable=False)
    revoked_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


# ==============================================================================
# 3. HEALTH CAMPS, DEPARTMENTS & STAFF ASSIGNMENTS
# ==============================================================================


class HealthCamp(Base):
    __tablename__ = "health_camps"

    id = Column(Integer, primary_key=True, index=True)
    camp_code = Column(String(40), unique=True, nullable=False, index=True)
    name = Column(String(160), nullable=False)
    description = Column(Text, nullable=True)
    location = Column(String(255), nullable=False)
    city = Column(String(100), nullable=True)
    camp_date = Column(Date, nullable=False, index=True)
    start_time = Column(String(20), nullable=False, default="09:00")
    end_time = Column(String(20), nullable=False, default="17:00")
    capacity = Column(Integer, nullable=False, default=200)
    services_offered = Column(JSON, nullable=False, default=list)
    status = Column(String(32), nullable=False, default="UPCOMING", index=True)
    # Allowed: DRAFT, UPCOMING, REGISTRATION_OPEN, REGISTRATION_CLOSED, IN_PROGRESS, COMPLETED, CANCELLED
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    is_demo_seed = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    departments = relationship("CampDepartment", back_populates="camp", cascade="all, delete-orphan")


class CampDepartment(Base):
    __tablename__ = "camp_departments"
    __table_args__ = (UniqueConstraint("camp_id", "name", name="uq_camp_dept_name"),)

    id = Column(Integer, primary_key=True)
    camp_id = Column(Integer, ForeignKey("health_camps.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(100), nullable=False)
    room_or_bay = Column(String(60), nullable=True)
    avg_consult_minutes = Column(Integer, default=10, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)

    camp = relationship("HealthCamp", back_populates="departments")


class StaffAssignment(Base):
    __tablename__ = "staff_assignments"
    __table_args__ = (UniqueConstraint("camp_id", "user_id", name="uq_camp_staff"),)

    id = Column(Integer, primary_key=True)
    camp_id = Column(Integer, ForeignKey("health_camps.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    department_id = Column(Integer, ForeignKey("camp_departments.id", ondelete="SET NULL"), nullable=True)
    assigned_role = Column(String(50), nullable=False)
    assigned_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


# ==============================================================================
# 4. REGISTRATIONS, CHECK-INS & LIVE QUEUE
# ==============================================================================


class Registration(Base):
    __tablename__ = "registrations"
    __table_args__ = (
        Index("ix_reg_camp_mobile", "camp_id", "mobile_number"),
    )

    id = Column(Integer, primary_key=True, index=True)
    request_id = Column(String(40), unique=True, nullable=False, index=True)  # e.g., req_abcd1234
    registration_code = Column(String(40), unique=True, nullable=True, index=True)  # e.g., HC20260006 (assigned after RPA)
    camp_id = Column(Integer, ForeignKey("health_camps.id", ondelete="SET NULL"), nullable=True, index=True)
    patient_profile_id = Column(Integer, ForeignKey("patient_profiles.id", ondelete="SET NULL"), nullable=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)

    full_name = Column(String(120), nullable=False)
    age = Column(Integer, nullable=False)
    gender = Column(String(20), nullable=False)
    mobile_number = Column(String(20), nullable=False, index=True)
    address = Column(String(255), nullable=False)
    health_service = Column(String(100), nullable=False)
    symptoms = Column(Text, nullable=True)
    consent_accepted = Column(Boolean, default=True, nullable=False)
    registration_source = Column(String(30), default="CONVERSATIONAL_AI", nullable=False)  # CONVERSATIONAL_AI, MANUAL_FORM, PAPER_OCR

    status = Column(String(32), default="PENDING_RPA", nullable=False, index=True)
    # Statuses: PENDING_RPA, RPA_PROCESSING, REGISTERED, CHECKED_IN, COMPLETED, FAILED, CANCELLED
    rpa_verified = Column(Boolean, default=False, nullable=False)
    excel_row_number = Column(Integer, nullable=True)
    confirmation_file = Column(String(255), nullable=True)
    qr_token = Column(String(255), unique=True, nullable=True, index=True)

    is_demo_seed = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class CheckIn(Base):
    __tablename__ = "check_ins"

    id = Column(Integer, primary_key=True)
    registration_id = Column(Integer, ForeignKey("registrations.id", ondelete="CASCADE"), unique=True, nullable=False)
    camp_id = Column(Integer, ForeignKey("health_camps.id", ondelete="CASCADE"), nullable=False, index=True)
    checked_in_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    check_in_method = Column(String(30), default="QR_SCAN", nullable=False)  # QR_SCAN, MANUAL_ID
    checked_in_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class QueueToken(Base):
    __tablename__ = "queue_tokens"

    id = Column(Integer, primary_key=True, index=True)
    camp_id = Column(Integer, ForeignKey("health_camps.id", ondelete="CASCADE"), nullable=False, index=True)
    department_name = Column(String(100), nullable=False, index=True)
    registration_id = Column(Integer, ForeignKey("registrations.id", ondelete="CASCADE"), nullable=False, index=True)
    patient_profile_id = Column(Integer, ForeignKey("patient_profiles.id", ondelete="SET NULL"), nullable=True)
    assigned_doctor_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)

    token_number = Column(String(30), nullable=False, index=True)  # e.g., GEN-001, BP-002
    sequence_num = Column(Integer, nullable=False)
    priority_level = Column(String(20), default="NORMAL", nullable=False)  # NORMAL, PRIORITY, URGENT_MANUAL (manual staff assignment only)
    status = Column(String(32), default="WAITING", nullable=False, index=True)
    # Statuses: REGISTERED, CHECKED_IN, WAITING, CALLED, IN_CONSULTATION, CONSULTATION_COMPLETED, PHARMACY_PENDING, COMPLETED, CANCELLED
    called_at = Column(DateTime(timezone=True), nullable=True)
    started_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


# ==============================================================================
# 5. CONSULTATIONS, PRESCRIPTION INTELLIGENCE & MEDICINE CATALOG
# ==============================================================================


class Consultation(Base):
    __tablename__ = "consultations"

    id = Column(Integer, primary_key=True, index=True)
    camp_id = Column(Integer, ForeignKey("health_camps.id", ondelete="SET NULL"), nullable=True, index=True)
    registration_id = Column(Integer, ForeignKey("registrations.id", ondelete="SET NULL"), nullable=True, index=True)
    patient_profile_id = Column(Integer, ForeignKey("patient_profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    doctor_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=False, index=True)

    chief_complaint = Column(Text, nullable=True)
    vitals_json = Column(JSON, nullable=True)  # bp, pulse, temp, blood_sugar, weight, spo2
    observations = Column(Text, nullable=True)
    clinical_notes = Column(Text, nullable=True)
    diagnosis = Column(String(255), nullable=True)
    recommended_tests = Column(JSON, default=list, nullable=False)
    follow_up_date = Column(Date, nullable=True)
    status = Column(String(32), default="COMPLETED", nullable=False)
    is_demo_seed = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class MedicineCatalog(Base):
    __tablename__ = "medicine_catalog"

    id = Column(Integer, primary_key=True, index=True)
    brand_name = Column(String(140), nullable=False, index=True)
    generic_name = Column(String(140), nullable=False, index=True)
    active_ingredient = Column(String(180), nullable=False)
    strength = Column(String(60), nullable=True)
    dosage_form = Column(String(60), nullable=True)  # Tablet, Capsule, Syrup, Drops, Inhaler
    category = Column(String(100), nullable=False)
    rxnorm_cui = Column(String(40), nullable=True)

    general_uses_en = Column(Text, nullable=False)
    general_uses_hi = Column(Text, nullable=False)
    how_it_works_en = Column(Text, nullable=False)
    how_it_works_hi = Column(Text, nullable=False)
    common_side_effects_en = Column(Text, nullable=False)
    common_side_effects_hi = Column(Text, nullable=False)
    precautions_en = Column(Text, nullable=False)
    precautions_hi = Column(Text, nullable=False)
    storage_instructions_en = Column(String(255), nullable=True)
    storage_instructions_hi = Column(String(255), nullable=True)

    source_name = Column(String(120), nullable=False, default="Curated Formulary / openFDA / RxNorm Reference")
    source_url = Column(String(255), nullable=True)
    source_retrieved_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    is_verified = Column(Boolean, default=True, nullable=False)
    unit_price = Column(Float, default=0.0, nullable=False)


class MedicineInfoSource(Base):
    __tablename__ = "medicine_info_sources"

    id = Column(Integer, primary_key=True)
    medicine_id = Column(Integer, ForeignKey("medicine_catalog.id", ondelete="CASCADE"), nullable=False, index=True)
    provider = Column(String(60), nullable=False)  # RXNORM, OPENFDA, DAILYMED, LOCAL_FORMULARY
    external_id = Column(String(100), nullable=True)
    raw_summary = Column(JSON, nullable=True)
    retrieved_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Prescription(Base):
    __tablename__ = "prescriptions"

    id = Column(Integer, primary_key=True, index=True)
    prescription_uid = Column(String(40), unique=True, nullable=False, index=True)
    patient_profile_id = Column(Integer, ForeignKey("patient_profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    consultation_id = Column(Integer, ForeignKey("consultations.id", ondelete="SET NULL"), nullable=True)
    camp_id = Column(Integer, ForeignKey("health_camps.id", ondelete="SET NULL"), nullable=True)
    source_type = Column(String(30), default="UPLOADED_IMAGE", nullable=False)  # DOCTOR_DIGITAL, UPLOADED_IMAGE

    doctor_name = Column(String(120), nullable=True)
    clinic_or_hospital = Column(String(160), nullable=True)
    prescription_date = Column(Date, nullable=True)
    follow_up_date = Column(Date, nullable=True)
    clinical_summary = Column(Text, nullable=True)

    # Medical verification status MUST remain strictly separate from RPA automation status
    status = Column(String(32), default="UPLOADED", nullable=False, index=True)
    # Allowed: UPLOADED, QUEUED, PROCESSING, EXTRACTION_COMPLETED, VERIFICATION_REQUIRED, VERIFIED, SCHEDULE_PENDING, SCHEDULE_ACTIVE, COMPLETED, FAILED, REJECTED
    automation_status = Column(String(32), default="NOT_STARTED", nullable=False)
    verified_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    verified_at = Column(DateTime(timezone=True), nullable=True)
    verification_notes = Column(Text, nullable=True)
    version = Column(Integer, default=1, nullable=False)

    is_demo_seed = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    documents = relationship("PrescriptionDocument", back_populates="prescription", cascade="all, delete-orphan")
    medicines = relationship("PrescriptionMedicine", back_populates="prescription", cascade="all, delete-orphan")


class PrescriptionDocument(Base):
    __tablename__ = "prescription_documents"

    id = Column(Integer, primary_key=True)
    prescription_id = Column(Integer, ForeignKey("prescriptions.id", ondelete="CASCADE"), nullable=False, index=True)
    original_filename = Column(String(255), nullable=False)
    stored_rel_path = Column(String(255), nullable=False)
    mime_type = Column(String(100), nullable=False)
    file_size_bytes = Column(Integer, nullable=False)
    sha256_hash = Column(String(64), nullable=False, index=True)
    page_count = Column(Integer, default=1, nullable=False)
    rotation_degrees = Column(Integer, default=0, nullable=False)
    quality_assessment = Column(JSON, nullable=True)  # resolution, blur_estimate, warnings
    uploaded_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    uploaded_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    prescription = relationship("Prescription", back_populates="documents")


class PrescriptionExtractionJob(Base):
    __tablename__ = "prescription_extraction_jobs"

    id = Column(Integer, primary_key=True)
    prescription_id = Column(Integer, ForeignKey("prescriptions.id", ondelete="CASCADE"), nullable=False, index=True)
    automation_job_id = Column(Integer, ForeignKey("automation_jobs.id", ondelete="SET NULL"), nullable=True)
    provider_used = Column(String(80), nullable=False)
    raw_structured_json = Column(JSON, nullable=True)
    uncertainty_flags = Column(JSON, default=list, nullable=False)
    processing_ms = Column(Integer, nullable=True)
    status = Column(String(32), default="PENDING", nullable=False)
    error_message = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class PrescriptionMedicine(Base):
    __tablename__ = "prescription_medicines"

    id = Column(Integer, primary_key=True, index=True)
    prescription_id = Column(Integer, ForeignKey("prescriptions.id", ondelete="CASCADE"), nullable=False, index=True)
    catalog_medicine_id = Column(Integer, ForeignKey("medicine_catalog.id", ondelete="SET NULL"), nullable=True, index=True)

    medicine_name = Column(String(160), nullable=True)
    brand_name = Column(String(160), nullable=True)
    generic_name = Column(String(160), nullable=True)
    strength = Column(String(80), nullable=True)
    dosage = Column(String(80), nullable=True)
    route = Column(String(60), nullable=True)
    frequency = Column(String(80), nullable=True)
    frequency_abbreviation = Column(String(20), nullable=True)
    duration_days = Column(Integer, nullable=True)
    duration_text = Column(String(80), nullable=True)
    meal_instruction = Column(String(80), nullable=True)  # BEFORE_MEAL, AFTER_MEAL, WITH_MEAL, BEDTIME, ANY
    special_instructions = Column(Text, nullable=True)
    source_text_snippet = Column(Text, nullable=True)
    is_prn = Column(Boolean, default=False, nullable=False)

    uncertainty_reason = Column(String(255), nullable=True)
    requires_verification = Column(Boolean, default=False, nullable=False)
    is_verified = Column(Boolean, default=False, nullable=False)
    verified_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    prescription = relationship("Prescription", back_populates="medicines")


class PrescriptionRevision(Base):
    __tablename__ = "prescription_revisions"

    id = Column(Integer, primary_key=True)
    prescription_id = Column(Integer, ForeignKey("prescriptions.id", ondelete="CASCADE"), nullable=False, index=True)
    version = Column(Integer, nullable=False)
    reviewer_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    action = Column(String(50), nullable=False)  # EXTRACTED, EDITED, VERIFIED, REJECTED
    snapshot_json = Column(JSON, nullable=False)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


# ==============================================================================
# 6. MEDICATION SCHEDULES, DOSES, ADHERENCE & NOTIFICATIONS
# ==============================================================================


class MedicationSchedule(Base):
    __tablename__ = "medication_schedules"

    id = Column(Integer, primary_key=True, index=True)
    patient_profile_id = Column(Integer, ForeignKey("patient_profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    prescription_id = Column(Integer, ForeignKey("prescriptions.id", ondelete="CASCADE"), nullable=False, index=True)
    prescription_medicine_id = Column(Integer, ForeignKey("prescription_medicines.id", ondelete="CASCADE"), nullable=False)
    catalog_medicine_id = Column(Integer, ForeignKey("medicine_catalog.id", ondelete="SET NULL"), nullable=True)

    medicine_display_name = Column(String(160), nullable=False)
    verified_dosage = Column(String(80), nullable=False)
    frequency_label = Column(String(80), nullable=False)
    frequency_type = Column(String(30), default="DAILY_TIMES", nullable=False)  # DAILY_TIMES, INTERVAL_HOURS, WEEKDAYS, AS_NEEDED
    confirmed_times = Column(JSON, default=list, nullable=False)  # e.g., ["08:00", "20:00"]
    weekdays = Column(JSON, nullable=True)  # [0..6] when WEEKDAYS
    interval_hours = Column(Integer, nullable=True)
    meal_instruction = Column(String(60), nullable=True)
    is_as_needed = Column(Boolean, default=False, nullable=False)
    is_ongoing = Column(Boolean, default=False, nullable=False)

    start_date = Column(Date, nullable=False)
    end_date = Column(Date, nullable=True)
    timezone = Column(String(64), default="Asia/Kolkata", nullable=False)

    verification_status = Column(String(30), default="VERIFIED", nullable=False)
    status = Column(String(30), default="ACTIVE", nullable=False, index=True)  # PENDING_CONFIRMATION, ACTIVE, PAUSED, COMPLETED, CANCELLED
    revision_number = Column(Integer, default=1, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ScheduledDose(Base):
    __tablename__ = "scheduled_doses"
    __table_args__ = (
        UniqueConstraint("schedule_id", "scheduled_at_utc", name="uq_schedule_dose_time"),
    )

    id = Column(Integer, primary_key=True, index=True)
    schedule_id = Column(Integer, ForeignKey("medication_schedules.id", ondelete="CASCADE"), nullable=False, index=True)
    patient_profile_id = Column(Integer, ForeignKey("patient_profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    medicine_display_name = Column(String(160), nullable=False)
    dosage_label = Column(String(80), nullable=False)
    meal_instruction = Column(String(60), nullable=True)

    scheduled_local_date = Column(Date, nullable=False, index=True)
    scheduled_local_time = Column(String(10), nullable=False)  # HH:MM
    slot_label = Column(String(20), nullable=False)  # MORNING, AFTERNOON, EVENING, NIGHT
    scheduled_at_utc = Column(DateTime(timezone=True), nullable=False, index=True)

    status = Column(String(24), default="PENDING", nullable=False, index=True)  # PENDING, REMINDED, TAKEN, MISSED, SNOOZED, CANCELLED
    snoozed_until_utc = Column(DateTime(timezone=True), nullable=True)
    action_taken_at = Column(DateTime(timezone=True), nullable=True)
    reported_source = Column(String(30), nullable=True)  # PATIENT_REPORTED, CLINICIAN_VERIFIED
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class AdherenceRecord(Base):
    __tablename__ = "adherence_records"

    id = Column(Integer, primary_key=True, index=True)
    scheduled_dose_id = Column(Integer, ForeignKey("scheduled_doses.id", ondelete="CASCADE"), nullable=False, index=True)
    patient_profile_id = Column(Integer, ForeignKey("patient_profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    recorded_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    action = Column(String(24), nullable=False)  # TAKEN, MISSED, SNOOZED
    verification_type = Column(String(30), default="PATIENT_REPORTED", nullable=False)
    notes = Column(String(255), nullable=True)
    recorded_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class Notification(Base):
    __tablename__ = "notifications"

    id = Column(Integer, primary_key=True, index=True)
    idempotency_key = Column(String(120), unique=True, nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    patient_profile_id = Column(Integer, ForeignKey("patient_profiles.id", ondelete="SET NULL"), nullable=True)
    scheduled_dose_id = Column(Integer, ForeignKey("scheduled_doses.id", ondelete="SET NULL"), nullable=True, index=True)

    channel = Column(String(30), nullable=False)  # IN_APP, EMAIL, WEB_PUSH, WHATSAPP, LOCAL_TEST_ADAPTER
    category = Column(String(40), nullable=False)  # MEDICATION_REMINDER, FOLLOW_UP, PRESCRIPTION_READY, RPA_ALERT
    title = Column(String(200), nullable=False)
    body = Column(Text, nullable=False)
    is_read = Column(Boolean, default=False, nullable=False)

    status = Column(String(24), default="SCHEDULED", nullable=False, index=True)
    # Allowed: SCHEDULED, QUEUED, SENDING, SENT, DELIVERED, FAILED, RETRYING, CANCELLED
    retry_count = Column(Integer, default=0, nullable=False)
    max_retries = Column(Integer, default=3, nullable=False)
    next_retry_at = Column(DateTime(timezone=True), nullable=True)
    scheduled_for_utc = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    sent_at = Column(DateTime(timezone=True), nullable=True)
    delivered_confirmed = Column(Boolean, default=False, nullable=False)
    dispatched_by = Column(String(40), nullable=True)  # BACKEND_SCHEDULER, UIPATH_ROBOT
    provider_message = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class NotificationAttempt(Base):
    __tablename__ = "notification_attempts"

    id = Column(Integer, primary_key=True)
    notification_id = Column(Integer, ForeignKey("notifications.id", ondelete="CASCADE"), nullable=False, index=True)
    attempt_number = Column(Integer, nullable=False)
    channel = Column(String(30), nullable=False)
    status = Column(String(30), nullable=False)
    provider_response = Column(Text, nullable=True)
    attempted_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class FollowUpAppointment(Base):
    __tablename__ = "follow_up_appointments"

    id = Column(Integer, primary_key=True, index=True)
    patient_profile_id = Column(Integer, ForeignKey("patient_profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    camp_id = Column(Integer, ForeignKey("health_camps.id", ondelete="SET NULL"), nullable=True)
    doctor_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    reason = Column(String(255), nullable=False)
    recommended_tests = Column(JSON, default=list, nullable=False)
    due_date = Column(Date, nullable=False, index=True)
    status = Column(String(30), default="SCHEDULED", nullable=False)  # SCHEDULED, REMINDED, COMPLETED, CANCELLED
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


# ==============================================================================
# 7. PHARMACY INVENTORY, BATCHES & DISPENSING
# ==============================================================================


class InventoryBatch(Base):
    __tablename__ = "inventory_batches"

    id = Column(Integer, primary_key=True, index=True)
    medicine_id = Column(Integer, ForeignKey("medicine_catalog.id", ondelete="CASCADE"), nullable=False, index=True)
    camp_id = Column(Integer, ForeignKey("health_camps.id", ondelete="SET NULL"), nullable=True, index=True)
    batch_number = Column(String(60), nullable=False, index=True)
    supplier = Column(String(120), nullable=True)
    quantity_available = Column(Integer, nullable=False, default=0)
    reorder_threshold = Column(Integer, nullable=False, default=25)
    expiry_date = Column(Date, nullable=False, index=True)
    is_demo_seed = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class InventoryTransaction(Base):
    __tablename__ = "inventory_transactions"

    id = Column(Integer, primary_key=True, index=True)
    batch_id = Column(Integer, ForeignKey("inventory_batches.id", ondelete="CASCADE"), nullable=False, index=True)
    medicine_id = Column(Integer, ForeignKey("medicine_catalog.id", ondelete="CASCADE"), nullable=False)
    tx_type = Column(String(30), nullable=False)  # STOCK_IN, DISPENSE, ADJUSTMENT, ALLOCATION, EXPIRED_WRITE_OFF
    quantity_delta = Column(Integer, nullable=False)
    reference_id = Column(String(60), nullable=True)
    performed_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    notes = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class DispensingRecord(Base):
    __tablename__ = "dispensing_records"

    id = Column(Integer, primary_key=True, index=True)
    prescription_id = Column(Integer, ForeignKey("prescriptions.id", ondelete="CASCADE"), nullable=False, index=True)
    prescription_medicine_id = Column(Integer, ForeignKey("prescription_medicines.id", ondelete="CASCADE"), nullable=False)
    batch_id = Column(Integer, ForeignKey("inventory_batches.id", ondelete="SET NULL"), nullable=False)
    patient_profile_id = Column(Integer, ForeignKey("patient_profiles.id", ondelete="CASCADE"), nullable=False)
    dispensed_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=False)
    quantity_dispensed = Column(Integer, nullable=False)
    dispensed_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


# ==============================================================================
# 8. UIPATH RPA ROBOTS, PERSISTENT JOB QUEUE, LOGS & EXCEPTIONS
# ==============================================================================


class RpaRobot(Base):
    __tablename__ = "rpa_robots"

    id = Column(Integer, primary_key=True)
    robot_id = Column(String(80), unique=True, nullable=False, index=True)
    machine_name = Column(String(120), nullable=True)
    robot_version = Column(String(60), nullable=True)
    capabilities = Column(JSON, default=list, nullable=False)
    status = Column(String(30), default="OFFLINE", nullable=False)  # ONLINE, BUSY, OFFLINE
    last_heartbeat_at = Column(DateTime(timezone=True), nullable=True, index=True)
    current_job_id = Column(String(50), nullable=True)
    registered_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class AutomationJob(Base):
    __tablename__ = "automation_jobs"

    id = Column(Integer, primary_key=True, index=True)
    job_uid = Column(String(50), unique=True, nullable=False, index=True)
    job_type = Column(String(50), nullable=False, index=True)
    # Types: REGISTER_PATIENT, PROCESS_PRESCRIPTION, LOOKUP_MEDICINE, SEND_REMINDER, GENERATE_REPORT, RECONCILE_RECORDS, RECOVER_JOB, PROCESS_PAPER_REGISTRATION
    related_entity_type = Column(String(60), nullable=True)
    related_entity_id = Column(String(60), nullable=True, index=True)
    payload_json = Column(JSON, nullable=False, default=dict)
    priority = Column(Integer, default=5, nullable=False)  # 1 highest .. 10 lowest
    status = Column(String(32), default="QUEUED", nullable=False, index=True)
    # Statuses: PENDING, QUEUED, CLAIMED, RUNNING, COMPLETED, FAILED, RETRYING, REVIEW_REQUIRED, CANCELLED
    idempotency_key = Column(String(120), unique=True, nullable=False, index=True)
    correlation_id = Column(String(64), nullable=False, index=True)

    claimed_by_robot_id = Column(String(80), nullable=True, index=True)
    lease_expires_at = Column(DateTime(timezone=True), nullable=True, index=True)
    retry_count = Column(Integer, default=0, nullable=False)
    max_retries = Column(Integer, default=3, nullable=False)

    error_code = Column(String(60), nullable=True)
    safe_error_description = Column(String(500), nullable=True)
    result_json = Column(JSON, nullable=True)
    execution_duration_ms = Column(Integer, nullable=True)
    is_simulation = Column(Boolean, default=False, nullable=False)

    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    scheduled_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    claimed_at = Column(DateTime(timezone=True), nullable=True)
    started_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)


class AutomationExecutionLog(Base):
    __tablename__ = "automation_execution_logs"

    id = Column(Integer, primary_key=True, index=True)
    job_id = Column(Integer, ForeignKey("automation_jobs.id", ondelete="CASCADE"), nullable=False, index=True)
    job_uid = Column(String(50), nullable=False, index=True)
    level = Column(String(20), default="INFO", nullable=False)  # INFO, WARN, ERROR
    workflow_name = Column(String(100), nullable=True)
    message = Column(Text, nullable=False)
    metadata_json = Column(JSON, nullable=True)
    logged_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class PlatformException(Base):
    __tablename__ = "platform_exceptions"

    id = Column(Integer, primary_key=True, index=True)
    exception_uid = Column(String(50), unique=True, nullable=False, index=True)
    related_job_uid = Column(String(50), nullable=True, index=True)
    module = Column(String(60), nullable=False, index=True)
    category = Column(String(40), nullable=False)  # BUSINESS, SYSTEM, RECOVERABLE, NON_RECOVERABLE, REVIEW_REQUIRED
    severity = Column(String(20), default="MEDIUM", nullable=False)  # LOW, MEDIUM, HIGH, CRITICAL
    error_code = Column(String(60), nullable=False)
    safe_description = Column(String(500), nullable=False)
    assigned_reviewer_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    retry_count = Column(Integer, default=0, nullable=False)
    resolution_status = Column(String(32), default="OPEN", nullable=False, index=True)  # OPEN, IN_REVIEW, RETRIED, RESOLVED, ESCALATED
    resolution_history = Column(JSON, default=list, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)
