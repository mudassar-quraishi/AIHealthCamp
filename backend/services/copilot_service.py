"""
Administrative AI Camp Copilot Service.
Answers operational analytics questions strictly via predefined read-only DB query functions.
Never generates or executes freeform SQL, and avoids exposing unnecessary individual PII.
"""

from datetime import date, datetime, timezone
from sqlalchemy import func
from sqlalchemy.orm import Session

from config import GROQ_API_KEY
from db_models import (
    AutomationJob,
    CheckIn,
    Consultation,
    FollowUpAppointment,
    HealthCamp,
    InventoryBatch,
    MedicationSchedule,
    MedicineCatalog,
    PatientProfile,
    PlatformException,
    Prescription,
    QueueToken,
    Registration,
    ScheduledDose,
    User,
)
from groq_service import chat_with_groq
from services.medicine_knowledge import answer_medicine_assistant_question


def gather_readonly_operational_snapshot(db: Session) -> dict:
    """Predefined whitelisted aggregate queries only (no model-generated SQL)."""
    today = date.today()
    camps = db.query(HealthCamp).all()
    regs = db.query(Registration).all()
    today_regs = [r for r in regs if r.created_at and r.created_at.date() == today]
    checkins = db.query(CheckIn).all()
    jobs = db.query(AutomationJob).all()
    open_excs = db.query(PlatformException).filter(PlatformException.resolution_status == "OPEN").all()

    # Attendance per camp
    camp_attendance = []
    for c in camps:
        c_regs = sum(1 for r in regs if r.camp_id == c.id)
        c_chk = sum(1 for ch in checkins if ch.camp_id == c.id)
        camp_attendance.append({"camp": c.name, "status": c.status, "registrations": c_regs, "checked_in": c_chk})
    camp_attendance.sort(key=lambda x: x["checked_in"], reverse=True)

    # Low stock medicines
    low_stock = []
    for batch in db.query(InventoryBatch).all():
        if batch.quantity_available <= batch.reorder_threshold:
            med = db.query(MedicineCatalog).filter(MedicineCatalog.id == batch.medicine_id).first()
            low_stock.append(
                {
                    "medicine": med.brand_name if med else f"Med#{batch.medicine_id}",
                    "batch": batch.batch_number,
                    "qty": batch.quantity_available,
                    "threshold": batch.reorder_threshold,
                }
            )

    # Waiting tokens
    waiting_tokens = db.query(QueueToken).filter(QueueToken.status.in_(["WAITING", "CALLED"])).count()
    completed_consults = db.query(QueueToken).filter(QueueToken.status.in_(["CONSULTATION_COMPLETED", "COMPLETED"])).count()

    # Needs review registrations or exceptions
    failed_jobs = sum(1 for j in jobs if j.status == "FAILED")
    completed_jobs = sum(1 for j in jobs if j.status == "COMPLETED")
    review_regs = sum(1 for r in regs if r.status in ("PENDING_RPA", "FAILED"))

    return {
        "date": today.isoformat(),
        "total_camps": len(camps),
        "total_registrations": len(regs),
        "today_registrations": len(today_regs),
        "total_checked_in": len(checkins),
        "registrations_needing_review": review_regs,
        "waiting_queue_count": waiting_tokens,
        "completed_consultations": completed_consults,
        "rpa_total_jobs": len(jobs),
        "rpa_completed_jobs": completed_jobs,
        "rpa_failed_jobs": failed_jobs,
        "open_exceptions": len(open_excs),
        "top_camp_by_attendance": camp_attendance[0] if camp_attendance else None,
        "camp_breakdown": camp_attendance,
        "low_stock_medicines": low_stock,
    }


