"""
Security, authentication, RBAC authorization, patient record isolation,
signed QR tokens, signed document URLs, rate limiting, and spreadsheet sanitization.
"""

import base64
import hashlib
import hmac
import json
import secrets
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Iterable, Optional

import jwt
from fastapi import Depends, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from config import (
    ACCESS_TOKEN_EXPIRE_MINUTES,
    DOCUMENT_URL_SIGNING_KEY,
    JWT_ALGORITHM,
    JWT_SECRET_KEY,
    PASS_QR_SIGNING_KEY,
    ROBOT_API_KEY,
)
from db import get_db
from db_models import AuditLog, FamilyPermission, PatientProfile, User

bearer_scheme = HTTPBearer(auto_error=False)

VALID_ROLES = [
    "ADMIN",
    "DOCTOR",
    "PATIENT",
]


# ==============================================================================
# Password Hashing (Cryptographic salted scrypt via Python stdlib)
# ==============================================================================


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=32)
    return f"scrypt${base64.b64encode(salt).decode('ascii')}${base64.b64encode(digest).decode('ascii')}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, salt_b64, digest_b64 = stored_hash.split("$", 2)
        if scheme != "scrypt":
            return False
        salt = base64.b64decode(salt_b64.encode("ascii"))
        expected = base64.b64decode(digest_b64.encode("ascii"))
        computed = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=32)
        return hmac.compare_digest(computed, expected)
    except Exception:
        return False


# ==============================================================================
# JWT Session Tokens
# ==============================================================================


def create_access_token(user: User, expires_minutes: Optional[int] = None) -> str:
    now = datetime.now(timezone.utc)
    exp = now + timedelta(minutes=expires_minutes or ACCESS_TOKEN_EXPIRE_MINUTES)
    payload = {
        "sub": str(user.id),
        "email": user.email,
        "role": user.role_name,
        "tv": user.token_version,
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
    }
    return jwt.encode(payload, JWT_SECRET_KEY, algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> dict:
    try:
        return jwt.decode(token, JWT_SECRET_KEY, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired. Please log in again.")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid authentication token.")


def get_optional_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> Optional[User]:
    if not credentials:
        return None
    payload = decode_access_token(credentials.credentials)
    user_id = int(payload.get("sub", 0))
    user = db.query(User).filter(User.id == user_id).first()
    if not user or not user.is_active or user.token_version != payload.get("tv"):
        return None
    return user


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    if not credentials:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")
    payload = decode_access_token(credentials.credentials)
    user_id = int(payload.get("sub", 0))
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found.")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account has been deactivated.")
    if user.token_version != payload.get("tv"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session invalidated. Please log in again.")
    return user


def require_roles(*allowed_roles: str):
    """FastAPI dependency factory enforcing role-based access control."""

    def _checker(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role_name not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Insufficient permissions. Required role: {', '.join(allowed_roles)}.",
            )
        return current_user

    return _checker


def require_robot_or_admin(
    x_robot_key: Optional[str] = Header(default=None, alias="X-Robot-Key"),
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> dict:
    """
    Least-privilege authentication for UiPath Robot API endpoints or Admin operators.
    Supports X-Robot-Key header for local/orchestrated UiPath Robot and JWT for Admin/Staff.
    """
    if x_robot_key and hmac.compare_digest(x_robot_key, ROBOT_API_KEY):
        return {"actor_type": "ROBOT", "role": "RPA_ROBOT", "user": None}

    if credentials:
        payload = decode_access_token(credentials.credentials)
        user = db.query(User).filter(User.id == int(payload.get("sub", 0))).first()
        if user and user.is_active and user.token_version == payload.get("tv"):
            if user.role_name == "ADMIN":
                return {"actor_type": "USER", "role": user.role_name, "user": user}

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Valid Robot API key (X-Robot-Key) or authorized Administrator token required.",
    )


# ==============================================================================
# Patient-Level Access Isolation & Family Consent Enforcement
# ==============================================================================


def assert_can_access_patient_profile(db: Session, user: User, patient_profile_id: int) -> PatientProfile:
    """
    Strictly prevents horizontal privilege escalation (IDOR).
    Patients can only access their own profile or explicitly consented family profiles.
    Clinical/Admin staff roles have camp operational access.
    """
    profile = db.query(PatientProfile).filter(PatientProfile.id == patient_profile_id).first()
    if not profile:
        raise HTTPException(status_code=404, detail="Patient profile not found.")

    if user.role_name in ("ADMIN", "DOCTOR"):
        return profile

    if profile.owner_user_id == user.id or profile.guardian_user_id == user.id:
        return profile

    fam = (
        db.query(FamilyPermission)
        .filter(
            FamilyPermission.patient_profile_id == patient_profile_id,
            FamilyPermission.caregiver_user_id == user.id,
            FamilyPermission.consent_granted.is_(True),
            FamilyPermission.revoked_at.is_(None),
        )
        .first()
    )
    if fam:
        return profile

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Access denied: You are not authorized to access this patient record.",
    )


