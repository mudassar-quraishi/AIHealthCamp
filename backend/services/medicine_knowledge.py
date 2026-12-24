"""
Verified Medicine Knowledge Engine & Contextual AI Medicine Assistant.
Enforces strict medical safety rules:
- Only serves verified database / formulary / official openFDA-RxNorm metadata.
- Never fabricates unknown medicine facts.
- Never diagnoses, prescribes, alters dosages, recommends stopping therapy,
  suggests substitutes, or advises doubling missed doses.
"""

import re
from typing import Optional
from sqlalchemy.orm import Session

from db_models import (
    MedicationSchedule,
    MedicineCatalog,
    MedicineInfoSource,
    Prescription,
    PrescriptionMedicine,
    ScheduledDose,
)
from groq_service import chat_with_groq, _get_client
from config import GROQ_API_KEY


PROHIBITED_INTENT_PATTERNS = [
    (
        r"\b(diagnos|what disease do i have|do i have diabetes|do i have hypertension|kya mujhe bimari)\b",
        "I cannot diagnose medical conditions or infer diagnoses from your medicines. Please consult a qualified doctor at the health camp or clinic.",
        "मुझे किसी बीमारी का निदान (diagnosis) करने की अनुमति नहीं है। कृपया सही चिकित्सा परामर्श के लिए शिविर के डॉक्टर से मिलें।",
    ),
    (
        r"\b(double|two doses|2 doses|missed dose take twice|ek saath do goli|do khurak)\b",
        "SAFETY WARNING: Never double a missed dose unless explicitly instructed by your doctor or pharmacist. Review your schedule instructions or contact a clinician right away.",
        "सुरक्षा चेतावनी: कभी भी छूटी हुई दवा की दोहरी खुराक (double dose) न लें। कृपया अपने डॉक्टर या फार्मासिस्ट से तुरंत सलाह लें।",
    ),
    (
        r"\b(stop taking|should i stop|discontinue|band kar du|chhod du|replace|substitute|instead of|badal lu)\b",
        "Do not stop, change dosage, or substitute any prescribed medicine on your own. Only your prescribing doctor or licensed pharmacist can authorize treatment changes.",
        "अपनी मर्जी से कोई भी दवा बंद न करें, न खुराक बदलें और न ही कोई दूसरी दवा लें। किसी भी बदलाव के लिए डॉक्टर या फार्मासिस्ट से सलाह लें।",
    ),
    (
        r"\b(increase dose|decrease dose|change dosage|prescribe|recommend medicine|kaun si dawa lu|khurak badha)\b",
        "As an administrative support assistant, I cannot prescribe medicines or modify prescribed dosages. Let me connect or flag this concern for a camp doctor.",
        "मैं कोई दवा लिख नहीं सकता और न ही खुराक बदल सकता हूँ। कृपया उचित सलाह के लिए डॉक्टर से परामर्श करें।",
    ),
]


def format_medicine_knowledge_card(med: MedicineCatalog, language: str = "en") -> dict:
    is_hi = language == "hi"
    return {
        "id": med.id,
        "brand_name": med.brand_name,
        "generic_name": med.generic_name,
        "active_ingredient": med.active_ingredient,
        "strength": med.strength,
        "dosage_form": med.dosage_form,
        "category": med.category,
        "rxnorm_cui": med.rxnorm_cui,
        "general_established_uses": med.general_uses_hi if is_hi else med.general_uses_en,
        "how_it_works": med.how_it_works_hi if is_hi else med.how_it_works_en,
        "common_side_effects": med.common_side_effects_hi if is_hi else med.common_side_effects_en,
        "precautions": med.precautions_hi if is_hi else med.precautions_en,
        "storage_instructions": (
            (med.storage_instructions_hi if is_hi else med.storage_instructions_en)
            or ("पैकेट पर दिए गए निर्देशों के अनुसार सुरक्षित रखें।" if is_hi else "Store as directed on label.")
        ),
        "information_source": med.source_name,
        "source_retrieved_at": med.source_retrieved_at.isoformat() if med.source_retrieved_at else None,
        "distinction_notice": (
            "ध्यान दें: यहाँ दी गई जानकारी इस दवा के सामान्य चिकित्सीय उपयोग को बताती है, न कि आपके डॉक्टर द्वारा विशेष रूप से इसे लिखने के कारण को।"
            if is_hi
            else "Note: This summarizes the medicine's general established medical uses — it does not diagnose why your specific doctor prescribed it for your visit."
        ),
    }