def answer_copilot_question(db: Session, question: str, language: str = "en") -> dict:
    snapshot = gather_readonly_operational_snapshot(db)
    q_raw = (question or "").strip()
    q = q_raw.lower()
    is_hi = language == "hi" or any("\u0900" <= ch <= "\u097f" for ch in q_raw)

    # Deterministic primary answers for exact reliability
    top_camp = snapshot["top_camp_by_attendance"]
    low_stock_str = (
        ", ".join(f"{m['medicine']} ({m['qty']} left)" for m in snapshot["low_stock_medicines"])
        or ("न्यूनतम सीमा से नीचे कोई दवा नहीं है" if is_hi else "None currently below reorder threshold")
    )

    if any(k in q for k in ["how many patients registered today", "today", "registrations today", "आज कितने"]):
        answer = (
            f"आज ({snapshot['date']}) कुल {snapshot['today_registrations']} नए पंजीकरण दर्ज हुए हैं (सभी शिविरों में कुल: {snapshot['total_registrations']})।"
            if is_hi
            else f"Today ({snapshot['date']}), there are {snapshot['today_registrations']} new registrations recorded (Total across all camps: {snapshot['total_registrations']})."
        )
    elif any(k in q for k in ["highest attendance", "top camp", "busiest camp", "सर्वाधिक उपस्थिति"]):
        if not top_camp:
            answer = "अभी तक कोई शिविर उपस्थिति डेटा दर्ज नहीं हुआ है।" if is_hi else "No camp attendance data recorded yet."
        elif is_hi:
            answer = f"सर्वाधिक चेक-इन उपस्थिति वाला शिविर '{top_camp['camp']}' है, जहाँ {top_camp['registrations']} पंजीकरणों में से {top_camp['checked_in']} चेक-इन हुए हैं।"
        else:
            answer = f"The camp with highest checked-in attendance is '{top_camp['camp']}' with {top_camp['checked_in']} check-ins out of {top_camp['registrations']} registrations."
    elif any(k in q for k in ["rpa", "job", "failed", "असफल"]):
        answer = (
            f"UiPath RPA कतार स्थिति: कुल {snapshot['rpa_total_jobs']} जॉब्स में से {snapshot['rpa_completed_jobs']} पूर्ण व {snapshot['rpa_failed_jobs']} असफल हैं। सक्रिय अपवाद: {snapshot['open_exceptions']}।"
            if is_hi
            else f"RPA Queue Status: {snapshot['rpa_completed_jobs']} completed, {snapshot['rpa_failed_jobs']} failed out of {snapshot['rpa_total_jobs']} total automation jobs. Open exceptions: {snapshot['open_exceptions']}."
        )
    elif any(k in q for k in ["low", "medicine", "stock", "pharmacy", "दवा"]):
        answer = f"कम स्टॉक वाली दवाइयाँ: {low_stock_str}." if is_hi else f"Low-stock pharmacy alerts: {low_stock_str}."
    elif any(k in q for k in ["review", "exception", "समीक्षा"]):
        answer = (
            f"{snapshot['registrations_needing_review']} पंजीकरण RPA पुष्टि/समीक्षा की प्रतीक्षा में हैं और {snapshot['open_exceptions']} खुले अपवाद हैं।"
            if is_hi
            else f"There are {snapshot['registrations_needing_review']} registration(s) pending RPA confirmation/review and {snapshot['open_exceptions']} open item(s) in the Exception Center."
        )
    elif any(k in q for k in ["waiting", "queue", "कतार", "प्रतीक्षा"]):
        answer = (
            f"वर्तमान में शिविर स्टेशनों पर {snapshot['waiting_queue_count']} रोगी कतार में प्रतीक्षारत हैं (~10 मिनट औसत परामर्श समय)।"
            if is_hi
            else f"Currently {snapshot['waiting_queue_count']} patient(s) are waiting/called across camp stations (~10 min average consult per station)."
        )
    else:
        # Full operational summary (optionally phrased smoothly by Groq without fabricating numbers)
        answer = (
            (
                f"शिविर संचालन सारांश ({snapshot['date']}): {snapshot['total_camps']} स्वास्थ्य शिविर, "
                f"{snapshot['total_registrations']} कुल पंजीकरण ({snapshot['today_registrations']} आज), "
                f"{snapshot['total_checked_in']} चेक-इन, {snapshot['waiting_queue_count']} वर्तमान में कतार में। "
                f"UiPath RPA में {snapshot['rpa_completed_jobs']} पूर्ण व {snapshot['rpa_failed_jobs']} असफल जॉब हैं।"
            )
            if is_hi
            else (
                f"Camp Operations Summary ({snapshot['date']}): "
                f"{snapshot['total_camps']} health camp(s), {snapshot['total_registrations']} total registrations "
                f"({snapshot['today_registrations']} today), {snapshot['total_checked_in']} check-ins, "
                f"{snapshot['waiting_queue_count']} currently in queue. "
                f"UiPath RPA has {snapshot['rpa_completed_jobs']} completed and {snapshot['rpa_failed_jobs']} failed jobs; "
                f"{snapshot['open_exceptions']} open exception(s). Low stock: {low_stock_str}."
            )
        )
        if GROQ_API_KEY and ("summarize" in q or "सारांश" in q):
            try:
                lang_instr = "Respond in natural, clear Hindi (Devanagari)." if is_hi else "Respond in clear English."
                res = chat_with_groq(
                    [
                        {
                            "role": "system",
                            "content": (
                                f"You are CampPulse AI Admin Copilot. {lang_instr} Summarize ONLY the provided verified JSON metrics in 2-3 clear executive sentences. "
                                "Never invent numbers or expose personal names. Respond strictly in JSON: {\"reply\": \"...\"}."
                            ),
                        },
                        {"role": "user", "content": f"Question: {question}\nVerified Aggregate Data: {snapshot}"},
                    ]
                )
                if res.get("reply"):
                    answer = res["reply"]
            except Exception:
                pass

    return {
        "answer": answer,
        "snapshot": snapshot,
        "grounding_mode": "WHITELISTED_READONLY_AGGREGATES",
    }


