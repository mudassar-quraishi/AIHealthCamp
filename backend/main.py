"""
FastAPI application — main entry point for CampPulse AI 2.0 backend.
Preserves all existing v1 conversational AI/voice/UiPath registration endpoints
while integrating persistent SQLAlchemy storage, APScheduler reminders, RBAC auth,
Prescription Intelligence, Health Camp Management, Clinical/Pharmacy portals,
and Mission Control /api/v1 routes.
"""

from contextlib import asynccontextmanager
import base64
import re
import uuid
from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session

from config import (
    ALLOWED_CORS_ORIGINS,
    ALLOWED_CORS_ORIGIN_REGEX,
    APP_NAME,
    APP_VERSION,
    ensure_runtime_directories,
)
from db import SessionLocal, get_db, init_db
from db_models import HealthCamp, PatientProfile, Registration, User
from models import (
    ChatRequest, ChatResponse, SubmitRequest, SubmitResponse,
    StatusResponse, RegistrationData, HEALTH_SERVICES,
    TranscribeRequest, TranscribeResponse
)
from routers import auth_router, camps_router, clinical_router, prescriptions_router, rpa_ops_router
from security import get_optional_current_user
from seed import seed_platform_data
from services.camp_lifecycle import (
    find_duplicate_camp_registration,
    resolve_or_create_patient_profile_for_registration,
    sync_camp_statuses,
)
from services.medication_scheduler import shutdown_persistent_scheduler, start_persistent_scheduler
from validation import (
    validate_registration, get_missing_fields,
    validate_mobile_number, validate_age, validate_gender,
    validate_full_name, validate_address,
    clean_mobile_number, normalize_gender, normalize_health_service
)
from prompts import build_chat_messages
from groq_service import chat_with_groq, transcribe_audio_with_groq
from uipath_service import dispatch_registration_to_uipath, get_registration_status


@asynccontextmanager
async def lifespan(app_instance: FastAPI):
    ensure_runtime_directories()
    init_db()
    db = SessionLocal()
    try:
        seed_platform_data(db)
    finally:
        db.close()
    start_persistent_scheduler()
    try:
        yield
    finally:
        shutdown_persistent_scheduler()


app = FastAPI(
    title=f"{APP_NAME} Platform API",
    description="Intelligent AI and RPA-Driven Health Camp Management and Continuous Patient Care Platform",
    version=APP_VERSION,
    lifespan=lifespan,
)

