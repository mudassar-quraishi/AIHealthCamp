"""
Centralized SMTP Email Configuration & Transactional Delivery Service.
- Resolves SMTP settings dynamically from ApplicationSetting(key="smtp_settings")
  persisted by Admins in PostgreSQL, falling back cleanly to backend/.env.
- Supports STARTTLS (port 587), SSL/TLS (port 465), and plain dev relay (e.g. Mailpit 1025).
- Records Notification and NotificationAttempt audit rows without crashing callers.
"""

from datetime import datetime, timezone
from email.message import EmailMessage
from email.utils import formataddr
import html
import logging
import smtplib
from typing import Optional
import uuid

from sqlalchemy.orm import Session

from config import (
    SMTP_FROM,
    SMTP_FROM_NAME,
    SMTP_HOST,
    SMTP_PASSWORD,
    SMTP_PORT,
    SMTP_USER,
    SMTP_USE_SSL,
    SMTP_USE_TLS,
)
from db_models import (
    ApplicationSetting,
    HealthCamp,
    Notification,
    NotificationAttempt,
    Registration,
    User,
)

logger = logging.getLogger(__name__)
SMTP_SETTING_KEY = "smtp_settings"


def _infer_security_from_env() -> str:
    if SMTP_USE_SSL or SMTP_PORT == 465:
        return "SSL"
    if SMTP_USE_TLS:
        return "STARTTLS"
    return "NONE"


def get_smtp_config(db: Optional[Session] = None) -> dict:
    """Resolve effective SMTP configuration from DB ApplicationSetting (priority) or .env fallback."""
    stored: dict = {}
    if db is not None:
        try:
            row = db.query(ApplicationSetting).filter(ApplicationSetting.key == SMTP_SETTING_KEY).first()
            if row and isinstance(row.value_json, dict):
                stored = row.value_json
        except Exception:
            stored = {}

    if stored:
        host = str(stored.get("host") or "").strip()
        port = int(stored.get("port") or 587)
        username = str(stored.get("username") or "").strip()
        password = str(stored.get("password") if stored.get("password") is not None else (SMTP_PASSWORD or ""))
        from_email = str(stored.get("from_email") or username or SMTP_FROM or "").strip()
        from_name = str(stored.get("from_name") or SMTP_FROM_NAME or "CampPulse AI").strip()
        security = str(stored.get("security") or ("SSL" if port == 465 else "STARTTLS")).upper()
        if security not in ("STARTTLS", "SSL", "NONE"):
            security = "STARTTLS"
        enabled = bool(stored.get("enabled", True))
        source = "ADMIN_SETTINGS"
    else:
        host = (SMTP_HOST or "").strip()
        port = int(SMTP_PORT or 587)
        username = (SMTP_USER or "").strip()
        password = SMTP_PASSWORD or ""
        from_email = (SMTP_FROM or username or "").strip()
        from_name = (SMTP_FROM_NAME or "CampPulse AI").strip()
        security = _infer_security_from_env()
        enabled = bool(host)
        source = "ENV" if host else "UNCONFIGURED"

    configured = bool(enabled and host and (security == "NONE" or (username and password)))
    return {
        "enabled": enabled,
        "host": host,
        "port": port,
        "username": username,
        "password": password,
        "from_email": from_email or username,
        "from_name": from_name or "CampPulse AI",
        "security": security,
        "configured": configured,
        "source": source if (stored or host) else "UNCONFIGURED",
    }


def is_smtp_configured(db: Optional[Session] = None) -> bool:
    return bool(get_smtp_config(db).get("configured"))


def mask_smtp_config_for_api(db: Optional[Session] = None) -> dict:
    """Return non-secret SMTP settings safe for Admin UI responses."""
    cfg = get_smtp_config(db)
    return {
        "enabled": cfg["enabled"],
        "host": cfg["host"],
        "port": cfg["port"],
        "username": cfg["username"],
        "has_password": bool(cfg["password"]),
        "from_email": cfg["from_email"],
        "from_name": cfg["from_name"],
        "security": cfg["security"],
        "configured": cfg["configured"],
        "source": cfg["source"],
    }