def _answer_patient_portal_assistant(db: Session, current_user: User, question: str, language: str) -> dict:
    q = (question or "").strip()
    q_low = q.lower()
    is_hi = language == "hi" or any("\u0900" <= ch <= "\u097f" for ch in q)

    profiles = (
        db.query(PatientProfile)
        .filter((PatientProfile.owner_user_id == current_user.id) | (PatientProfile.guardian_user_id == current_user.id))
        .all()
    )
    self_profile = next((p for p in profiles if p.relationship_to_owner == "SELF"), profiles[0] if profiles else None)
    profile_ids = [p.id for p in profiles]

    regs = (
        db.query(Registration)
        .filter(
            Registration.status != "CANCELLED",
            (Registration.user_id == current_user.id) | (Registration.patient_profile_id.in_(profile_ids or [-1])),
        )
        .order_by(Registration.created_at.desc())
        .all()
    )
    camps_map = {c.id: c for c in db.query(HealthCamp).all()}
    open_camps = [c for c in camps_map.values() if c.status in ("REGISTRATION_OPEN", "IN_PROGRESS")]

    today = date.today()
    today_camp_ids = [c.id for c in camps_map.values() if c.camp_date == today]
    reg_ids = [r.id for r in regs]
    my_tokens = (
        db.query(QueueToken)
        .filter(
            QueueToken.camp_id.in_(today_camp_ids or [-1]),
            QueueToken.status.in_(["REGISTERED", "CHECKED_IN", "WAITING", "CALLED", "IN_CONSULTATION"]),
            (QueueToken.patient_profile_id.in_(profile_ids or [-1])) | (QueueToken.registration_id.in_(reg_ids or [-1])),
        )
        .order_by(QueueToken.sequence_num.asc())
        .all()
    )

    followups = (
        db.query(FollowUpAppointment)
        .filter(
            FollowUpAppointment.patient_profile_id.in_(profile_ids or [-1]),
            FollowUpAppointment.status == "SCHEDULED",
        )
        .order_by(FollowUpAppointment.due_date.asc())
        .all()
    )

    rxs = (
        db.query(Prescription)
        .filter(Prescription.patient_profile_id.in_(profile_ids or [-1]))
        .all()
    )

    # 1. Queue position query
    if any(k in q_low for k in ["queue", "position", "token", "line", "कतार", "टोकन"]):
        if not my_tokens:
            ans = (
                "आज के सक्रिय शिविर में आपका कोई चालू कतार टोकन नहीं है। शिविर डेस्क पर अपने क्यूआर हेल्थ पास से चेक-इन करने पर टोकन जारी होगा।"
                if is_hi
                else "You do not have an active queue token for today's camp yet. Present your QR Health Pass at the check-in desk to enter the queue."
            )
        else:
            lines = []
            for tok in my_tokens:
                ahead = (
                    db.query(QueueToken)
                    .filter(
                        QueueToken.camp_id == tok.camp_id,
                        QueueToken.department_name == tok.department_name,
                        QueueToken.status.in_(["REGISTERED", "CHECKED_IN", "WAITING"]),
                        QueueToken.sequence_num < tok.sequence_num,
                    )
                    .count()
                )
                c_name = camps_map.get(tok.camp_id).name if tok.camp_id in camps_map else "Health Camp"
                st_label = str(tok.status or "").replace("_", " ").title()
                lines.append(
                    f"• **टोकन {tok.token_number}** ({c_name} — {tok.department_name}): स्थिति {st_label}, आपसे आगे {ahead} व्यक्ति"
                    if is_hi
                    else f"• **Token {tok.token_number}** ({c_name} — {tok.department_name}): {st_label}, {ahead} patient(s) ahead of you"
                )
            ans = "\n".join(lines)
        return {"answer": ans, "grounding_mode": "PATIENT_SCOPED_RECORDS", "safety_escalated": False}

    # 2. Camp registrations / passes query
    if any(k in q_low for k in ["camp", "registration", "pass", "open camp", "शिविर", "पंजीकरण", "पास"]):
        if not regs:
            ans = (
                f"आपने अभी तक किसी शिविर में पंजीकरण नहीं किया है। अभी {len(open_camps)} खुला शिविर उपलब्ध है — पंजीकरण के लिए 'पंजीकरण' टैब खोलें।"
                if is_hi
                else f"You have no active camp registrations yet. There are {len(open_camps)} open camp(s) available right now under Find Health Camps."
            )
        else:
            reg_lines = [
                f"• **{camps_map[r.camp_id].name if r.camp_id in camps_map else 'Camp'}** — {r.registration_code or r.request_id} ({r.health_service}, {str(r.status or '').replace('_', ' ').title()})"
                for r in regs[:5]
            ]
            header = f"**आपके सक्रिय शिविर पंजीकरण ({len(regs)}):**" if is_hi else f"**Your Camp Registrations ({len(regs)}):**"
            ans = "\n".join([header] + reg_lines)
        return {"answer": ans, "grounding_mode": "PATIENT_SCOPED_RECORDS", "safety_escalated": False}

    # 3. Follow-ups query
    if any(k in q_low for k in ["follow", "revisit", "appointment", "फॉलो", "मुलाकात"]):
        if not followups:
            ans = (
                "अभी कोई डॉक्टर फॉलो-अप निर्धारित नहीं है।"
                if is_hi
                else "You currently have no scheduled follow-up appointments."
            )
        else:
            fu_lines = [f"• **{f.due_date.isoformat()}** — {f.reason}" for f in followups[:4]]
            header = f"**आपके आगामी फॉलो-अप ({len(followups)}):**" if is_hi else f"**Your Scheduled Follow-Ups ({len(followups)}):**"
            ans = "\n".join([header] + fu_lines)
        return {"answer": ans, "grounding_mode": "PATIENT_SCOPED_RECORDS", "safety_escalated": False}

    # 4. Prescriptions / Vault summary
    if any(k in q_low for k in ["vault", "prescription", "doctor rx", "प्रिस्क्रिप्शन", "पर्चा"]):
        doc_count = sum(1 for r in rxs if r.source_type == "DOCTOR_DIGITAL")
        up_count = len(rxs) - doc_count
        ans = (
            f"आपके वॉल्ट में {len(rxs)} प्रिस्क्रिप्शन हैं ({doc_count} डॉक्टर द्वारा जारी, {up_count} स्वयं अपलोड किए गए)। आप प्रिस्क्रिप्शन वॉल्ट में जाकर दवाइयों की जानकारी और रिमाइंडर सेट कर सकते हैं।"
            if is_hi
            else f"You have {len(rxs)} prescription(s) in your vault ({doc_count} doctor-issued, {up_count} self-uploaded). Open Prescription Vault to inspect usage guides or activate dose reminders."
        )
        return {"answer": ans, "grounding_mode": "PATIENT_SCOPED_RECORDS", "safety_escalated": False}

    # 5. Delegate medicine / reminder / safety questions cleanly to grounded Medicine Assistant
    if self_profile:
        med_res = answer_medicine_assistant_question(
            db,
            patient_profile_id=self_profile.id,
            question=q,
            language="hi" if is_hi else "en",
        )
        if med_res.get("sources") != ["Verified Formulary Gate"]:
            return {
                "answer": med_res["answer"],
                "grounding_mode": "PATIENT_SCOPED_MEDICINE_ASSISTANT",
                "safety_escalated": bool(med_res.get("safety_escalated")),
            }

    # 6. Personalized Patient Portal overview fallback
    active_scheds = (
        db.query(MedicationSchedule)
        .filter(
            MedicationSchedule.patient_profile_id.in_(profile_ids or [-1]),
            MedicationSchedule.status == "ACTIVE",
        )
        .count()
    )
    ans = (
        f"नमस्ते {current_user.full_name}! आपके पास {len(regs)} शिविर पंजीकरण, वॉल्ट में {len(rxs)} प्रिस्क्रिप्शन, {active_scheds} सक्रिय दवा रिमाइंडर और {len(followups)} आगामी फॉलो-अप हैं। नीचे दिए गए त्वरित प्रश्नों में से कोई एक चुनें या अपनी दवाई/शिविर के बारे में पूछें।"
        if is_hi
        else f"Hi {current_user.full_name}! Here is your quick status: {len(regs)} camp registration(s), {len(rxs)} prescription(s) in your vault, {active_scheds} active medication schedule(s), and {len(followups)} scheduled follow-up(s). Ask about your queue token, passes, medicines, or reminders anytime."
    )
    return {"answer": ans, "grounding_mode": "PATIENT_SCOPED_RECORDS", "safety_escalated": False}