# Allow React dev, preview, and configured HTTPS tunnel origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_CORS_ORIGINS,
    allow_origin_regex=ALLOWED_CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount v2 modular routers (/api/v1/*)
app.include_router(auth_router.router)
app.include_router(camps_router.router)
app.include_router(clinical_router.router)
app.include_router(prescriptions_router.router)
app.include_router(rpa_ops_router.router)


_DEVANAGARI_CONSONANTS = {
    'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'ng',
    'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'ny',
    'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
    'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
    'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
    'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v',
    'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
    'ड़': 'd', 'ढ़': 'dh', 'क़': 'q', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'फ़': 'f'
}
_DEVANAGARI_VOWELS = {
    'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri',
    'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au'
}
_DEVANAGARI_MATRAS = {
    'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri',
    'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au'
}


def devanagari_to_roman(text: str) -> str:
    """Convert Devanagari Hindi text to phonetic Latin/Romanized text for TTS speech synthesis."""
    if not text:
        return ""
    res = []
    i = 0
    n = len(text)
    while i < n:
        c = text[i]
        if c in _DEVANAGARI_VOWELS:
            res.append(_DEVANAGARI_VOWELS[c])
            i += 1
        elif c in _DEVANAGARI_CONSONANTS:
            cons = _DEVANAGARI_CONSONANTS[c]
            if i + 1 < n:
                nxt = text[i+1]
                if nxt == '्':
                    res.append(cons)
                    i += 2
                    continue
                elif nxt in _DEVANAGARI_MATRAS:
                    res.append(cons + _DEVANAGARI_MATRAS[nxt])
                    i += 2
                    continue
            if i + 1 == n or text[i+1] in ' \t\n.,!?।;:()"\'-':
                res.append(cons)
            else:
                res.append(cons + 'a')
            i += 1
        elif c in _DEVANAGARI_MATRAS:
            res.append(_DEVANAGARI_MATRAS[c])
            i += 1
        elif c in ('ं', 'ँ'):
            res.append('n')
            i += 1
        elif c == 'ः':
            res.append('h')
            i += 1
        elif c == '।':
            res.append('.')
            i += 1
        elif c == '्':
            i += 1
        else:
            res.append(c)
            i += 1
    return "".join(res)


def is_hindi_text(text: str) -> bool:
    """Detect if the input text contains Devanagari script or common Hinglish words."""
    if not text:
        return False
    if re.search(r"[\u0900-\u097F]", text):
        return True
    hinglish_terms = {
        "namaste", "swagat", "mera", "meri", "mere", "naam", "umar", "saal", "purush", "mahila", "aadmi", "aurat",
        "shivir", "swasthya", "karana", "karwana", "kripya", "dhanyawad", "aankh", "dant", "shugar", "dawa",
        "pata", "nivas", "ilaka", "sahayata"
    }
    words = set(re.findall(r"\b[a-zA-Z]+\b", text.lower()))
    return bool(words.intersection(hinglish_terms))


@app.get("/")
@app.get("/api/v1/health")
def health_check():
    """Health/status endpoint."""
    return {
        "status": "ok",
        "service": "CampPulse AI 2.0 Platform API",
        "version": APP_VERSION,
    }


def _build_conversational_reply(
    clarifications_needed: list[str],
    newly_validated: list[str],
    updated_state: dict,
    missing_fields: list[str],
    llm_reply: str,
    language: str = "en",
) -> str:
    """
    Generate a warm, polite, conversational response in English or Hindi.
    Never display technical error strings, regex references, or robotic validation alerts.
    """
    is_hindi = (language or "").lower() == "hi"

    # If all fields are collected
    if len(missing_fields) == 0:
        svc = updated_state.get("health_service") or "your consultation"
        if is_hindi:
            return (
                f"बहुत बढ़िया! मैंने आपकी सभी जानकारी {svc} के लिए दर्ज कर ली है। "
                "कृपया दाईं ओर अपने विवरण की जांच करें और जब आप तैयार हों तो 'समीक्षा और वेरिफिकेशन के लिए आगे बढ़ें' पर क्लिक करें।"
            )
        return (
            f"Wonderful! I have recorded all your details for {svc}. "
            "Please take a quick moment to review your card on the right, and click 'Proceed to Verification Gate' whenever you're ready."
        )

    # If some fields are still missing, verify if llm_reply falsely claims all details are recorded
    is_falsely_complete = False
    if llm_reply:
        lower_llm = llm_reply.lower()
        falsely_complete_phrases = [
            "recorded your details", "all your details", "registration passport",
            "proceed to review", "review your information", "card on the right",
            "दर्ज कर ली है", "सभी जानकारी", "समीक्षा और", "पासपोर्ट", "समीक्षा के लिए"
        ]
        if any(p in lower_llm for p in falsely_complete_phrases):
            is_falsely_complete = True

    # If the LLM already generated a legitimate, valid prompt and no clarification errors occurred
    if not clarifications_needed and llm_reply and not is_falsely_complete and len(llm_reply.strip()) > 8:
        if "?" in llm_reply or "बताएं" in llm_reply or "बताइए" in llm_reply or "share" in llm_reply.lower() or "please" in llm_reply.lower():
            return llm_reply

    if is_hindi:
        intro = ""
        if "full_name" in newly_validated and updated_state.get("full_name"):
            intro = f"नमस्ते {updated_state['full_name']} जी! "
        elif "health_service" in newly_validated and updated_state.get("health_service"):
            intro = f"समझ गया, {updated_state['health_service']}। "
        elif "mobile_number" in newly_validated:
            intro = "मोबाइल नंबर नोट कर लिया गया है। "
        elif "gender" in newly_validated or "age" in newly_validated:
            intro = "बहुत अच्छा, यह जानकारी नोट कर ली गई है। "
        elif newly_validated:
            intro = "धन्यवाद, मैंने आपकी जानकारी नोट कर ली है। "

        # 1. Handle clarification errors first
        if "age" in clarifications_needed and "mobile_number" in clarifications_needed:
            question = "कृपया अपनी उम्र और 10 अंकों का मोबाइल नंबर बताएं ताकि हम आपका रजिस्ट्रेशन आगे बढ़ा सकें?"
        elif "age" in clarifications_needed:
            question = "कृपया अपनी उम्र की पुष्टि करें (1 से 100 वर्ष के बीच)?"
        elif "mobile_number" in clarifications_needed:
            question = "कृपया अपना 10 अंकों का मोबाइल नंबर दोबारा जांचें, कुछ अंक छूटे हुए लग रहे हैं।"
        elif "gender" in clarifications_needed:
            question = "कृपया अपना जेंडर (पुरुष, महिला, या अन्य) बताएं?"
        elif "full_name" in clarifications_needed:
            question = "कृपया अपना पूरा नाम बताएं?"
        elif "health_service" in clarifications_needed:
            question = "आज आप किस स्वास्थ्य जांच के लिए पंजीकरण कराना चाहते हैं? (जनरल चेकअप, बीपी, शुगर, आंख या दांत)"
        elif "address" in clarifications_needed:
            question = "आप किस इलाके या क्षेत्र में रहते हैं?"
        # 2. Prompt for the next missing field in logical order
        elif "full_name" in missing_fields:
            question = "रजिस्ट्रेशन शुरू करने के लिए कृपया अपना पूरा नाम बताएं?"
        elif "age" in missing_fields and "gender" in missing_fields:
            question = "कृपया अपनी उम्र और जेंडर (पुरुष/महिला/अन्य) बताएं?"
        elif "age" in missing_fields:
            question = "कृपया अपनी उम्र बताएं?"
        elif "gender" in missing_fields:
            question = "कृपया अपना जेंडर बताएं (पुरुष/महिला/अन्य)?"
        elif "mobile_number" in missing_fields:
            question = "कृपया अपना 10 अंकों का मोबाइल नंबर बताएं ताकि हम आपका स्वास्थ्य पास बना सकें?"
        elif "health_service" in missing_fields:
            question = "आज आप किस स्वास्थ्य जांच के लिए पंजीकरण कराना चाहते हैं? (जनरल चेकअप, बीपी, शुगर, आंख या दांत)"
        elif "address" in missing_fields:
            question = "कृपया अपना पता या आवासीय इलाका बताएं?"
        elif "symptoms" in missing_fields:
            question = "आपको अभी क्या लक्षण या स्वास्थ्य समस्या है? (सामान्य जांच के लिए 'कोई नहीं' लिखें)"
        elif "additional_details" in missing_fields:
            question = "क्या आपको कोई एलर्जी, शुगर/बीपी जैसी समस्या, या चल रही दवा की जानकारी डॉक्टर को देनी है? ('कोई नहीं' लिख सकते हैं)"
        else:
            question = "कृपया अपनी बाकी जानकारी बताएं?"

        return f"{intro}{question}".strip()

    # Build acknowledgment of valid fields captured in this interaction (English)
    intro = ""
    if "full_name" in newly_validated and updated_state.get("full_name"):
        intro = f"Nice to meet you, {updated_state['full_name']}! "
    elif "health_service" in newly_validated and updated_state.get("health_service"):
        intro = f"Understood, selected service: {updated_state['health_service']}. "
    elif "mobile_number" in newly_validated:
        intro = "Mobile number registered! "
    elif "age" in newly_validated or "gender" in newly_validated:
        intro = "Got it! "
    elif newly_validated:
        intro = "Thank you! "

    # 1. Build polite conversational clarification request (English)
    if "age" in clarifications_needed and "mobile_number" in clarifications_needed:
        question = (
            "Could you please confirm your age and 10-digit mobile number so we can prepare your appointment pass?"
        )
    elif "age" in clarifications_needed:
        question = (
            "Could you please confirm your age? We just want to ensure our doctors have the right records."
        )
    elif "mobile_number" in clarifications_needed:
        question = (
            "Could you double-check that mobile number? It looks like a digit might be missing or off."
        )
    elif "gender" in clarifications_needed:
        question = "Could you please let me know your gender (Male/Female/Other)?"
    elif "full_name" in clarifications_needed:
        question = "Could you please share your full name?"
    elif "health_service" in clarifications_needed:
        question = (
            "Which health service would you like to register for today? "
            "We offer General Checkup, Blood Pressure, Diabetes, Eye, and Dental Checkup."
        )
    elif "address" in clarifications_needed:
        question = "And which area or locality do you live in?"
    # 2. Prompt for next missing field in logical order
    elif "full_name" in missing_fields:
        question = "To get started, could you please tell me your full name?"
    elif "age" in missing_fields and "gender" in missing_fields:
        question = "Could you please share your age and gender?"
    elif "age" in missing_fields:
        question = "Could you please share your age?"
    elif "gender" in missing_fields:
        question = "Could you please tell me your gender (Male/Female/Other)?"
    elif "mobile_number" in missing_fields:
        question = "What is your 10-digit mobile number so we can send your appointment pass?"
    elif "health_service" in missing_fields:
        question = (
            "Which health camp service would you like to register for today? "
            "(e.g., General Checkup, Blood Pressure Check, Diabetes Check, Eye Checkup, or Dental Checkup)"
        )
    elif "address" in missing_fields:
        question = "What is your residential address or locality so we can complete your profile?"
    elif "symptoms" in missing_fields:
        question = "What symptoms or health concerns are you experiencing today? (Or reply 'None' for a routine checkup)"
    elif "additional_details" in missing_fields:
        question = "Lastly, do you have any known allergies, chronic conditions, ongoing medications, or notes for the doctor? (Say 'None' if none)"
    else:
        question = "Could you please share your remaining details?"

    return f"{intro}{question}".strip()


@app.post("/api/chat", response_model=ChatResponse)
def chat(request: ChatRequest):
    """
    Process a user chat message:
    1. Send conversation + context to Groq
    2. Extract registration fields from LLM response
    3. Validate and merge into current state using realistic deterministic rules
    4. Return polite conversational bot reply + updated state
    """
    try:
        current_state = request.registration_data.model_dump()
        missing = get_missing_fields(request.registration_data)

        is_hindi = (request.language == "hi") or is_hindi_text(request.message)
        effective_language = "hi" if is_hindi else "en"

        print(f"[API /api/chat] incoming: message='{request.message}', requested_language='{request.language}', effective_language='{effective_language}', state={current_state}")
        # Build messages for Groq
        history = [{"role": msg.role, "content": msg.content} for msg in request.conversation_history]
        history.append({"role": "user", "content": request.message})

        messages = build_chat_messages(history, current_state, missing, language=effective_language)

        # Call Groq
        groq_response = chat_with_groq(messages)
        print(f"[API /api/chat] groq_response={groq_response}")

        # Merge extracted fields into current state with realistic validations
        extracted = groq_response.get("extracted_fields", {})
        updated_data, newly_validated, clarifications_needed = _merge_fields(
            current_state, extracted, request.message, missing
        )
        print(f"[API /api/chat] newly_validated={newly_validated}, clarifications={clarifications_needed}, updated={updated_data}")

        # Build response registration data
        updated_registration = RegistrationData(**updated_data)
        missing_after = get_missing_fields(updated_registration)

        # Generate warm, conversational reply without technical jargon
        reply = _build_conversational_reply(
            clarifications_needed=clarifications_needed,
            newly_validated=newly_validated,
            updated_state=updated_data,
            missing_fields=missing_after,
            llm_reply=groq_response.get("reply", ""),
            language=effective_language,
        )

        if reply != groq_response.get("reply") or not groq_response.get("speech_text"):
            speech_text = devanagari_to_roman(reply) if effective_language == "hi" else reply
        else:
            speech_text = groq_response.get("speech_text")
            if effective_language == "hi":
                if not speech_text or not str(speech_text).strip():
                    speech_text = devanagari_to_roman(reply)
                elif re.search(r"[\u0900-\u097F]", str(speech_text)):
                    speech_text = devanagari_to_roman(str(speech_text))
            else:
                speech_text = reply

        print(f"[API /api/chat] final reply='{reply}', speech_text='{speech_text}'")

        return ChatResponse(
            reply=reply,
            speech_text=speech_text,
            detected_language=effective_language,
            registration_data=updated_registration,
            all_fields_collected=len(missing_after) == 0,
            missing_fields=missing_after,
        )

    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(
            status_code=500,
            detail=f"An error occurred while processing your message. Please try again. ({str(e)})"
        )


@app.post("/api/registration/submit", response_model=SubmitResponse)
def submit(
    request: dict,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_current_user),
):
    """
    Submit a completed conversational registration:
    1. Validate deterministically
    2. Prevent duplicate active registrations per camp & mobile
    3. Persist Registration + PatientProfile in PostgreSQL
    4. Create AutomationJob (REGISTER_PATIENT) & pending JSON + spawn UiRobot.exe
    """
    if "registration_data" in request and isinstance(request["registration_data"], dict):
        reg_dict = request["registration_data"]
    else:
        reg_dict = request

    try:
        reg_data = RegistrationData(**reg_dict)
    except Exception as e:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid registration fields: {str(e)}"
        )

    is_valid, errors = validate_registration(reg_data)
    if not is_valid:
        raise HTTPException(
            status_code=400,
            detail=f"Registration data is incomplete or invalid: {'; '.join(errors)}"
        )

    clean_mobile = clean_mobile_number(reg_data.mobile_number or "")
    _, norm_gender = normalize_gender(reg_data.gender or "")
    norm_svc = normalize_health_service(reg_data.health_service or "")

    try:
        sync_camp_statuses(db)
        camp = None
        if reg_data.camp_id:
            camp = db.query(HealthCamp).filter(HealthCamp.id == reg_data.camp_id).first()
            if not camp:
                raise HTTPException(status_code=404, detail="Selected health camp not found.")
            if camp.status not in ("REGISTRATION_OPEN", "IN_PROGRESS"):
                raise HTTPException(
                    status_code=400,
                    detail=f"Registration is not open for this camp (status: {camp.status}).",
                )
            active_regs = db.query(Registration).filter(Registration.camp_id == camp.id, Registration.status != "CANCELLED").count()
            if camp.capacity and active_regs >= camp.capacity:
                raise HTTPException(status_code=400, detail="Selected health camp has reached full capacity.")
        if not camp:
            camp = db.query(HealthCamp).filter(HealthCamp.status.in_(["REGISTRATION_OPEN", "IN_PROGRESS"])).order_by(HealthCamp.camp_date.asc()).first()

        if camp:
            existing_dup = find_duplicate_camp_registration(db, camp.id, clean_mobile, current_user)
            if existing_dup:
                raise HTTPException(
                    status_code=409,
                    detail=f"Duplicate registration prevented: you are already registered for '{camp.name}' (Ref: {existing_dup.registration_code or existing_dup.request_id}). A patient can only hold one active entry per camp.",
                )

        profile = resolve_or_create_patient_profile_for_registration(
            db,
            current_user=current_user,
            full_name=reg_data.full_name or "",
            age=reg_data.age,
            gender=norm_gender or reg_data.gender,
            mobile_number=clean_mobile,
            address=reg_data.address or "",
            additional_details=reg_data.additional_details,
        )

        sym_clean = (reg_data.symptoms or "").strip()
        add_clean = (reg_data.additional_details or "").strip()
        combined_symptoms = sym_clean
        if add_clean and add_clean.lower() not in ("none", "none reported", "na", "n/a", "कोई नहीं"):
            combined_symptoms = f"{sym_clean} | Additional Details: {add_clean}" if sym_clean else f"Additional Details: {add_clean}"

        request_id = f"req_{uuid.uuid4().hex[:8]}"
        reg_row = Registration(
            request_id=request_id,
            camp_id=camp.id if camp else None,
            patient_profile_id=profile.id,
            user_id=current_user.id if current_user else None,
            full_name=(reg_data.full_name or "").strip().title(),
            age=int(reg_data.age),
            gender=norm_gender or (reg_data.gender or ""),
            mobile_number=clean_mobile,
            address=(reg_data.address or "").strip(),
            health_service=norm_svc,
            symptoms=combined_symptoms,
            consent_accepted=True,
            registration_source="CONVERSATIONAL_AI",
            status="PENDING_RPA",
            rpa_verified=False,
        )
        db.add(reg_row)
        db.flush()

        job = dispatch_registration_to_uipath(db, reg_row)
        db.commit()

        return SubmitResponse(
            request_id=request_id,
            job_uid=job.job_uid,
            status="submitted",
            message="Registration persisted cleanly and dispatched to UiPath Robot.",
        )
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail=f"Failed to submit registration: {str(e)}"
        )


@app.get("/api/registration/status/{request_id}", response_model=StatusResponse)
def status(request_id: str):
    """Check whether UiPath has processed a registration."""
    result = get_registration_status(request_id)
    return StatusResponse(**result)


@app.post("/api/voice/transcribe", response_model=TranscribeResponse)
def transcribe_voice(request: TranscribeRequest):
    """
    Transcribe spoken user audio using Groq Whisper API (whisper-large-v3-turbo).
    Accepts base64-encoded audio recorded directly from the browser microphone.
    """
    if not request.audio_base64:
        raise HTTPException(status_code=400, detail="No audio data provided.")

    try:
        audio_bytes = base64.b64decode(request.audio_base64)
        if len(audio_bytes) < 100:
            raise HTTPException(status_code=400, detail="Audio recording was too short or empty.")

        mime = (request.mime_type or "").lower()
        ext = "webm"
        if "wav" in mime:
            ext = "wav"
        elif "mp4" in mime or "m4a" in mime:
            ext = "m4a"
        elif "ogg" in mime:
            ext = "ogg"
        elif "mp3" in mime or "mpeg" in mime:
            ext = "mp3"

        text = transcribe_audio_with_groq(
            audio_bytes,
            filename=f"recording.{ext}",
            language=request.language
        )
        print(f"[Whisper Transcribe] input language={request.language}, result='{text}'")
        return TranscribeResponse(text=text, success=True)
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(
            status_code=500,
            detail=f"Speech transcription failed with Groq Whisper: {str(e)}"
        )


@app.get("/api/voice/tts")
async def text_to_speech(text: str, language: str = "hi", gender: str = "male"):
    """
    Generate authentic, studio-quality natural spoken audio using Edge Neural TTS.
    Defaults to Hindi Male voice: 'hi-IN-MadhurNeural' (and English Male: 'en-IN-PrabhatNeural').
    Smoothly falls back to Google TTS stream if necessary.
    """
    from fastapi.responses import Response

    if not text or not text.strip():
        raise HTTPException(status_code=400, detail="Text parameter is required.")

    # Clean markdown, asterisks, brackets, and bullet symbols
    clean_text = re.sub(r"[#*_`~>•]", " ", text)
    clean_text = re.sub(r"\((.*?)\)", r", \1, ", clean_text)
    clean_text = re.sub(r"\s+", " ", clean_text).strip()

    is_hindi = language == "hi" or bool(re.search(r"[\u0900-\u097F]", clean_text))

    # 1. Primary: Edge-TTS Neural Male Voice
    # hi-IN-MadhurNeural: Deep, warm, articulate, professional Indian male voice
    # en-IN-PrabhatNeural: Professional Indian English male voice
    voice_name = "hi-IN-MadhurNeural" if is_hindi else "en-IN-PrabhatNeural"

    try:
        import edge_tts
        communicate = edge_tts.Communicate(
            text=clean_text,
            voice=voice_name,
            rate="-2%",
            pitch="-2Hz"
        )
        audio_data = bytearray()
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio_data.extend(chunk["data"])

        if len(audio_data) > 0:
            return Response(content=bytes(audio_data), media_type="audio/mpeg")
    except Exception as e:
        print(f"[Warning] Edge-TTS failed, falling back to Google TTS: {e}")

    # 2. Secondary fallback: Google TTS stream
    try:
        import urllib.request
        import urllib.parse
        lang_code = "hi" if is_hindi else "en"
        encoded = urllib.parse.quote(clean_text[:180].strip())
        url = f"https://translate.google.com/translate_tts?ie=UTF-8&q={encoded}&tl={lang_code}&client=tw-ob"
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}
        )
        with urllib.request.urlopen(req, timeout=6) as resp:
            data = resp.read()
            if len(data) > 0:
                return Response(content=data, media_type="audio/mpeg")
    except Exception as e2:
        print(f"[Warning] Google TTS fallback failed: {e2}")

    raise HTTPException(status_code=502, detail="Failed to synthesize speech audio.")


def _merge_fields(
    current_state: dict,
    extracted: dict,
    user_message: str,
    missing_fields: list[str]
) -> tuple[dict, list[str], list[str]]:
    """
    Merge newly extracted fields into current registration state.
    Validates all inputs deterministically with realistic real-world rules:
    - Age: 1 to 100
    - Mobile: 10-digit Indian standard (starting with 6, 7, 8, 9)
    - Gender: Male, Female, Other
    - Full Name: At least 2 characters, contains letters
    - Health Service: Normalized to canonical 5 services
    - Address: At least 3 characters

    Returns:
        (updated_state, newly_validated_fields, clarifications_needed)
    """
    updated = current_state.copy()
    newly_validated = []
    clarifications_needed = []

    key_aliases = {
        "name": "full_name",
        "fullname": "full_name",
        "full_name": "full_name",
        "patient_name": "full_name",
        "candidate_name": "full_name",
        "age": "age",
        "years": "age",
        "gender": "gender",
        "sex": "gender",
        "mobile": "mobile_number",
        "phone": "mobile_number",
        "mobile_number": "mobile_number",
        "phone_number": "mobile_number",
        "contact": "mobile_number",
        "contact_number": "mobile_number",
        "address": "address",
        "location": "address",
        "city": "address",
        "locality": "address",
        "health_service": "health_service",
        "service": "health_service",
        "screening": "health_service",
        "checkup": "health_service",
        "symptoms": "symptoms",
        "chief_complaint": "symptoms",
        "complaint": "symptoms",
        "health_concern": "symptoms",
        "reason": "symptoms",
        "additional_details": "additional_details",
        "notes": "additional_details",
        "medical_notes": "additional_details",
        "allergies": "additional_details",
        "conditions": "additional_details",
    }

    for raw_key, new_value in extracted.items():
        canonical_key = key_aliases.get(str(raw_key).lower().strip())
        if not canonical_key or canonical_key not in updated:
            continue

        if new_value is None or new_value == "" or new_value == 0:
            continue

        current_value = updated[canonical_key]
        is_empty = (current_value is None or current_value == "" or current_value == 0)

        # 1. Age validation (Realistic: 1 to 100)
        if canonical_key == "age":
            try:
                age_val = int(new_value)
                if 1 <= age_val <= 100:
                    updated[canonical_key] = age_val
                    newly_validated.append("age")
                else:
                    clarifications_needed.append("age")
            except (ValueError, TypeError):
                clarifications_needed.append("age")

        # 2. Gender validation (Male, Female, Other)
        elif canonical_key == "gender":
            is_valid, normalized = normalize_gender(str(new_value))
            if is_valid:
                updated[canonical_key] = normalized
                newly_validated.append("gender")
            else:
                clarifications_needed.append("gender")

        # 3. Mobile Number validation (10 digits starting with 6-9)
        elif canonical_key == "mobile_number":
            cleaned = clean_mobile_number(str(new_value))
            if re.match(r"^[6-9]\d{9}$", cleaned):
                updated[canonical_key] = cleaned
                newly_validated.append("mobile_number")
            else:
                clarifications_needed.append("mobile_number")

        # 4. Full Name validation (2 to 60 characters, must have letters)
        elif canonical_key == "full_name":
            name_val = str(new_value).strip()
            if len(name_val) >= 2 and any(c.isalpha() for c in name_val) and not re.match(r"^[\d\W_]+$", name_val):
                updated[canonical_key] = name_val.title()
                newly_validated.append("full_name")
            else:
                clarifications_needed.append("full_name")

        # 5. Health Service validation
        elif canonical_key == "health_service":
            normalized_svc = normalize_health_service(str(new_value))
            if normalized_svc in HEALTH_SERVICES:
                updated[canonical_key] = normalized_svc
                newly_validated.append("health_service")
            else:
                clarifications_needed.append("health_service")

        # 6. Address validation
        elif canonical_key == "address":
            addr_val = str(new_value).strip()
            if len(addr_val) >= 3 and not re.match(r"^[\d\W_]+$", addr_val):
                updated[canonical_key] = addr_val
                newly_validated.append("address")
            else:
                clarifications_needed.append("address")

        # 7 & 8. Operational Symptoms and Additional Medical Notes
        elif canonical_key in ("symptoms", "additional_details"):
            val_str = str(new_value).strip()
            if val_str:
                updated[canonical_key] = val_str[:250]
                newly_validated.append(canonical_key)

    # Detect user attempts in the raw message if not extracted by LLM
    raw_text = user_message.strip()
    digits_only = re.sub(r"\D", "", raw_text)

    # If mobile is missing and user sent 7+ digits that failed validation
    if not updated.get("mobile_number") and "mobile_number" in missing_fields:
        if len(digits_only) >= 7 and "mobile_number" not in newly_validated:
            if not re.match(r"^[6-9]\d{9}$", clean_mobile_number(raw_text)):
                if "mobile_number" not in clarifications_needed:
                    clarifications_needed.append("mobile_number")

    # If age is missing and user message has out-of-range number
    if not updated.get("age") and "age" in missing_fields:
        # Check for standalone numbers or age keywords
        age_patterns = re.findall(r"\b(\d{1,4})\b", raw_text)
        for cand in age_patterns:
            c_val = int(cand)
            if c_val > 100 or c_val < 1:
                # User typed an unrealistic number
                if "age" not in clarifications_needed and "age" not in newly_validated:
                    clarifications_needed.append("age")
                    break

    # If gender is missing, check user message for direct answers or ambiguous attempts
    if not updated.get("gender") and "gender" in missing_fields:
        lower_msg = raw_text.lower()
        if re.search(r'\b(m|male|man|boy|gentleman|purush|aadmi|पुरुष|लड़का|आदमी)\b', lower_msg):
            updated["gender"] = "Male"
            newly_validated.append("gender")
            if "gender" in clarifications_needed:
                clarifications_needed.remove("gender")
        elif re.search(r'\b(f|female|woman|girl|lady|mahila|aurat|stri|महिला|लड़की|औरत|स्त्री)\b', lower_msg):
            updated["gender"] = "Female"
            newly_validated.append("gender")
            if "gender" in clarifications_needed:
                clarifications_needed.remove("gender")
        elif re.search(r'\b(o|other|transgender|non-binary|anya|अन्य)\b', lower_msg):
            updated["gender"] = "Other"
            newly_validated.append("gender")
            if "gender" in clarifications_needed:
                clarifications_needed.remove("gender")
        elif "gender" in lower_msg or "sex" in lower_msg or "लिंग" in lower_msg or "जेंडर" in lower_msg:
            if "gender" not in newly_validated and "gender" not in clarifications_needed:
                clarifications_needed.append("gender")

    # If address is missing, check user message for location names (e.g. "neoria", "sherpur", "pilibhit")
    if not updated.get("address") and "address" in missing_fields and "address" not in newly_validated:
        lower_msg = raw_text.lower()
        if (
            len(raw_text) >= 3
            and not digits_only
            and not any(g in lower_msg for g in ["hello", "hi", "hey", "namaste", "नमस्ते", "yes", "no", "ok", "okay"])
            and not re.search(r'\b(male|female|other|पुरुष|महिला|अन्य)\b', lower_msg)
            and not any(s.lower() in lower_msg for s in HEALTH_SERVICES)
        ):
            # If full_name is already captured or user message contains locality keywords/specific localities
            if updated.get("full_name") or any(m in lower_msg for m in ["nagar", "colony", "street", "road", "vihar", "city", "lane", "village", "dist", "district", "jila", "neoria", "sherpur", "pilibhit", "इलाका", "मोहल्ला", "गांव", "शहर", "नगर", "कॉलोनी"]):
                updated["address"] = raw_text.strip()
                newly_validated.append("address")
                if "address" in clarifications_needed:
                    clarifications_needed.remove("address")

    # If full_name is missing, check user message for standalone names
    if not updated.get("full_name") and "full_name" in missing_fields and "full_name" not in newly_validated:
        words = raw_text.split()
        lower_msg = raw_text.lower()
        if (
            1 <= len(words) <= 4
            and len(raw_text) >= 2
            and not digits_only
            and not any(g in lower_msg for g in ["hello", "hi", "hey", "namaste", "नमस्ते", "yes", "no", "ok", "okay"])
            and not re.search(r'\b(male|female|other|पुरुष|महिला|अन्य)\b', lower_msg)
            and not any(s.lower() in lower_msg for s in HEALTH_SERVICES)
            and not any(m in lower_msg for m in ["nagar", "colony", "street", "road", "vihar", "city", "lane", "village", "neoria"])
        ):
            updated["full_name"] = raw_text.strip().title()
            newly_validated.append("full_name")
            if "full_name" in clarifications_needed:
                clarifications_needed.remove("full_name")

    # Operational triage fallback: capture direct answers when Symptoms or Additional Details is the active question
    next_missing = missing_fields[0] if missing_fields else None
    if next_missing == "symptoms" and not updated.get("symptoms") and "symptoms" not in newly_validated and not clarifications_needed:
        lower_msg = raw_text.lower()
        if raw_text and not re.match(r"^\d+$", raw_text):
            updated["symptoms"] = (
                "Routine checkup (no active symptoms)"
                if lower_msg in ("none", "no", "nothing", "na", "n/a", "nil", "no symptoms", "नहीं", "कोई नहीं")
                else raw_text[:250]
            )
            newly_validated.append("symptoms")
    elif next_missing == "additional_details" and not updated.get("additional_details") and "additional_details" not in newly_validated and not clarifications_needed:
        lower_msg = raw_text.lower()
        if raw_text:
            updated["additional_details"] = (
                "None reported"
                if lower_msg in ("none", "no", "nothing", "na", "n/a", "nil", "no allergies", "नहीं", "कोई नहीं", "कोई एलर्जी नहीं")
                else raw_text[:250]
            )
            newly_validated.append("additional_details")

    return updated, newly_validated, clarifications_needed
