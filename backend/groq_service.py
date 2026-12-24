"""
Groq API service — handles all communication with the Groq LLM.
Only this module talks to Groq; the rest of the backend never imports groq directly.
"""

import os
import json
from groq import Groq
from dotenv import load_dotenv

load_dotenv()

# Initialize Groq client
_client = None


def _get_client() -> Groq:
    """Lazy-initialize the Groq client."""
    global _client
    if _client is None:
        api_key = os.getenv("GROQ_API_KEY")
        if not api_key:
            raise ValueError("GROQ_API_KEY is not set in environment variables.")
        _client = Groq(api_key=api_key)
    return _client


def get_model() -> str:
    """Get the configured Groq model name."""
    return os.getenv("GROQ_MODEL", "openai/gpt-oss-20b")


def _fallback_extraction(messages: list[dict]) -> dict:
    """
    Intelligent rule-based fallback extractor used if Groq is unavailable,
    unconfigured, or times out. Fully supports both English and Hindi.
    """
    import re

    # Find the latest user message
    user_msg = ""
    for msg in reversed(messages):
        if msg.get("role") == "user":
            user_msg = msg.get("content", "")
            break

    extracted = {}
    lower_msg = user_msg.lower().strip()

    # Detect if conversation or user is in Hindi
    is_hindi = (
        bool(re.search(r"[\u0900-\u097F]", user_msg))
        or any("HINDI" in msg.get("content", "") for msg in messages if msg.get("role") == "system")
        or any(w in lower_msg for w in ["namaste", "mera", "meri", "naam", "umar", "saal", "purush", "mahila", "kripya", "dhanyawad", "shivir"])
    )

    # Convert Devanagari numerals to ASCII digits for parsing
    devanagari_digits = "०१२३४५६७८९"
    clean_user_msg = user_msg
    for d, ascii_digit in enumerate("0123456789"):
        clean_user_msg = clean_user_msg.replace(devanagari_digits[d], ascii_digit)

    # 1. Mobile Number (10 digits starting with 6-9)
    mobile_match = re.search(r'\b([6-9]\d{9})\b', clean_user_msg)
    if mobile_match:
        extracted["mobile_number"] = mobile_match.group(1)

    # 2. Gender
    if re.search(r'\b(female|woman|girl|mahila|aurat|stri|महिला|औरत|लड़की|स्त्री)\b', lower_msg):
        extracted["gender"] = "Female"
    elif re.search(r'\b(male|man|boy|purush|aadmi|पुरुष|लड़का|आदमी)\b', lower_msg):
        extracted["gender"] = "Male"
    elif re.search(r'\b(other|transgender|non-binary|anya|अन्य|तीसरा लिंग|तीसरा जेंडर)\b', lower_msg):
        extracted["gender"] = "Other"

    # 3. Age (1 to 100)
    age_match = re.search(r'\b(?:i am |i\'m |age is |age:?\s*|umar\s*(?:is|hai|:)?\s*|उम्र\s*(?:है|:)?\s*)?(\b\d{1,3}\b)\s*(?:saal|वर्ष|साल|years?|yrs?|y/o)?\s*(?:old)?\b', clean_user_msg, re.IGNORECASE)
    if age_match:
        val = int(age_match.group(1))
        # Ensure it's realistic human age and not part of mobile number
        if 1 <= val <= 100 and val != int(extracted.get("mobile_number", "0")[:2] or 0):
            extracted["age"] = val

    # 4. Health Service
    services_map = {
        "general": "General Checkup",
        "checkup": "General Checkup",
        "doctor": "General Checkup",
        "consult": "General Checkup",
        "सामान्य": "General Checkup",
        "जनरल": "General Checkup",
        "blood pressure": "Blood Pressure Check",
        "bp": "Blood Pressure Check",
        "hypertension": "Blood Pressure Check",
        "रक्तचाप": "Blood Pressure Check",
        "बीपी": "Blood Pressure Check",
        "ब्लड प्रेशर": "Blood Pressure Check",
        "sugar": "Diabetes Check",
        "diabetes": "Diabetes Check",
        "glucose": "Diabetes Check",
        "मधुमेह": "Diabetes Check",
        "शुगर": "Diabetes Check",
        "डायबिटीज": "Diabetes Check",
        "eye": "Eye Checkup",
        "vision": "Eye Checkup",
        "glasses": "Eye Checkup",
        "optometry": "Eye Checkup",
        "आंख": "Eye Checkup",
        "नेत्र": "Eye Checkup",
        "dental": "Dental Checkup",
        "teeth": "Dental Checkup",
        "tooth": "Dental Checkup",
        "dentist": "Dental Checkup",
        "दांत": "Dental Checkup",
        "दंत": "Dental Checkup",
    }
    for kw, service_name in services_map.items():
        if kw in lower_msg or kw in clean_user_msg:
            extracted["health_service"] = service_name
            break

    # 5. Full Name
    # Hindi name pattern
    hi_name_match = re.search(r"(?:मेरा नाम|नाम है|नाम|mera naam|naam hai|naam)\s+([^\s,]+(?:\s+[^\s,]+)?)", user_msg, re.IGNORECASE)
    if hi_name_match:
        cand = hi_name_match.group(1).strip()
        cand = re.sub(r"\s+(?:hai|h|है|हूँ|हुँ)$", "", cand, flags=re.IGNORECASE).strip()
        if len(cand) >= 2 and not any(w in cand.lower() for w in ["umar", "saal", "purush", "mahila"]):
            extracted["full_name"] = cand.title()
    else:
        name_match = re.search(r"(?:my name is|i am|i'm|name is|call me)\s+([A-Za-z\s]{2,30})", user_msg, re.IGNORECASE)
        if name_match:
            candidate = name_match.group(1).strip()
            words = candidate.split()
            if len(words) <= 4 and not any(w.lower() in ["a", "the", "years", "old", "male", "female"] for w in words):
                extracted["full_name"] = candidate.title()
        elif len(user_msg.split()) in [2, 3] and not any(char.isdigit() for char in clean_user_msg) and "health" not in lower_msg and "check" not in lower_msg and "checkup" not in lower_msg and "शिविर" not in user_msg:
            # User replied with just their name e.g. "Rahul Sharma" or "मुदस्सिर खान"
            extracted["full_name"] = user_msg.strip().title()

    # 6. Address
    addr_match = re.search(r"(?:i live in|address is|from|at|pata|rehta|rehti|rahta|rahti|पता|निवासी|रहता हूँ|रहती हूँ|इलाका)\s*(?:hai|:)?\s*([^\s,]+(?:\s+[^\s,]+)?)", user_msg, re.IGNORECASE)
    if addr_match:
        extracted["address"] = addr_match.group(1).strip()
    elif ("nagar" in lower_msg or "colony" in lower_msg or "street" in lower_msg or "road" in lower_msg or "vihar" in lower_msg or "city" in lower_msg or "lane" in lower_msg or "नगर" in user_msg or "कॉलोनी" in user_msg):
        extracted["address"] = user_msg.strip()

    # Find already recorded fields and missing fields from system context if present
    system_text = ""
    for msg in messages:
        if msg.get("role") == "system":
            system_text = msg.get("content", "")
            break

    # Determine remaining missing fields before evaluating free-text symptom/note turn
    known_before = set()
    for fld in ["full_name", "age", "gender", "mobile_number", "address", "health_service", "symptoms", "additional_details"]:
        if f"- {fld}:" in system_text and f"- {fld}: None" not in system_text and f"- {fld}: " in system_text:
            known_before.add(fld)

    missing_order = ["full_name", "age", "gender", "mobile_number", "address", "health_service", "symptoms", "additional_details"]
    next_missing_before = next((f for f in missing_order if f not in known_before), None)

    # 7 & 8. Symptoms / Operational Additional Details (never invent unstated medical facts)
    if "symptoms" not in known_before and ("symptoms" not in extracted):
        if any(k in lower_msg for k in ("symptom", "pain", "fever", "cough", "headache", "blur", "dizz", "checkup", "routine", "बुखार", "दर्द", "खांसी", "चक्कर", "लक्षण")):
            extracted["symptoms"] = user_msg.strip()[:220]
        elif next_missing_before == "symptoms" and not any(k in extracted for k in ("mobile_number", "age", "gender", "address")) and user_msg.strip():
            extracted["symptoms"] = (
                "Routine checkup (no active symptoms)"
                if lower_msg in ("none", "no", "nothing", "na", "n/a", "nil", "नहीं", "कोई नहीं")
                else user_msg.strip()[:220]
            )

    if "additional_details" not in known_before and ("additional_details" not in extracted):
        if any(k in lower_msg for k in ("allerg", "diabet", "hypertens", "medicine", "taking", "chronic", "pregnant", "एलर्जी", "दवा", "शुगर", "बीपी")):
            extracted["additional_details"] = user_msg.strip()[:220]
        elif next_missing_before == "additional_details" and user_msg.strip():
            extracted["additional_details"] = (
                "None reported"
                if lower_msg in ("none", "no", "nothing", "na", "n/a", "nil", "no allergies", "नहीं", "कोई नहीं", "कोई एलर्जी नहीं")
                else user_msg.strip()[:220]
            )

    known_fields = known_before | set(extracted.keys())
    still_missing = [f for f in missing_order if f not in known_fields]

    # Formulate conversational reply and phonetic speech_text
    if is_hindi:
        if not still_missing:
            svc = extracted.get("health_service", "स्वास्थ्य शिविर")
            reply = f"बहुत बढ़िया! मैंने आपकी सभी जानकारी {svc} के लिए दर्ज कर ली है। कृपया दाईं ओर अपने विवरण की जांच करें।"
            speech_text = "Bahut badhiya! Maine aapki sabhi jankari darj kar li hai. Kripya danyi aur apne vivaran ki jaanch karein."
        elif "full_name" in still_missing:
            reply = "नमस्ते! आज के स्वास्थ्य शिविर में आपका स्वागत है। रजिस्ट्रेशन शुरू करने के लिए कृपया अपना पूरा नाम बताएं।"
            speech_text = "Namaste! Aaj ke swasthya shivir mein aapka swagat hai. Registration shuru karne ke liye kripya apna pura naam batayein."
        elif "age" in still_missing and "gender" in still_missing:
            fn = extracted.get("full_name") or ""
            greeting = f"धन्यवाद {fn} जी! " if fn else "धन्यवाद! "
            reply = f"{greeting}कृपया अपनी उम्र और जेंडर (पुरुष/महिला/अन्य) बताएं?"
            speech_text = "Dhanyawad! Kripya apni umar aur gender batayein?"
        elif "gender" in still_missing:
            reply = "कृपया अपना जेंडर (पुरुष/महिला/अन्य) बताएं?"
            speech_text = "Kripya apna gender batayein?"
        elif "age" in still_missing:
            reply = "कृपया अपनी उम्र बताएं?"
            speech_text = "Kripya apni umar batayein?"
        elif "mobile_number" in still_missing:
            reply = "धन्यवाद! कृपया अपना 10 अंकों का मोबाइल नंबर बताएं ताकि हम आपका स्वास्थ्य पास बना सकें।"
            speech_text = "Dhanyawad! Kripya apna 10 ankon ka mobile number batayein taki hum aapka swasthya pass bana sakein."
        elif "address" in still_missing:
            reply = "कृपया अपना निवास क्षेत्र या पता बताएं?"
            speech_text = "Kripya apna nivas kshetra ya pata batayein?"
        elif "health_service" in still_missing:
            reply = "आज आप किस स्वास्थ्य जांच के लिए पंजीकरण कराना चाहते हैं? (जनरल चेकअप, बीपी, शुगर, आंख या दांत)"
            speech_text = "Aaj aap kis jaanch ke liye registration karwana chahte hain? General checkup, BP, sugar, aankh ya daant?"
        elif "symptoms" in still_missing:
            svc = extracted.get("health_service") or "चेकअप"
            reply = f"समझ गया, {svc}। आपको अभी क्या लक्षण या स्वास्थ्य समस्या है? (सामान्य जांच के लिए 'कोई नहीं' लिखें)"
            speech_text = "Aapko abhi kya lakshan ya samasya hai? Samanya jaanch ke liye koi nahi likhein."
        elif "additional_details" in still_missing:
            reply = "धन्यवाद! क्या आपको कोई एलर्जी, शुगर/बीपी जैसी पुरानी समस्या, या कोई अन्य जानकारी डॉक्टर को बतानी है? ('कोई नहीं' लिख सकते हैं)"
            speech_text = "Kya aapko koi allergy, sugar ya BP ki samasya ya anya jankari doctor ko batani hai?"
        else:
            reply = "धन्यवाद! कृपया अपनी बाकी जानकारी बताएं।"
            speech_text = "Dhanyawad! Kripya apni baki jankari batayein."
    else:
        if not still_missing:
            svc = extracted.get("health_service", "today's health camp")
            reply = f"Thank you! I have recorded all your details for {svc}. Please check your Registration Passport on the right to review."
            speech_text = reply
        elif "full_name" in still_missing:
            reply = "Hello and welcome to CampPulse AI! To get you registered for today's health camp, could you please tell me your Full Name?"
            speech_text = reply
        elif "age" in still_missing and "gender" in still_missing:
            fn = extracted.get("full_name")
            greeting = f"Nice to meet you, {fn}! " if fn else "Thank you! "
            reply = f"{greeting}Could you please share your Age and Gender?"
            speech_text = reply
        elif "gender" in still_missing:
            reply = "Could you please tell me your gender (Male/Female/Other)?"
            speech_text = reply
        elif "age" in still_missing:
            reply = "Could you please share your age?"
            speech_text = reply
        elif "mobile_number" in still_missing:
            reply = "Got it! What is your 10-digit mobile number so we can send your appointment token and queue alerts?"
            speech_text = reply
        elif "address" in still_missing:
            reply = "What is your residential address or locality?"
            speech_text = reply
        elif "health_service" in still_missing:
            reply = "Which health camp service would you like to register for today? (General Checkup, Blood Pressure Check, Diabetes Check, Eye Checkup, or Dental Checkup)"
            speech_text = reply
        elif "symptoms" in still_missing:
            svc = extracted.get("health_service")
            prefix = f"Understood, selected service: {svc}. " if svc else ""
            reply = f"{prefix}What symptoms or health concerns are you experiencing today? (Or reply 'None' for a routine screening)"
            speech_text = reply
        elif "additional_details" in still_missing:
            reply = "Noted! Do you have any known allergies, existing conditions, ongoing medicines, or other details for the camp doctor? (Say 'None' if none)"
            speech_text = reply
        else:
            reply = "Could you please share your remaining details?"
            speech_text = reply

    return {
        "reply": reply,
        "speech_text": speech_text or reply,
        "extracted_fields": extracted
    }


