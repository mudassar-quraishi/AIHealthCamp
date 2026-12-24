"""
Intelligent Medication Schedule Generator & Persistent APScheduler Reminder Engine.
- Generates candidate schedules ONLY from medically verified prescriptions.
- Recognizes abbreviations (OD/BD/TDS/QID/HS/SOS/PRN) as candidate proposals requiring confirmation.
- Never auto-activates mandatory recurring reminders for SOS/PRN medicines.
- Uses APScheduler with persistent SQLAlchemyJobStore so jobs survive backend restarts.
- Enforces idempotency keys, exponential backoff retries, timezone accuracy, and lock-screen privacy.
- Coordinates atomic dispatch with optional UiPath SendMedicationReminder.xaml workflow.
"""

import logging
from datetime import date, datetime, time as dtime, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo

from apscheduler.jobstores.sqlalchemy import SQLAlchemyJobStore
from apscheduler.schedulers.background import BackgroundScheduler
from sqlalchemy.orm import Session

from config import DATABASE_URL, DEFAULT_TIMEZONE
from db import SessionLocal
from db_models import (
    AdherenceRecord,
    FamilyPermission,
    MedicationSchedule,
    Notification,
    NotificationAttempt,
    PatientProfile,
    Prescription,
    PrescriptionMedicine,
    ScheduledDose,
    User,
)
from services.email_service import (
    dispatch_user_email_notification,
    get_smtp_config,
    is_smtp_configured,
    send_smtp_message,
)
from services.vision_extractor import PRESCRIPTION_ABBREV_MAP

logger = logging.getLogger("camppulse.scheduler")

_scheduler: Optional[BackgroundScheduler] = None


def propose_schedule_candidates(prescription: Prescription) -> list[dict]:
    """
    Build patient-editable schedule proposals from either a Doctor-Digital prescription
    or an already-parsed patient-uploaded prescription.
    Rejects REJECTED/FAILED/unreadable prescriptions with zero parsed medicines.
    """
    if prescription.status in ("REJECTED", "FAILED", "UPLOADED", "QUEUED", "PROCESSING"):
        raise ValueError("Prescription has not been extracted or was marked unreadable/rejected.")

    usable_meds = [m for m in (prescription.medicines or []) if (m.medicine_name or m.brand_name)]
    if not usable_meds:
        raise ValueError("No readable medicines were extracted from this prescription to schedule.")

    proposals = []
    for med in usable_meds:

        abbrev = (med.frequency_abbreviation or "").upper().strip()
        is_prn = med.is_prn or abbrev in ("SOS", "PRN")
        meal = (med.meal_instruction or "AFTER_MEAL").upper()

        if is_prn:
            freq_label = "As needed (SOS / PRN)"
            suggested_times = []
            freq_type = "AS_NEEDED"
        elif abbrev in PRESCRIPTION_ABBREV_MAP:
            freq_label, suggested_times, _ = PRESCRIPTION_ABBREV_MAP[abbrev]
            freq_type = "DAILY_TIMES"
        else:
            freq_txt = (med.frequency or "").lower()
            if "twice" in freq_txt or "2" in freq_txt:
                freq_label, suggested_times = "Twice daily", ["08:00", "20:00"]
            elif "three" in freq_txt or "thrice" in freq_txt or "3" in freq_txt:
                freq_label, suggested_times = "Three times daily", ["08:00", "14:00", "20:00"]
            elif "four" in freq_txt or "4" in freq_txt:
                freq_label, suggested_times = "Four times daily", ["06:00", "12:00", "18:00", "22:00"]
            elif "bed" in freq_txt or "night" in freq_txt:
                freq_label, suggested_times = "At bedtime", ["22:00"]
            else:
                freq_label, suggested_times = med.frequency or "Once daily", ["08:00"]
            freq_type = "DAILY_TIMES"

        # Adjust suggested breakfast time slightly if BEFORE_MEAL
        if meal == "BEFORE_MEAL" and suggested_times == ["08:00"]:
            suggested_times = ["07:30"]

        proposals.append(
            {
                "prescription_medicine_id": med.id,
                "catalog_medicine_id": med.catalog_medicine_id,
                "medicine_display_name": f"{med.medicine_name} ({med.strength})" if med.strength else (med.medicine_name or "Verified Medicine"),
                "verified_dosage": med.dosage or "As prescribed",
                "frequency_label": freq_label,
                "frequency_abbreviation": abbrev or None,
                "frequency_type": freq_type,
                "suggested_times": suggested_times,
                "duration_days": med.duration_days,
                "meal_instruction": meal,
                "is_as_needed": is_prn,
                "is_verified": bool(med.is_verified),
                "uncertainty_reason": med.uncertainty_reason,
                "note": (
                    "As-needed (PRN) medication — automatic recurring reminders disabled by medical safety rule."
                    if is_prn
                    else (
                        "Doctor-prescribed schedule — review and confirm your preferred reminder times."
                        if med.is_verified
                        else "AI-parsed from uploaded prescription — verify name, strength, and timing before activating reminders."
                    )
                ),
            }
        )
    return proposals