def lookup_medicine_by_query(db: Session, q: str, language: str = "en") -> list[dict]:
    term = (q or "").strip().lower()
    if not term:
        meds = db.query(MedicineCatalog).order_by(MedicineCatalog.brand_name.asc()).all()
    else:
        meds = [
            m
            for m in db.query(MedicineCatalog).all()
            if term in m.brand_name.lower()
            or term in m.generic_name.lower()
            or term in m.active_ingredient.lower()
            or term in m.category.lower()
        ]
    return [format_medicine_knowledge_card(m, language=language) for m in meds]


def get_medicine_guide_for_rx_item(
    db: Session,
    med: PrescriptionMedicine,
    language: str = "en",
    source_type: str = "UPLOADED_IMAGE",
) -> dict:
    """
    Build structured usage, mechanism, side effects, storage, and safety warnings
    for any parsed (patient-uploaded) or doctor-prescribed medicine item.
    """
    is_hi = language == "hi"
    catalog: Optional[MedicineCatalog] = None
    if med.catalog_medicine_id:
        catalog = db.query(MedicineCatalog).filter(MedicineCatalog.id == med.catalog_medicine_id).first()

    warnings: list[str] = []
    if source_type != "DOCTOR_DIGITAL" and not med.is_verified:
        warnings.append(
            "स्वयं अपलोड किए गए पर्चे से AI/OCR द्वारा पढ़ा गया: दवा लेने से पहले नाम, ताकत और खुराक अपने मूल पर्चे से जरूर मिला लें।"
            if is_hi
            else "Self-uploaded prescription (AI/OCR parsed): confirm medicine name, strength, and dose against your physical prescription."
        )
    if med.uncertainty_reason:
        warnings.append(med.uncertainty_reason)
    if med.is_prn:
        warnings.append(
            "आवश्यकता पड़ने पर (SOS/PRN) दवा: केवल लक्षण होने पर ही लें; बिना डॉक्टर की सलाह रोजाना रिमाइंडर न लगाएं।"
            if is_hi
            else "As-needed (SOS/PRN) medicine: take only when symptoms occur rather than setting mandatory recurring daily reminders."
        )
    meal = (med.meal_instruction or "").upper()
    if meal == "BEFORE_MEAL":
        warnings.append("Take on an empty stomach / before meals as instructed." if not is_hi else "भोजन से पहले (खाली पेट) लेने का निर्देश है।")
    elif meal == "AFTER_MEAL":
        warnings.append("Take after food/meals to minimize stomach upset." if not is_hi else "पेट में जलन से बचने के लिए भोजन के बाद लें।")

    if catalog:
        precautions = catalog.precautions_hi if is_hi else catalog.precautions_en
        if precautions:
            warnings.append(precautions)
        warnings.append(
            "छूटी हुई खुराक की भरपाई के लिए दोहरी खुराक न लें। एलर्जी होने पर तुरंत डॉक्टर से संपर्क करें।"
            if is_hi
            else "Never double a missed dose. Check known drug allergies before taking."
        )
        return {
            "matched_catalog": True,
            "brand_name": catalog.brand_name,
            "generic_name": catalog.generic_name,
            "category": catalog.category,
            "rxnorm_cui": catalog.rxnorm_cui,
            "general_uses": catalog.general_uses_hi if is_hi else catalog.general_uses_en,
            "how_it_works": catalog.how_it_works_hi if is_hi else catalog.how_it_works_en,
            "common_side_effects": catalog.common_side_effects_hi if is_hi else catalog.common_side_effects_en,
            "precautions": precautions,
            "storage_instructions": (
                (catalog.storage_instructions_hi if is_hi else catalog.storage_instructions_en)
                or ("पैकेट के निर्देशानुसार सुरक्षित रखें।" if is_hi else "Store as directed on pack.")
            ),
            "source_name": catalog.source_name,
            "warnings": warnings,
        }

    # Unmatched medicine: never fabricate unverified drug facts — emit honest caution warnings
    warnings.append(
        "यह दवा स्थानीय सत्यापित सूची में नहीं मिली — किसी भी संभावित साइड इफेक्ट या दूसरी दवाओं के साथ असर के लिए डॉक्टर या फार्मासिस्ट से सलाह लें।"
        if is_hi
        else "Not matched in local verified formulary catalog — check exact usage, drug interactions, and allergies with a pharmacist or doctor."
    )
    warnings.append(
        "छूटी हुई खुराक की भरपाई के लिए दोहरी खुराक न लें।"
        if is_hi
        else "Never double a missed dose."
    )
    return {
        "matched_catalog": False,
        "brand_name": med.brand_name or med.medicine_name or ("अस्पष्ट दवा" if is_hi else "Unrecognized Medicine"),
        "generic_name": med.generic_name,
        "category": "दवा संदर्भ सत्यापित करें" if is_hi else "Verify Formulary Reference",
        "rxnorm_cui": None,
        "general_uses": (
            f"पर्चे में दर्ज खुराक: {med.dosage or 'निर्देशानुसार'} • {med.frequency or med.frequency_abbreviation or 'पर्चे अनुसार'}। सटीक उपयोग के लिए फार्मासिस्ट से पुष्टि करें।"
            if is_hi
            else f"Parsed from prescription: {med.dosage or 'As directed'} • {med.frequency or med.frequency_abbreviation or 'Follow written directions'}. Confirm exact indication with your pharmacist."
        ),
        "how_it_works": (
            "इस दवा का कार्य-विवरण स्थानीय डेटाबेस में उपलब्ध नहीं है।"
            if is_hi
            else "Formulary mechanism reference not cached locally for this brand/generic."
        ),
        "common_side_effects": (
            "संभावित दुष्प्रभावों के लिए दवा के पैकेट की पर्ची या डॉक्टर से सलाह लें।"
            if is_hi
            else "Consult package leaflet or prescribing clinician for medicine-specific side effects."
        ),
        "precautions": (
            "दवा लेने से पहले नाम, ताकत और अपनी एलर्जी की जांच अवश्य करें।"
            if is_hi
            else "Verify identity, strength, and drug allergies before taking."
        ),
        "storage_instructions": (
            "बच्चों की पहुँच से दूर 25°C से कम सूखे व ठंडे स्थान पर रखें।"
            if is_hi
            else "Store in a cool, dry place below 25°C away from children."
        ),
        "source_name": "पर्चे से प्राप्त मार्गदर्शन (फार्मासिस्ट से पुष्टि करें)" if is_hi else "Parsed Prescription Guidance (Verify Formulary)",
        "warnings": warnings,
    }