def chat_with_groq(messages: list[dict]) -> dict:
    """
    Send messages to Groq and get the response.
    Supports automatic multi-model fallback (e.g. if primary hits 429 rate limit).
    If all Groq models are unavailable, falls back smoothly to conversational extraction.
    """
    api_key = os.getenv("GROQ_API_KEY", "")
    if not api_key or api_key == "your_groq_api_key_here":
        return _fallback_extraction(messages)

    client = _get_client()
    primary_model = get_model()
    # List of models in order of priority
    candidate_models = [primary_model]
    for m in ["qwen/qwen3.8-27b", "openai/gpt-oss-20b", "openai/gpt-oss-120b"]:
        if m not in candidate_models:
            candidate_models.append(m)

    last_exception = None
    for model_name in candidate_models:
        try:
            completion = client.chat.completions.create(
                model=model_name,
                messages=messages,
                temperature=0.3,
                max_tokens=1024,
                response_format={"type": "json_object"},
                timeout=8.0,
            )

            response_text = completion.choices[0].message.content

            # Parse the JSON response
            try:
                parsed = json.loads(response_text)
            except json.JSONDecodeError:
                return {
                    "reply": response_text,
                    "speech_text": response_text,
                    "extracted_fields": {}
                }

            reply = parsed.get("reply", response_text)
            speech_text = parsed.get("speech_text")
            extracted_fields = parsed.get("extracted_fields", {})

            # Flexible alias mappings in case LLM outputs "name" instead of "full_name", etc.
            aliases = {
                "full_name": ["full_name", "name", "fullName", "candidate_name", "patient_name"],
                "age": ["age", "years"],
                "gender": ["gender", "sex"],
                "mobile_number": ["mobile_number", "mobile", "phone", "contact", "phone_number"],
                "address": ["address", "location", "city", "locality"],
                "health_service": ["health_service", "service", "screening", "checkup"],
                "symptoms": ["symptoms", "chief_complaint", "complaint", "health_concern", "reason"],
                "additional_details": ["additional_details", "notes", "medical_notes", "allergies", "conditions"],
            }

            cleaned_fields = {}
            for canonical, alt_keys in aliases.items():
                for alt in alt_keys:
                    val = extracted_fields.get(alt)
                    if val is not None and val != "" and val != 0:
                        cleaned_fields[canonical] = val
                        break

            return {
                "reply": reply,
                "speech_text": speech_text,
                "extracted_fields": cleaned_fields
            }

        except Exception as e:
            last_exception = e
            err_msg = str(e)
            print(f"[Warning] Groq model '{model_name}' encountered: {err_msg[:120]}. Trying fallback model...")
            continue

    print(f"[Warning] All Groq models exhausted. Last error: {last_exception}. Utilizing fallback extractor.")
    fallback = _fallback_extraction(messages)
    try:
        if last_exception and hasattr(last_exception, "body") and isinstance(last_exception.body, dict):
            failed_gen = last_exception.body.get("error", {}).get("failed_generation", "")
            if failed_gen and len(failed_gen.strip()) > 5:
                fallback["reply"] = failed_gen.strip()
    except Exception:
        pass
    return fallback


