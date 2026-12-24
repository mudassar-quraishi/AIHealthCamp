"""
Deterministic validation for registration fields.
The LLM extracts data, but Python validates it with real-world realistic rules.
"""

import re
from models import RegistrationData, HEALTH_SERVICES

VALID_GENDERS = ["Male", "Female", "Other"]


def validate_full_name(name: str) -> tuple[bool, str]:
    """Validate that full_name is a realistic human name."""
    name = (name or "").strip()
    if not name:
        return False, "Full name is required."
    if len(name) < 2 or len(name) > 60:
        return False, "Could you please share your full name?"
    # Must contain letters (supports English and Devanagari Hindi characters), not just numbers or symbols
    if not any(c.isalpha() for c in name) or re.match(r"^[\d\W_]+$", name):
        return False, "Could you please share your full name with letters only?"
    return True, ""


def validate_age(age) -> tuple[bool, str]:
    """
    Validate that age is an integer in a realistic human range (1 to 100).
    Realistically, participants at a community health camp are between 1 and 100 years old.
    Supports ASCII and Devanagari numerals (e.g. २२).
    """
    if age is None:
        return False, "Age is required."
    age_str = str(age).strip()
    devanagari_digits = "०१२३४५६७८९"
    for d, ascii_digit in enumerate("0123456789"):
        age_str = age_str.replace(devanagari_digits[d], ascii_digit)
    try:
        age_int = int(age_str)
    except (ValueError, TypeError):
        return False, "Could you please confirm your age as a number?"
    if age_int < 1 or age_int > 100:
        return False, "Could you please double-check your age? We generally record ages up to 100."
    return True, ""


def normalize_gender(gender: str) -> tuple[bool, str]:
    """Normalize and validate gender into Male, Female, or Other with English & Hindi support."""
    if not gender:
        return False, ""
    g = str(gender).strip().lower()
    if g in ["m", "male", "man", "boy", "gentleman", "purush", "aadmi", "पुरुष", "लड़का", "आदमी"]:
        return True, "Male"
    if g in ["f", "female", "woman", "girl", "lady", "mahila", "aurat", "stri", "महिला", "लड़की", "औरत", "स्त्री"]:
        return True, "Female"
    if g in ["o", "other", "non-binary", "transgender", "anya", "अन्य", "तीसरा लिंग", "तीसरा जेंडर", "prefer not to say"]:
        return True, "Other"
    return False, ""


def validate_gender(gender: str) -> tuple[bool, str]:
    """Validate that gender is one of the valid options."""
    is_valid, normalized = normalize_gender(gender)
    if not is_valid:
        return False, "Could you please specify whether you identify as Male, Female, or Other?"
    return True, ""


def clean_mobile_number(number: str) -> str:
    """Clean mobile number: strip spaces, dashes, +91, 91, or leading 0, and convert Devanagari numerals."""
    if not number:
        return ""
    number_str = str(number).strip()
    devanagari_digits = "०१२३४५६७८९"
    for d, ascii_digit in enumerate("0123456789"):
        number_str = number_str.replace(devanagari_digits[d], ascii_digit)
    cleaned = re.sub(r"[\s\-\+()]", "", number_str)
    if cleaned.startswith("91") and len(cleaned) == 12:
        cleaned = cleaned[2:]
    elif cleaned.startswith("0") and len(cleaned) == 11:
        cleaned = cleaned[1:]
    return cleaned


def validate_mobile_number(number: str) -> tuple[bool, str]:
    """
    Validate mobile number - expects 10-digit Indian format starting with 6, 7, 8, or 9.
    """
    cleaned = clean_mobile_number(number)
    if not cleaned:
        return False, "Mobile number is required."
    if not re.match(r"^[6-9]\d{9}$", cleaned):
        return False, "Could you please recheck your mobile number? We need a valid 10-digit number."
    return True, ""


def validate_address(address: str) -> tuple[bool, str]:
    """Validate that address is a non-empty string with at least 3 characters."""
    address = (address or "").strip()
    if not address or len(address) < 3:
        return False, "Could you please share your locality or residential address?"
    if re.match(r"^[\d\W_]+$", address):
        return False, "Could you please provide your locality or area name?"
    return True, ""


def normalize_health_service(service: str) -> str:
    """
    Normalize a health service string to match canonical name with flexible keyword support.
    """
    if not service:
        return ""
    service_str = str(service).strip()
    lower = service_str.lower()

    # Exact or case-insensitive match
    for valid_service in HEALTH_SERVICES:
        if valid_service.lower() == lower:
            return valid_service

    # Keyword mappings (English and Hindi/Hinglish)
    if any(k in lower for k in ["general", "physician", "checkup", "consult", "doctor", "सामान्य", "जनरल"]):
        return "General Checkup"
    if any(k in lower for k in ["pressure", "bp", "hypertension", "रक्तचाप", "बीपी", "ब्लड प्रेशर"]):
        return "Blood Pressure Check"
    if any(k in lower for k in ["diabetes", "sugar", "glucose", "मधुमेह", "शुगर", "डायबिटीज"]):
        return "Diabetes Check"
    if any(k in lower for k in ["eye", "vision", "glasses", "optometry", "sight", "आंख", "नेत्र", "दृष्टि"]):
        return "Eye Checkup"
    if any(k in lower for k in ["dental", "teeth", "tooth", "dentist", "oral", "दांत", "दंत", "डेंटल"]):
        return "Dental Checkup"

    return service_str


def validate_health_service(service: str) -> tuple[bool, str]:
    """Validate that health_service is one of the allowed options."""
    normalized = normalize_health_service(service)
    if normalized in HEALTH_SERVICES:
        return True, ""
    services_list = ", ".join(HEALTH_SERVICES)
    return False, f"Health service must be one of: {services_list}."


def validate_registration(data: RegistrationData) -> tuple[bool, list[str]]:
    """
    Validate all registration fields.
    Returns (is_valid, list_of_error_messages).
    """
    errors = []

    validators = [
        ("full_name", validate_full_name, data.full_name or ""),
        ("age", validate_age, data.age),
        ("gender", validate_gender, data.gender or ""),
        ("mobile_number", validate_mobile_number, data.mobile_number or ""),
        ("address", validate_address, data.address or ""),
        ("health_service", validate_health_service, data.health_service or ""),
    ]

    for field_name, validator, value in validators:
        is_valid, error_msg = validator(value)
        if not is_valid:
            errors.append(f"{field_name}: {error_msg}")

    return len(errors) == 0, errors


def get_missing_fields(data: RegistrationData) -> list[str]:
    """Return missing conversational intake fields (demographics + operational triage details)."""
    missing = []
    if not (data.full_name or "").strip():
        missing.append("full_name")
    if data.age is None:
        missing.append("age")
    if not (data.gender or "").strip():
        missing.append("gender")
    if not (data.mobile_number or "").strip():
        missing.append("mobile_number")
    if not (data.address or "").strip():
        missing.append("address")
    if not (data.health_service or "").strip():
        missing.append("health_service")
    if not (data.symptoms or "").strip():
        missing.append("symptoms")
    if not (data.additional_details or "").strip():
        missing.append("additional_details")
    return missing