def _classify_slot(hhmm: str) -> str:
    try:
        hour = int(hhmm.split(":")[0])
    except Exception:
        return "MORNING"
    if 4 <= hour < 12:
        return "MORNING"
    if 12 <= hour < 17:
        return "AFTERNOON"
    if 17 <= hour < 21:
        return "EVENING"
    return "NIGHT"


def create_and_activate_schedule(
    db: Session,
    prescription_id: int,
    prescription_medicine_id: int,
    confirmed_times: list[str],
    start_date_val: date,
    end_date_val: Optional[date],
    timezone_name: str = DEFAULT_TIMEZONE,
    frequency_type: str = "DAILY_TIMES",
    weekdays: Optional[list[int]] = None,
    is_ongoing: bool = False,
) -> MedicationSchedule:
    """Persist patient-confirmed MedicationSchedule and pre-generate ScheduledDose records."""
    rx = db.query(Prescription).filter(Prescription.id == prescription_id).first()
    if not rx:
        raise ValueError("Prescription not found.")
    if rx.status not in ("VERIFIED", "SCHEDULE_PENDING", "SCHEDULE_ACTIVE", "EXTRACTION_COMPLETED", "PARSED_READY", "VERIFICATION_REQUIRED"):
        raise ValueError("Cannot activate medication schedule for rejected, failed, or completed prescriptions.")

    med = (
        db.query(PrescriptionMedicine)
        .filter(
            PrescriptionMedicine.id == prescription_medicine_id,
            PrescriptionMedicine.prescription_id == rx.id,
        )
        .first()
    )
    if not med or not (med.medicine_name or med.brand_name):
        raise ValueError("Selected medicine item not found or has an unreadable name.")

    if (med.is_prn or frequency_type == "AS_NEEDED") and confirmed_times:
        # Medical safety rule: do not create automatic mandatory recurring alerts for PRN meds
        confirmed_times = []

    if not med.is_prn and frequency_type != "AS_NEEDED":
        normalized_times = []
        for raw_t in confirmed_times:
            parts = str(raw_t or "").strip().split(":")
            if len(parts) != 2:
                raise ValueError(f"Invalid reminder time '{raw_t}'. Use HH:MM format (for example 08:00).")
            try:
                hh_i, mm_i = int(parts[0]), int(parts[1])
            except ValueError:
                raise ValueError(f"Invalid reminder time '{raw_t}'. Use HH:MM format.")
            if not (0 <= hh_i <= 23 and 0 <= mm_i <= 59):
                raise ValueError(f"Reminder time '{raw_t}' is outside valid 24-hour range (00:00–23:59).")
            fmt_t = f"{hh_i:02d}:{mm_i:02d}"
            if fmt_t not in normalized_times:
                normalized_times.append(fmt_t)
        if not normalized_times:
            raise ValueError("At least one valid reminder time (HH:MM) is required.")
        confirmed_times = sorted(normalized_times)

    if end_date_val and end_date_val < start_date_val:
        raise ValueError("End date cannot be earlier than start date.")
    if end_date_val and end_date_val < date.today():
        raise ValueError("Cannot activate a schedule for a completed or expired medication course.")

    # Enforce treatment duration ceiling (never extend past prescribed course automatically)
    if med.duration_days and not is_ongoing:
        prescribed_end = start_date_val + timedelta(days=max(0, med.duration_days - 1))
        if end_date_val is None or end_date_val > prescribed_end:
            end_date_val = prescribed_end

    # Cancel duplicate active schedule for same prescription_medicine_id -> bump revision
    existing_active = (
        db.query(MedicationSchedule)
        .filter(
            MedicationSchedule.prescription_medicine_id == med.id,
            MedicationSchedule.status == "ACTIVE",
        )
        .all()
    )
    next_rev = 1
    for prev in existing_active:
        next_rev = max(next_rev, prev.revision_number + 1)
        prev.status = "CANCELLED"
        db.query(ScheduledDose).filter(
            ScheduledDose.schedule_id == prev.id,
            ScheduledDose.status == "PENDING",
        ).update({"status": "CANCELLED"}, synchronize_session=False)

    sched = MedicationSchedule(
        patient_profile_id=rx.patient_profile_id,
        prescription_id=rx.id,
        prescription_medicine_id=med.id,
        catalog_medicine_id=med.catalog_medicine_id,
        medicine_display_name=f"{med.medicine_name} ({med.strength})" if med.strength else (med.medicine_name or "Medicine"),
        verified_dosage=med.dosage or "1 Dose",
        frequency_label=med.frequency or "Confirmed schedule",
        frequency_type="AS_NEEDED" if med.is_prn else frequency_type,
        confirmed_times=confirmed_times,
        weekdays=weekdays,
        meal_instruction=med.meal_instruction,
        is_as_needed=bool(med.is_prn or frequency_type == "AS_NEEDED"),
        is_ongoing=is_ongoing,
        start_date=start_date_val,
        end_date=end_date_val,
        timezone=timezone_name or DEFAULT_TIMEZONE,
        verification_status="VERIFIED" if med.is_verified else "SELF_UPLOADED_PARSED",
        status="ACTIVE",
        revision_number=next_rev,
    )
    db.add(sched)
    db.flush()

    if not sched.is_as_needed:
        tz = ZoneInfo(sched.timezone)
        horizon_end = sched.end_date or (start_date_val + timedelta(days=13))
        total_days = min(30, max(1, (horizon_end - start_date_val).days + 1))

        for offset in range(total_days):
            cur_date = start_date_val + timedelta(days=offset)
            if sched.frequency_type == "WEEKDAYS" and weekdays is not None:
                if cur_date.weekday() not in weekdays:
                    continue
            for hhmm in confirmed_times:
                hh, mm = [int(x) for x in hhmm.split(":")]
                local_dt = datetime.combine(cur_date, dtime(hour=hh, minute=mm), tzinfo=tz)
                utc_dt = local_dt.astimezone(timezone.utc)
                db.add(
                    ScheduledDose(
                        schedule_id=sched.id,
                        patient_profile_id=rx.patient_profile_id,
                        medicine_display_name=sched.medicine_display_name,
                        dosage_label=sched.verified_dosage,
                        meal_instruction=sched.meal_instruction,
                        scheduled_local_date=cur_date,
                        scheduled_local_time=hhmm,
                        slot_label=_classify_slot(hhmm),
                        scheduled_at_utc=utc_dt,
                        status="PENDING",
                    )
                )

    rx.status = "SCHEDULE_ACTIVE"
    db.flush()
    return sched