def answer_medicine_assistant_question(
    db: Session,
    patient_profile_id: int,
    question: str,
    language: str = "en",
) -> dict:
    """
    Answer patient questions strictly grounded in THEIR verified prescriptions,
    confirmed schedules, taken/missed doses, and verified MedicineCatalog facts.
    """
    q_text = (question or "").strip()
    is_hi = language == "hi" or bool(re.search(r"[\u0900-\u097F]", q_text))

    # 1. Hard safety check first (deterministic)
    for pattern, msg_en, msg_hi in PROHIBITED_INTENT_PATTERNS:
        if re.search(pattern, q_text, re.IGNORECASE):
            return {
                "answer": msg_hi if is_hi else msg_en,
                "safety_escalated": True,
                "sources": ["CampPulse Clinical Safety Guardrail"],
                "grounded_records_used": True,
            }

    # 2. Load patient's active prescriptions (both doctor-written and patient-uploaded parsed) & schedules
    verified_rxs = (
        db.query(Prescription)
        .filter(
            Prescription.patient_profile_id == patient_profile_id,
            Prescription.status.in_(["EXTRACTION_COMPLETED", "PARSED_READY", "VERIFIED", "SCHEDULE_PENDING", "SCHEDULE_ACTIVE", "COMPLETED"]),
        )
        .all()
    )
    schedules = (
        db.query(MedicationSchedule)
        .filter(MedicationSchedule.patient_profile_id == patient_profile_id)
        .all()
    )
    doses = (
        db.query(ScheduledDose)
        .filter(ScheduledDose.patient_profile_id == patient_profile_id)
        .order_by(ScheduledDose.scheduled_at_utc.asc())
        .all()
    )

    # Next upcoming confirmed reminder & taken doses
    pending_doses = [d for d in doses if d.status in ("PENDING", "REMINDED", "SNOOZED")]
    taken_doses = [d for d in doses if d.status == "TAKEN"]

    q_low = q_text.lower()

    # Deterministic check for schedule/adherence queries
    if any(k in q_low for k in ["next reminder", "when is my next", "upcoming", "अगली दवा", "कब लेनी"]):
        if not pending_doses:
            ans = (
                "आपकी कोई आगामी पुष्टि की गई दवा शेष नहीं है।"
                if is_hi
                else "You currently have no upcoming scheduled doses pending."
            )
        else:
            nxt = pending_doses[0]
            ans = (
                f"आपका अगला अनुस्मारक {nxt.medicine_display_name} ({nxt.dosage_label}) के लिए {nxt.scheduled_local_date} को {nxt.scheduled_local_time} बजे निर्धारित है।"
                if is_hi
                else f"Your next confirmed reminder is for {nxt.medicine_display_name} ({nxt.dosage_label}) on {nxt.scheduled_local_date} at {nxt.scheduled_local_time}."
            )
        return {
            "answer": ans,
            "safety_escalated": False,
            "sources": ["Confirmed Medication Schedule"],
            "grounded_records_used": True,
        }

    if any(k in q_low for k in ["already marked", "taken today", "which medicines have i", "ली जा चुकी", "ले ली"]):
        if not taken_doses:
            ans = (
                "अभी तक कोई भी खुराक 'ली गई' (Taken) के रूप में दर्ज नहीं हुई है।"
                if is_hi
                else "No doses have been marked as taken yet in your adherence log."
            )
        else:
            summary = ", ".join(f"{d.medicine_display_name} ({d.scheduled_local_date} {d.scheduled_local_time})" for d in taken_doses[-5:])
            ans = (
                f"आपने अब तक यह खुराक दर्ज की हैं: {summary}।"
                if is_hi
                else f"You have marked these recent doses as taken: {summary}."
            )
        return {
            "answer": ans,
            "safety_escalated": False,
            "sources": ["Patient Adherence Log"],
            "grounded_records_used": True,
        }

    if "twice daily" in q_low or "bd" in q_low or "od" in q_low or "tds" in q_low or "qid" in q_low:
        ans = (
            "प्रिस्क्रिप्शन के संक्षिप्त शब्द मार्गदर्शन के लिए होते हैं: OD = दिन में एक बार, BD = दिन में दो बार (लगभग 12 घंटे के अंतर से), TDS = दिन में तीन बार, QID = दिन में चार बार, HS = रात को सोने से पहले, SOS/PRN = आवश्यकता पड़ने पर। अपनी पुष्टि की गई समय-सारणी ही अपनाएं।"
            if is_hi
            else "Common prescription shorthand guides timing frequency: OD = Once daily, BD = Twice daily (morning & night), TDS = Three times daily, QID = Four times daily, HS = At bedtime, SOS/PRN = Only as needed. Always confirm exact times in your verified Medication Schedule."
        )
        return {
            "answer": ans,
            "safety_escalated": False,
            "sources": ["Standard Prescription Terminology Reference"],
            "grounded_records_used": True,
        }

    # Check medicines attached to patient's active prescriptions or catalog
    rx_meds: list[PrescriptionMedicine] = []
    for rx in verified_rxs:
        rx_meds.extend([m for m in rx.medicines if (m.medicine_name or m.brand_name)])

    matched_catalog: Optional[MedicineCatalog] = None
    matched_rx_med: Optional[PrescriptionMedicine] = None
    for pm in rx_meds:
        candidates = [pm.medicine_name or "", pm.brand_name or "", pm.generic_name or ""]
        if any(c.lower() in q_low or any(w in q_low for w in c.lower().split() if len(w) > 3) for c in candidates):
            matched_rx_med = pm
            if pm.catalog_medicine_id:
                matched_catalog = db.query(MedicineCatalog).filter(MedicineCatalog.id == pm.catalog_medicine_id).first()
            break

    if not matched_catalog:
        for cat in db.query(MedicineCatalog).all():
            if cat.brand_name.lower() in q_low or cat.generic_name.lower() in q_low:
                matched_catalog = cat
                break

    if not matched_catalog:
        return {
            "answer": (
                "यह दवा या प्रश्न आपके दवा डेटाबेस में स्पष्ट रूप से मेल नहीं खाता। कृपया दवा का नाम लिखें या हमारे फार्मासिस्ट/डॉक्टर से संपर्क करें।"
                if is_hi
                else "I could not match that question cleanly to a medicine in your prescription or formulary catalog. Please name a medicine from your list or speak with a pharmacist/doctor."
            ),
            "safety_escalated": True,
            "sources": ["Verified Formulary Gate"],
            "grounded_records_used": True,
        }

    _MEAL_LABELS = {
        "BEFORE_MEAL": ("Before meal", "भोजन से पहले"),
        "AFTER_MEAL": ("After meal", "भोजन के बाद"),
        "AT_BEDTIME": ("At bedtime", "सोते समय"),
        "WITH_FOOD": ("With food", "भोजन के साथ"),
        "ANY": ("Any time", "किसी भी समय"),
    }

    card = format_medicine_knowledge_card(matched_catalog, language="hi" if is_hi else "en")
    if is_hi:
        parts = [
            f"**{card['brand_name']} ({card['generic_name']}, {card['strength']})** — *{card['category']}*",
            f"• **सामान्य उपयोग:** {card['general_established_uses']}",
            f"• **यह कैसे काम करती है:** {card['how_it_works']}",
            f"• **सामान्य दुष्प्रभाव:** {card['common_side_effects']}",
            f"• **भंडारण:** {card['storage_instructions']}",
            f"• **सावधानियां:** {card['precautions']}",
        ]
        if matched_rx_med:
            origin_tag_hi = "सत्यापित प्रिस्क्रिप्शन" if matched_rx_med.is_verified else "स्वयं अपलोड किए गए पर्चे (कृपया खुराक की जांच करें)"
            meal_key = str(matched_rx_med.meal_instruction or "").upper().strip()
            meal_label_hi = _MEAL_LABELS.get(meal_key, (None, matched_rx_med.meal_instruction or "निर्देशानुसार"))[1]
            parts.append(
                f"• **आपके {origin_tag_hi} के निर्देश:** {matched_rx_med.dosage} — {matched_rx_med.frequency} ({meal_label_hi})"
            )
        parts.append(f"_{card['distinction_notice']}_ (स्रोत: {card['information_source']})")
    else:
        parts = [
            f"**{card['brand_name']} ({card['generic_name']}, {card['strength']})** — *{card['category']}*",
            f"• **General uses:** {card['general_established_uses']}",
            f"• **How it works:** {card['how_it_works']}",
            f"• **Common side effects:** {card['common_side_effects']}",
            f"• **Storage:** {card['storage_instructions']}",
            f"• **Precautions:** {card['precautions']}",
        ]
        if matched_rx_med:
            origin_tag = "verified prescription" if matched_rx_med.is_verified else "self-uploaded parsed prescription (confirm dose)"
            meal_key = str(matched_rx_med.meal_instruction or "").upper().strip()
            meal_label = _MEAL_LABELS.get(meal_key, (matched_rx_med.meal_instruction or "As directed", None))[0]
            parts.append(
                f"• **Your {origin_tag} instructions:** {matched_rx_med.dosage} — {matched_rx_med.frequency} ({meal_label})"
            )
        parts.append(f"_{card['distinction_notice']}_ (Source: {card['information_source']})")

    return {
        "answer": "\n".join(parts),
        "safety_escalated": False,
        "sources": [card["information_source"]],
        "grounded_records_used": True,
    }