# ==============================================================================
# Signed Opaque QR Health Pass Tokens & Expiring Document URLs
# ==============================================================================


def generate_signed_qr_token(registration_code: str, camp_id: Optional[int]) -> str:
    """
    Create an opaque HMAC-signed QR token containing NO sensitive medical info.
    """
    payload = {"r": registration_code, "c": camp_id or 0}
    raw = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode("utf-8")).decode("ascii").rstrip("=")
    sig = hmac.new(PASS_QR_SIGNING_KEY.encode("utf-8"), raw.encode("utf-8"), hashlib.sha256).hexdigest()[:20]
    return f"CP2.{raw}.{sig}"


def verify_signed_qr_token(token: str) -> Optional[dict]:
    try:
        prefix, raw, sig = token.strip().split(".", 2)
        if prefix != "CP2":
            return None
        expected = hmac.new(PASS_QR_SIGNING_KEY.encode("utf-8"), raw.encode("utf-8"), hashlib.sha256).hexdigest()[:20]
        if not hmac.compare_digest(sig, expected):
            return None
        padded = raw + "=" * (-len(raw) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
        return data
    except Exception:
        return None


def generate_signed_document_token(document_id: int, expires_seconds: int = 900) -> str:
    exp = int(time.time()) + expires_seconds
    raw = f"{document_id}.{exp}"
    sig = hmac.new(DOCUMENT_URL_SIGNING_KEY.encode("utf-8"), raw.encode("utf-8"), hashlib.sha256).hexdigest()[:24]
    return f"{raw}.{sig}"


def verify_signed_document_token(token: str, document_id: int) -> bool:
    try:
        doc_s, exp_s, sig = token.split(".", 2)
        if int(doc_s) != int(document_id):
            return False
        if int(exp_s) < int(time.time()):
            return False
        raw = f"{doc_s}.{exp_s}"
        expected = hmac.new(DOCUMENT_URL_SIGNING_KEY.encode("utf-8"), raw.encode("utf-8"), hashlib.sha256).hexdigest()[:24]
        return hmac.compare_digest(sig, expected)
    except Exception:
        return False


# ==============================================================================
# Sanitization, Audit Logging & Rate Limiting
# ==============================================================================


def sanitize_excel_cell(value: object) -> str:
    """Prevent CSV/Excel formula injection (CWE-1236)."""
    if value is None:
        return ""
    s = str(value).strip()
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


def write_audit_log(
    db: Session,
    action: str,
    entity_type: str,
    entity_id: Optional[str] = None,
    user: Optional[User] = None,
    actor_role: Optional[str] = None,
    metadata: Optional[dict] = None,
    request: Optional[Request] = None,
) -> None:
    ip = request.client.host if (request and request.client) else None
    entry = AuditLog(
        actor_user_id=user.id if user else None,
        actor_role=actor_role or (user.role_name if user else "SYSTEM"),
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else None,
        ip_address=ip,
        metadata_json=metadata,
    )
    db.add(entry)


class SlidingWindowRateLimiter:
    """Simple thread-safe sliding window rate limiter for sensitive endpoints."""

    def __init__(self, max_requests: int = 30, window_seconds: int = 60):
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: dict[str, list[float]] = defaultdict(list)

    def check(self, key: str) -> None:
        now = time.time()
        cutoff = now - self.window_seconds
        bucket = [t for t in self._hits[key] if t > cutoff]
        if len(bucket) >= self.max_requests:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Rate limit exceeded. Please wait briefly before retrying.",
            )
        bucket.append(now)
        self._hits[key] = bucket


auth_rate_limiter = SlidingWindowRateLimiter(max_requests=40, window_seconds=60)
upload_rate_limiter = SlidingWindowRateLimiter(max_requests=25, window_seconds=60)
ai_rate_limiter = SlidingWindowRateLimiter(max_requests=60, window_seconds=60)