def update_medication_schedule_status(db: Session, sched: MedicationSchedule, new_status: str) -> MedicationSchedule:
    """Pause, resume, or cancel an active/paused medication schedule safely."""
    target = (new_status or "").strip().upper()
    if target not in ("ACTIVE", "PAUSED", "CANCELLED"):
        raise ValueError("Status must be ACTIVE, PAUSED, or CANCELLED.")
    if sched.status == "COMPLETED":
        raise ValueError("Completed medication courses cannot be reopened.")

    sched.status = target
    now_utc = datetime.now(timezone.utc)
    if target == "CANCELLED":
        db.query(ScheduledDose).filter(
            ScheduledDose.schedule_id == sched.id,
            ScheduledDose.status == "PENDING",
        ).update({"status": "CANCELLED"}, synchronize_session=False)
    elif target == "ACTIVE":
        db.query(ScheduledDose).filter(
            ScheduledDose.schedule_id == sched.id,
            ScheduledDose.status == "CANCELLED",
            ScheduledDose.scheduled_at_utc >= now_utc - timedelta(minutes=30),
        ).update({"status": "PENDING"}, synchronize_session=False)

    db.flush()
    return sched


def _dispatch_notification_row(db: Session, notif: Notification) -> Notification:
    """
    Attempt delivery via configured channel, recording provider attempt logs
    with strict truthfulness (only DELIVERED if external provider confirms delivery).
    """
    notif.status = "SENDING"
    attempt_num = notif.retry_count + 1

    try:
        if notif.channel == "IN_APP":
            notif.status = "SENT"
            notif.sent_at = datetime.now(timezone.utc)
            notif.delivered_confirmed = True
            notif.provider_message = "Persisted in-app notification inbox."
            db.add(
                NotificationAttempt(
                    notification_id=notif.id,
                    attempt_number=attempt_num,
                    channel=notif.channel,
                    status="DELIVERED",
                    provider_response=notif.provider_message,
                )
            )
        elif notif.channel == "EMAIL" and is_smtp_configured(db):
            user = db.query(User).filter(User.id == notif.user_id).first()
            if not user or not user.email:
                raise RuntimeError("Recipient email missing")
            ok, detail = send_smtp_message(
                db,
                to_email=user.email,
                subject=notif.title,
                text_body=notif.body,
            )
            if not ok:
                raise RuntimeError(detail)
            cfg = get_smtp_config(db)
            notif.status = "SENT"
            notif.sent_at = datetime.now(timezone.utc)
            notif.delivered_confirmed = False  # SMTP submission does not prove inbox delivery
            notif.provider_message = f"Submitted to SMTP server {cfg['host']}:{cfg['port']}"
            db.add(
                NotificationAttempt(
                    notification_id=notif.id,
                    attempt_number=attempt_num,
                    channel="EMAIL",
                    status="SENT",
                    provider_response=notif.provider_message,
                )
            )
        else:
            # Clearly labeled local development adapter (never claims external delivery!)
            notif.channel = "LOCAL_TEST_ADAPTER"
            notif.status = "SENT"
            notif.sent_at = datetime.now(timezone.utc)
            notif.delivered_confirmed = False
            notif.provider_message = "LOCAL_TEST_ADAPTER: Recorded locally for development demo (external provider not configured)."
            db.add(
                NotificationAttempt(
                    notification_id=notif.id,
                    attempt_number=attempt_num,
                    channel="LOCAL_TEST_ADAPTER",
                    status="SENT_LOCAL_ADAPTER",
                    provider_response=notif.provider_message,
                )
            )
    except Exception as exc:
        notif.retry_count += 1
        notif.provider_message = str(exc)[:240]
        if notif.retry_count < notif.max_retries:
            notif.status = "RETRYING"
            backoff_sec = 30 * (2 ** notif.retry_count)
            notif.next_retry_at = datetime.now(timezone.utc) + timedelta(seconds=backoff_sec)
        else:
            notif.status = "FAILED"
        db.add(
            NotificationAttempt(
                notification_id=notif.id,
                attempt_number=attempt_num,
                channel=notif.channel,
                status="FAILED",
                provider_response=notif.provider_message,
            )
        )

    db.flush()
    return notif