def _answer_doctor_portal_assistant(db: Session, current_user: User, question: str, language: str) -> dict:
    q = (question or "").strip()
    q_low = q.lower()
    is_hi = language == "hi" or any("\u0900" <= ch <= "\u097f" for ch in q)
    today = date.today()

    waiting_tokens = (
        db.query(QueueToken)
        .filter(QueueToken.status.in_(["WAITING", "CALLED", "CHECKED_IN", "IN_CONSULTATION"]))
        .order_by(QueueToken.sequence_num.asc())
        .all()
    )
    regs_map = {
        r.id: r
        for r in db.query(Registration).filter(Registration.id.in_([t.registration_id for t in waiting_tokens] or [-1])).all()
    }
    my_consults = db.query(Consultation).filter(Consultation.doctor_user_id == current_user.id).all()
    today_consults = [c for c in my_consults if c.created_at and c.created_at.date() == today]
    doctor_rxs = db.query(Prescription).filter(Prescription.source_type == "DOCTOR_DIGITAL").count()
    open_camps = db.query(HealthCamp).filter(HealthCamp.status.in_(["REGISTRATION_OPEN", "IN_PROGRESS"])).all()
    followups = (
        db.query(FollowUpAppointment)
        .filter(FollowUpAppointment.status == "SCHEDULED")
        .order_by(FollowUpAppointment.due_date.asc())
        .limit(6)
        .all()
    )

    if any(k in q_low for k in ["queue", "waiting", "next", "patient", "कतार", "मरीज"]):
        if not waiting_tokens:
            ans = (
                "अभी कतार में कोई प्रतीक्षारत रोगी नहीं है।"
                if is_hi
                else "There are currently no patients waiting in the active station queue."
            )
        else:
            items = []
            for t in waiting_tokens[:5]:
                reg = regs_map.get(t.registration_id)
                p_name = reg.full_name if reg else "Participant"
                sym = f" — {reg.symptoms}" if (reg and reg.symptoms) else ""
                st_label = str(t.status or "").replace("_", " ").title()
                items.append(f"• **{t.token_number}** ({t.department_name}): {p_name} [{st_label}]{sym}")
            header = f"**कतार में सक्रिय रोगी ({len(waiting_tokens)}):**" if is_hi else f"**Active Queue ({len(waiting_tokens)} patient(s)):**"
            ans = "\n".join([header] + items)
        return {"answer": ans, "grounding_mode": "DOCTOR_WORKSPACE_RECORDS", "safety_escalated": False}

    if any(k in q_low for k in ["consult", "prescription", "rx", "परामर्श", "प्रिस्क्रिप्शन"]):
        ans = (
            f"आपने आज {len(today_consults)} परामर्श पूरे किए हैं (कुल रिकॉर्ड: {len(my_consults)}) और सिस्टम में {doctor_rxs} डिजिटल प्रिस्क्रिप्शन जारी किए गए हैं।"
            if is_hi
            else f"You have completed {len(today_consults)} consultation(s) today ({len(my_consults)} total recorded), with {doctor_rxs} digital clinician prescription(s) issued."
        )
        return {"answer": ans, "grounding_mode": "DOCTOR_WORKSPACE_RECORDS", "safety_escalated": False}

    if any(k in q_low for k in ["camp", "open", "शिविर"]):
        if not open_camps:
            ans = "अभी कोई सक्रिय स्वास्थ्य शिविर खुला नहीं है।" if is_hi else "No open/in-progress camps are scheduled right now."
        else:
            c_lines = [f"• **{c.name}** ({c.camp_date}, {str(c.status or '').replace('_', ' ').title()})" for c in open_camps]
            header = "**सक्रिय स्वास्थ्य शिविर:**" if is_hi else f"**Active / Open Camps ({len(open_camps)}):**"
            ans = "\n".join([header] + c_lines)
        return {"answer": ans, "grounding_mode": "DOCTOR_WORKSPACE_RECORDS", "safety_escalated": False}

    if any(k in q_low for k in ["follow", "revisit", "फॉलो"]):
        if not followups:
            ans = "कोई आगामी फॉलो-अप निर्धारित नहीं है।" if is_hi else "No upcoming scheduled follow-ups found."
        else:
            f_lines = [f"• **{f.due_date.isoformat()}** — {f.reason}" for f in followups[:4]]
            header = f"**आगामी फॉलो-अप ({len(followups)}):**" if is_hi else f"**Upcoming Follow-Ups ({len(followups)}):**"
            ans = "\n".join([header] + f_lines)
        return {"answer": ans, "grounding_mode": "DOCTOR_WORKSPACE_RECORDS", "safety_escalated": False}

    ans = (
        f"{current_user.full_name} का सारांश: कतार में {len(waiting_tokens)} रोगी, आज के {len(today_consults)} परामर्श (कुल {len(my_consults)}), और {len(open_camps)} सक्रिय स्वास्थ्य शिविर।"
        if is_hi
        else f"Doctor Workspace Summary for {current_user.full_name}: {len(waiting_tokens)} patient(s) in queue, {len(today_consults)} consultation(s) today ({len(my_consults)} total), and {len(open_camps)} active camp(s)."
    )
    return {"answer": ans, "grounding_mode": "DOCTOR_WORKSPACE_RECORDS", "safety_escalated": False}


def answer_portal_assistant_question(
    db: Session,
    current_user: User,
    question: str,
    language: str = "en",
) -> dict:
    """
    Role-aware portal assistant strictly scoped to the authenticated user's permissions:
    - PATIENT: own registrations, passes, camp-day queue position, vault & medicines, follow-ups.
    - DOCTOR: waiting clinical queue, own consultations, open camps & follow-ups.
    - ADMIN: aggregate camp operations, attendance, live queue & UiPath RPA status.
    """
    role = (current_user.role_name or "PATIENT").upper()
    if role == "ADMIN":
        res = answer_copilot_question(db, question=question, language=language)
        return {
            "role": "ADMIN",
            "answer": res["answer"],
            "grounding_mode": res["grounding_mode"],
            "safety_escalated": False,
        }
    if role == "DOCTOR":
        res = _answer_doctor_portal_assistant(db, current_user, question, language)
        res["role"] = "DOCTOR"
        return res
    res = _answer_patient_portal_assistant(db, current_user, question, language)
    res["role"] = "PATIENT"
    return res