def clean_transcribed_text(text: str) -> str:
    """
    Filter and clean any rare Whisper hallucinations or alien accented characters
    caused by background noise or mixed-language audio.
    """
    import re
    import unicodedata
    if not text:
        return ""

    # Known Indian place-name phonetics that Whisper confuses with Norse/Icelandic/Portuguese
    known_place_fixes = {
        'Víð': 'UP', 'víð': 'UP', 'Núria': 'Neoria', 'núria': 'neoria',
        'Sanpour': 'Sherpur', 'sanpour': 'sherpur', 'Jilapili': 'Pilibhit', 'jilapili': 'pilibhit'
    }
    for alien, rep in known_place_fixes.items():
        text = text.replace(alien, rep)

    # Clean specific non-ASCII Latin symbols
    special_syms = {'ð': 'dh', 'þ': 'th', 'ø': 'o', 'æ': 'ae', 'ß': 'ss', 'đ': 'd'}
    for sym, rep in special_syms.items():
        text = text.replace(sym, rep)

    # If text is primarily Latin (not Devanagari), strip diacritics (e.g. Núria -> Nuria)
    if not re.search(r'[\u0900-\u097F]', text):
        nfkd = unicodedata.normalize('NFKD', text)
        text = "".join([c for c in nfkd if not unicodedata.combining(c)])

    # Collapse repetitive hallucination loops (words or phrases repeated 2+ times in attention loop)
    text = re.sub(r'(\b[A-Za-z\u0900-\u097F]{2,}\b)(?:[\s,、\.\-]+(?:\1\b)){2,}', r'\1', text)
    text = re.sub(r'(\b[A-Za-z\u0900-\u097F]+\s+[A-Za-z\u0900-\u097F]+\b)(?:[\s,、\.\-]+(?:\1\b))+', r'\1', text)

    # Clean redundant punctuation and comma loops
    text = re.sub(r',[\s,]+', ', ', text)
    return text.strip(' ,.')


def transcribe_audio_with_groq(audio_bytes: bytes, filename: str = "speech.webm", language: str = None) -> str:
    """
    Transcribe audio bytes using Groq Whisper (whisper-large-v3-turbo).
    Provides rapid, highly accurate transcription tailored for health camp intake in English and Hindi.
    """
    client = _get_client()
    try:
        # A clean, concise prompt avoids attention-loop hallucinations
        kwargs = {
            "model": "whisper-large-v3-turbo",
            "file": (filename, audio_bytes),
            "prompt": "Community health camp participant registration intake in India: name, age, gender, mobile phone number, address locality, and checkup service.",
            "temperature": 0.0,
        }
        # Only specify language if explicitly Hindi. For English/mixed Hinglish, auto-detect prevents alien characters.
        if language == "hi":
            kwargs["language"] = "hi"

        completion = client.audio.transcriptions.create(**kwargs)
        raw_text = completion.text.strip()
        cleaned = clean_transcribed_text(raw_text)
        return cleaned
    except Exception as e:
        print(f"[Error] Groq Whisper transcription failed: {e}")
        raise e