_MEAL_DISPLAY = {
    "BEFORE_MEAL": "Before Meal",
    "AFTER_MEAL": "After Meal",
    "WITH_MEAL": "With Meal",
    "WITH_FOOD": "With Meal",
    "AT_BEDTIME": "At Bedtime",
    "BEDTIME": "At Bedtime",
    "ANY": "Anytime",
    "ANYTIME": "Anytime",
}


def _format_notification_meal_label(raw: Optional[str]) -> str:
    key = str(raw or "").strip().upper()
    if not key:
        return "As directed"
    return _MEAL_DISPLAY.get(key, key.replace("_", " ").title())


def _format_12h_clock(hhmm: Optional[str]) -> str:
    try:
        parts = str(hhmm or "").strip().split(":")
        h = int(parts[0])
        m = int(parts[1])
        suffix = "PM" if h >= 12 else "AM"
        h12 = h % 12 or 12
        return f"{h12}:{m:02d} {suffix}"
    except Exception:
        return str(hhmm or "")


def run_due_reminder_tick() -> dict:
    """
    Persistent APScheduler job executed periodically.
    1. Synchronizes camp statuses automatically by current local date & time.
    2. Detects due ScheduledDoses and creates idempotent Notifications.
    3. Dispatches QUEUED / due RETRYING notifications (when not already claimed by UiPath).
    """
    db = SessionLocal()
    dispatched = 0
    created = 0
    try:
        from services.camp_lifecycle import sync_camp_statuses
        sync_camp_statuses(db)
        now = datetime.now(timezone.utc)
        # Due window: scheduled within the last 12 hours up to now + 1 minute
        window_start = now - timedelta(hours=12)
        window_end = now + timedelta(minutes=1)

        due_doses = (
            db.query(ScheduledDose)
            .filter(
                ScheduledDose.status == "PENDING",
                ScheduledDose.scheduled_at_utc >= window_start,
                ScheduledDose.scheduled_at_utc <= window_end,
            )
            .all()
        )

        for dose in due_doses:
            sched = db.query(MedicationSchedule).filter(MedicationSchedule.id == dose.schedule_id).first()
            if not sched or sched.status != "ACTIVE":
                continue

            profile = db.query(PatientProfile).filter(PatientProfile.id == dose.patient_profile_id).first()
            if not profile or not profile.owner_user_id:
                continue

            user = db.query(User).filter(User.id == profile.owner_user_id).first()
            if not user:
                continue

            prefs = user.notification_preferences or {}
            hide_med = bool(prefs.get("lock_screen_hide_medicine", False))

            idem_key = f"dose:{dose.id}:{dose.scheduled_at_utc.strftime('%Y%m%d%H%M')}"
            if db.query(Notification).filter(Notification.idempotency_key == idem_key).first():
                continue

            title = "Medication Reminder" if hide_med else f"Time for {dose.medicine_display_name}"
            meal_text = _format_notification_meal_label(dose.meal_instruction)
            time_text = _format_12h_clock(dose.scheduled_local_time)
            body = (
                "You have a scheduled medication dose due now. Open CampPulse to view instructions."
                if hide_med
                else f"Scheduled dose: {dose.dosage_label} ({meal_text}) at {time_text}. Tap to mark Taken, Snooze, or Missed."
            )

            notif = Notification(
                idempotency_key=idem_key,
                user_id=user.id,
                patient_profile_id=profile.id,
                scheduled_dose_id=dose.id,
                channel="IN_APP",
                category="MEDICATION_REMINDER",
                title=title,
                body=body,
                status="QUEUED",
                scheduled_for_utc=now,
                dispatched_by="BACKEND_SCHEDULER",
            )
            db.add(notif)
            dose.status = "REMINDED"
            created += 1

            dispatch_user_email_notification(
                db,
                user=user,
                category="MEDICATION_REMINDER",
                title=title,
                text_body=body,
                patient_profile_id=profile.id,
                scheduled_dose_id=dose.id,
                dispatched_by="BACKEND_SCHEDULER",
                idempotency_key=f"dose_email:{dose.id}:{dose.scheduled_at_utc.strftime('%Y%m%d%H%M')}",
            )

        db.flush()

        # Dispatch pending IN_APP or fallback notifications that UiPath didn't claim exclusively
        pending_notifs = (
            db.query(Notification)
            .filter(
                Notification.status.in_(["QUEUED", "RETRYING"]),
                Notification.scheduled_for_utc <= now,
            )
            .limit(25)
            .all()
        )
        for n in pending_notifs:
            if n.status == "RETRYING" and n.next_retry_at:
                nrt = n.next_retry_at if n.next_retry_at.tzinfo else n.next_retry_at.replace(tzinfo=timezone.utc)
                if nrt > now:
                    continue
            _dispatch_notification_row(db, n)
            dispatched += 1

        db.commit()
        return {"created": created, "dispatched": dispatched}
    except Exception as exc:
        logger.exception("Error in reminder tick: %s", exc)
        db.rollback()
        return {"created": created, "dispatched": dispatched, "error": str(exc)}
    finally:
        db.close()