def save_smtp_config(
    db: Session,
    *,
    enabled: bool,
    host: str,
    port: int,
    username: str,
    password: Optional[str],
    from_email: str,
    from_name: str,
    security: str,
) -> dict:
    """Persist SMTP settings in ApplicationSetting while preserving existing password if omitted."""
    existing_cfg = get_smtp_config(db)
    sec_norm = str(security or "STARTTLS").upper().strip()
    if sec_norm not in ("STARTTLS", "SSL", "NONE"):
        sec_norm = "STARTTLS"

    final_password = existing_cfg["password"] if (password is None or password == "") else password
    payload = {
        "enabled": bool(enabled),
        "host": (host or "").strip(),
        "port": max(1, min(65535, int(port or 587))),
        "username": (username or "").strip(),
        "password": final_password,
        "from_email": (from_email or username or "").strip(),
        "from_name": (from_name or "CampPulse AI").strip(),
        "security": sec_norm,
    }

    row = db.query(ApplicationSetting).filter(ApplicationSetting.key == SMTP_SETTING_KEY).first()
    if not row:
        row = ApplicationSetting(
            key=SMTP_SETTING_KEY,
            value_json=payload,
            description="Dynamic SMTP configuration managed from CampPulse Admin settings.",
        )
        db.add(row)
    else:
        row.value_json = payload
    db.flush()
    return mask_smtp_config_for_api(db)


def _render_branded_email_html(subject: str, text_body: str) -> str:
    safe_subject = html.escape(subject or "CampPulse AI Notification")
    paragraphs = [
        f"<p style='margin:0 0 10px 0;color:#1e293b;font-size:14px;line-height:1.55;'>{html.escape(line)}</p>"
        for line in (text_body or "").splitlines()
        if line.strip()
    ]
    body_html = "".join(paragraphs) or "<p style='margin:0;color:#1e293b;font-size:14px;'>CampPulse AI health notification.</p>"
    return (
        "<div style='font-family:Inter,Arial,sans-serif;background:#f8fafc;padding:24px;'>"
        "<div style='max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;'>"
        "<div style='background:#0B1F33;color:#ffffff;padding:16px 20px;'>"
        "<div style='font-size:15px;font-weight:700;letter-spacing:0.2px;'>CampPulse AI</div>"
        "<div style='font-size:11px;color:#94a3b8;margin-top:2px;'>Health Camp & Continuous Patient Care</div>"
        "</div>"
        "<div style='padding:20px;'>"
        f"<h2 style='margin:0 0 12px 0;font-size:16px;color:#0B1F33;'>{safe_subject}</h2>"
        f"{body_html}"
        "<hr style='border:none;border-top:1px solid #e2e8f0;margin:18px 0 12px 0;' />"
        "<p style='margin:0;font-size:11px;color:#64748b;'>Automated administrative notification from CampPulse AI. For clinical questions, consult a qualified healthcare professional.</p>"
        "</div></div></div>"
    )


def send_smtp_message(
    db: Optional[Session],
    *,
    to_email: str,
    subject: str,
    text_body: str,
    html_body: Optional[str] = None,
) -> tuple[bool, str]:
    """Send an email through the resolved SMTP configuration without raising on failure."""
    recipient = (to_email or "").strip()
    if not recipient or "@" not in recipient:
        return False, "Valid recipient email address is required."

    cfg = get_smtp_config(db)
    if not cfg["enabled"] or not cfg["host"]:
        return False, "SMTP email host is not configured or disabled."
    if cfg["security"] != "NONE" and (not cfg["username"] or not cfg["password"]):
        return False, "SMTP username and password are required for STARTTLS/SSL."

    sender_addr = cfg["from_email"] or cfg["username"] or "noreply@camppulse.local"
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = formataddr((cfg["from_name"], sender_addr))
    msg["To"] = recipient
    msg.set_content(text_body or subject)
    msg.add_alternative(html_body or _render_branded_email_html(subject, text_body), subtype="html")

    try:
        if cfg["security"] == "SSL":
            with smtplib.SMTP_SSL(cfg["host"], cfg["port"], timeout=10) as server:
                if cfg["username"] and cfg["password"]:
                    server.login(cfg["username"], cfg["password"])
                server.send_message(msg)
        else:
            with smtplib.SMTP(cfg["host"], cfg["port"], timeout=10) as server:
                server.ehlo()
                if cfg["security"] == "STARTTLS":
                    server.starttls()
                    server.ehlo()
                if cfg["username"] and cfg["password"]:
                    server.login(cfg["username"], cfg["password"])
                server.send_message(msg)
        return True, f"Submitted to SMTP server {cfg['host']}:{cfg['port']}"
    except Exception as exc:
        logger.warning("SMTP dispatch failed for %s: %s", recipient, exc)
        return False, str(exc)[:240]


