"""
Pydantic models for the CampPulse AI 2.0 registration and voice endpoints.
Preserves v1 compatibility while adding optional camp_id, symptoms, and QR fields.
"""

from pydantic import BaseModel
from typing import Optional


HEALTH_SERVICES = [
    "General Checkup",
    "Blood Pressure Check",
    "Diabetes Check",
    "Eye Checkup",
    "Dental Checkup",
]


class RegistrationData(BaseModel):
    """Current state of collected registration fields."""
    full_name: Optional[str] = ""
    age: Optional[int] = None
    gender: Optional[str] = ""
    mobile_number: Optional[str] = ""
    address: Optional[str] = ""
    health_service: Optional[str] = ""
    symptoms: Optional[str] = ""
    additional_details: Optional[str] = ""
    camp_id: Optional[int] = None


class ChatMessage(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    session_id: str = "session_default"
    message: str
    registration_data: RegistrationData = RegistrationData()
    conversation_history: list[ChatMessage] = []
    language: Optional[str] = "en"


class ChatResponse(BaseModel):
    reply: str
    speech_text: Optional[str] = None
    detected_language: Optional[str] = "en"
    registration_data: RegistrationData
    all_fields_collected: bool
    missing_fields: list[str]


class SubmitRequest(BaseModel):
    session_id: str = "session_default"
    registration_data: RegistrationData


class SubmitResponse(BaseModel):
    request_id: str
    job_uid: Optional[str] = None
    status: str
    message: str


class StatusResponse(BaseModel):
    status: str
    request_id: Optional[str] = None
    registration_id: Optional[str] = None
    full_name: Optional[str] = None
    health_service: Optional[str] = None
    confirmation_file: Optional[str] = None
    message: Optional[str] = None
    processed_at: Optional[str] = None
    registration_data: Optional[dict] = None
    qr_token: Optional[str] = None
    verified_in_excel: Optional[bool] = None
    excel_row: Optional[int] = None


class TranscribeRequest(BaseModel):
    audio_base64: str
    mime_type: Optional[str] = "audio/webm"
    language: Optional[str] = None


class TranscribeResponse(BaseModel):
    text: str
    success: bool = True