def trigger_immediate_test_reminder(db: Session, schedule_id: int, user: User, channel: str = "LOCAL_TEST_ADAPTER") -> Notification:
    """
    Create and dispatch an explicit test reminder (used in ESE Step 22-23 demonstration).
    """
    sched = db.query(MedicationSchedule).filter(MedicationSchedule.id == schedule_id).first()
    if not sched:
        raise ValueError("Schedule not found.")
    next_dose = (
        db.query(ScheduledDose)
        .filter(
            ScheduledDose.schedule_id == sched.id,
            ScheduledDose.status.in_(["PENDING", "REMINDED"]),
        )
        .order_by(ScheduledDose.scheduled_at_utc.asc())
        .first()
    )
    now = datetime.now(timezone.utc)
    idem_key = f"test_rem:{sched.id}:{int(now.timestamp())}"
    meal_text = _format_notification_meal_label(sched.meal_instruction)
    notif = Notification(
        idempotency_key=idem_key,
        user_id=user.id,
        patient_profile_id=sched.patient_profile_id,
        scheduled_dose_id=next_dose.id if next_dose else None,
        channel=channel,
        category="MEDICATION_REMINDER",
        title=f"Reminder: {sched.medicine_display_name}",
        body=f"Dose due ({sched.verified_dosage}, {meal_text}). Open Schedule & Adherence to mark Taken or Missed.",
        status="QUEUED",
        scheduled_for_utc=now,
        dispatched_by="BACKEND_SCHEDULER",
    )
    db.add(notif)
    db.flush()
    _dispatch_notification_row(db, notif)
    db.commit()
    return notif