def dispatch_user_email_notification(
    db: Session,
    *,
    user: Optional[User],
    category: str,
    title: str,
    text_body: str,
    patient_profile_id: Optional[int] = None,
    scheduled_dose_id: Optional[int] = None,
    dispatched_by: str = "SYSTEM_EMAIL",
    idempotency_key: Optional[str] = None,
) -> Optional[Notification]:
    """
    Create an idempotent Notification(channel='EMAIL') row and dispatch via SMTP when
    SMTP is configured and the user permits email notifications. Never raises.
    """
    if not user or not user.email or not is_smtp_configured(db):
        return None
    prefs = user.notification_preferences or {}
    if prefs.get("email_enabled", True) is False:
        return None

    idem = idempotency_key or f"email:{category.lower()}:{user.id}:{uuid.uuid4().hex[:10]}"
    existing = db.query(Notification).filter(Notification.idempotency_key == idem).first()
    if existing:
        return existing

    now_utc = datetime.now(timezone.utc)
    notif = Notification(
        idempotency_key=idem,
        user_id=user.id,
        patient_profile_id=patient_profile_id,
        scheduled_dose_id=scheduled_dose_id,
        channel="EMAIL",
        category=category,
        title=title,
        body=text_body,
        status="SENDING",
        scheduled_for_utc=now_utc,
        dispatched_by=dispatched_by,
    )
    db.add(notif)
    db.flush()

    ok, detail = send_smtp_message(
        db,
        to_email=user.email,
        subject=title,
        text_body=text_body,
    )
    if ok:
        notif.status = "SENT"
        notif.sent_at = datetime.now(timezone.utc)
        notif.delivered_confirmed = False
        notif.provider_message = detail
        db.add(
            NotificationAttempt(
                notification_id=notif.id,
                attempt_number=1,
                channel="EMAIL",
                status="SENT",
                provider_response=detail,
            )
        )
    else:
        notif.status = "FAILED"
        notif.retry_count = 1
        notif.provider_message = detail
        db.add(
            NotificationAttempt(
                notification_id=notif.id,
                attempt_number=1,
                channel="EMAIL",
                status="FAILED",
                provider_response=detail,
            )
        )
    db.flush()
    return notif


def send_registration_confirmation_email(db: Session, reg: Optional[Registration]) -> Optional[Notification]:
    """Send camp registration & Digital Health Pass confirmation email after UiPath verification."""
    if not reg or not reg.user_id:
        return None
    user = db.query(User).filter(User.id == reg.user_id).first()
    if not user:
        return None
    camp = db.query(HealthCamp).filter(HealthCamp.id == reg.camp_id).first() if reg.camp_id else None
    camp_line = f"{camp.name} ({camp.camp_date}, {camp.location})" if camp else "Assigned Health Camp"
    code = reg.registration_code or reg.request_id
    title = f"Health Camp Pass Confirmed — {code}"
    body = (
        f"Hello {reg.full_name},\n\n"
        f"Your registration has been verified and recorded by CampPulse AI.\n"
        f"Registration ID: {code}\n"
        f"Health Camp: {camp_line}\n"
        f"Service: {reg.health_service}\n\n"
        "Open 'My Health Passes' in your CampPulse portal to view or download your QR Health Pass for quick camp check-in."
    )
    return dispatch_user_email_notification(
        db,
        user=user,
        category="REGISTRATION_CONFIRMED",
        title=title,
        text_body=body,
        patient_profile_id=reg.patient_profile_id,
        dispatched_by="UIPATH_REGISTRATION_BOT",
        idempotency_key=f"reg_confirm_email:{reg.id}:{code}",
    )