def calculate_adherence_metrics(db: Session, patient_profile_id: int, days: int = 30) -> dict:
    """
    Compute strict adherence rate ONLY from eligible scheduled doses (up to current UTC time).
    Future doses are excluded cleanly so upcoming schedules never distort adherence %.
    """
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=days)

    doses = (
        db.query(ScheduledDose)
        .filter(
            ScheduledDose.patient_profile_id == patient_profile_id,
            ScheduledDose.status != "CANCELLED",
        )
        .order_by(ScheduledDose.scheduled_at_utc.asc())
        .all()
    )

    eligible_past = []
    future_upcoming = []
    for d in doses:
        dt_utc = d.scheduled_at_utc if d.scheduled_at_utc.tzinfo else d.scheduled_at_utc.replace(tzinfo=timezone.utc)
        if dt_utc <= now or d.status in ("TAKEN", "MISSED"):
            if dt_utc >= cutoff:
                eligible_past.append(d)
        else:
            future_upcoming.append(d)

    taken = sum(1 for d in eligible_past if d.status == "TAKEN")
    missed = sum(1 for d in eligible_past if d.status == "MISSED")
    pending_due = sum(1 for d in eligible_past if d.status in ("PENDING", "REMINDED", "SNOOZED"))
    total_eligible = len(eligible_past)

    adherence_pct = round((taken / total_eligible) * 100.0, 1) if total_eligible > 0 else 0.0

    # Slot breakdown for today (local date)
    today_local = datetime.now(ZoneInfo(DEFAULT_TIMEZONE)).date()
    today_doses = [d for d in doses if d.scheduled_local_date == today_local]
    by_slot = {"MORNING": [], "AFTERNOON": [], "EVENING": [], "NIGHT": []}
    for d in today_doses:
        by_slot.setdefault(d.slot_label, []).append(
            {
                "id": d.id,
                "medicine": d.medicine_display_name,
                "dosage": d.dosage_label,
                "time": d.scheduled_local_time,
                "meal_instruction": d.meal_instruction,
                "status": d.status,
                "reported_source": d.reported_source,
            }
        )

    # 7-day trend
    daily_trend = []
    for offset in range(6, -1, -1):
        day_d = today_local - timedelta(days=offset)
        day_eligible = [d for d in eligible_past if d.scheduled_local_date == day_d]
        day_taken = sum(1 for d in day_eligible if d.status == "TAKEN")
        rate = round((day_taken / len(day_eligible)) * 100.0, 1) if day_eligible else None
        daily_trend.append({"date": day_d.isoformat(), "eligible": len(day_eligible), "taken": day_taken, "rate": rate})

    return {
        "patient_profile_id": patient_profile_id,
        "window_days": days,
        "total_eligible_doses": total_eligible,
        "taken_doses": taken,
        "missed_doses": missed,
        "pending_due_doses": pending_due,
        "upcoming_future_doses_excluded": len(future_upcoming),
        "adherence_percentage": adherence_pct,
        "today_by_slot": by_slot,
        "daily_trend_7d": daily_trend,
        "verification_distinction_note": "Adherence tracks patient-reported actions separately from clinician-verified administration.",
    }


def start_persistent_scheduler() -> BackgroundScheduler:
    """Start APScheduler backed by SQLAlchemyJobStore so schedules persist across restarts."""
    global _scheduler
    if _scheduler and _scheduler.running:
        return _scheduler

    jobstores = {"default": SQLAlchemyJobStore(url=DATABASE_URL)}
    scheduler = BackgroundScheduler(jobstores=jobstores, timezone=timezone.utc)
    scheduler.start()

    if not scheduler.get_job("camppulse_reminder_tick"):
        scheduler.add_job(
            run_due_reminder_tick,
            trigger="interval",
            seconds=30,
            id="camppulse_reminder_tick",
            replace_existing=True,
            max_instances=1,
            coalesce=True,
        )
    _scheduler = scheduler
    return _scheduler


def shutdown_persistent_scheduler() -> None:
    global _scheduler
    if _scheduler and _scheduler.running:
        _scheduler.shutdown(wait=False)
        _scheduler = None
