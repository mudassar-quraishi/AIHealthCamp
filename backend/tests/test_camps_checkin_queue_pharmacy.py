"""
Tests for Multi-Camp Management, Conversational Validation, Manual Registration Duplicate Guard,
Signed QR Health Passes, Check-In Queue, Doctor Consultation & Transactional Pharmacy Dispensing.
"""

from datetime import date, timedelta
from unittest.mock import patch

from conftest import auth_headers, login_token
from db_models import InventoryBatch, MedicineCatalog, PatientProfile, Prescription, PrescriptionMedicine, QueueToken, Registration, User
from security import generate_signed_qr_token, verify_signed_qr_token


def test_camp_lifecycle_search_filter(client):
    admin_tok = login_token(client, "admin@camppulse.demo")
    res = client.post(
        "/api/v1/camps",
        headers=auth_headers(admin_tok),
        json={
            "name": "Gomti Nagar Eye Screening Camp",
            "description": "Free vision and BP check camp",
            "location": "Gomti Nagar Community Kendra, Lucknow",
            "city": "Lucknow",
            "camp_date": (date.today() + timedelta(days=3)).isoformat(),
            "start_time": "09:00",
            "end_time": "16:00",
            "capacity": 120,
            "services_offered": ["Eye Checkup", "Blood Pressure Check"],
            "status": "REGISTRATION_OPEN",
        },
    )
    assert res.status_code == 200, res.text
    camp_id = res.json()["id"]

    # Search filter verification
    search_res = client.get("/api/v1/camps?search=Gomti&status=REGISTRATION_OPEN")
    assert search_res.status_code == 200
    assert any(c["id"] == camp_id for c in search_res.json()["items"])

    # Close registration status transition
    upd = client.patch(f"/api/v1/camps/{camp_id}", headers=auth_headers(admin_tok), json={"status": "IN_PROGRESS"})
    assert upd.status_code == 200 and upd.json()["status"] == "IN_PROGRESS"

    # Past camp automatically becomes COMPLETED by date/time sync
    past_res = client.post(
        "/api/v1/camps",
        headers=auth_headers(admin_tok),
        json={
            "name": "Yesterday Completed Eye Camp",
            "location": "Lucknow Old Hall",
            "camp_date": (date.today() - timedelta(days=1)).isoformat(),
            "start_time": "09:00",
            "end_time": "17:00",
            "capacity": 80,
            "status": "REGISTRATION_OPEN",
        },
    )
    assert past_res.status_code == 200 and past_res.json()["status"] == "COMPLETED"


def test_conversational_invalid_phone_rejection_and_manual_duplicate_prevention(client):
    # Conversational chat deterministically rejects invalid Indian mobile number 12345
    chat_bad = client.post(
        "/api/chat",
        json={
            "message": "My phone number is 12345",
            "registration_data": {"full_name": "Rohan Kumar", "age": 29, "gender": "Male"},
            "conversation_history": [],
        },
    )
    assert chat_bad.status_code == 200
    body_bad = chat_bad.json()
    assert not body_bad["registration_data"].get("mobile_number")
    assert body_bad["registration_data"]["full_name"] == "Rohan Kumar"

    # Valid mobile accepted deterministically, then collects operational symptoms & additional details
    chat_ok = client.post(
        "/api/chat",
        json={
            "message": "My mobile number is 9876543219",
            "registration_data": body_bad["registration_data"],
            "conversation_history": [],
        },
    )
    assert chat_ok.status_code == 200
    assert chat_ok.json()["registration_data"]["mobile_number"] == "9876543219"

    chat_sym = client.post(
        "/api/chat",
        json={
            "message": "Mild fever and headache since 2 days",
            "registration_data": {
                **chat_ok.json()["registration_data"],
                "address": "Gomti Nagar",
                "health_service": "General Checkup",
            },
            "conversation_history": [],
        },
    )
    assert chat_sym.status_code == 200
    assert "fever" in (chat_sym.json()["registration_data"].get("symptoms") or "").lower()
    assert "additional_details" in chat_sym.json()["missing_fields"]

    chat_notes = client.post(
        "/api/chat",
        json={
            "message": "No known allergies, taking Paracetamol",
            "registration_data": chat_sym.json()["registration_data"],
            "conversation_history": [],
        },
    )
    assert chat_notes.status_code == 200
    assert chat_notes.json()["all_fields_collected"] is True
    assert "paracetamol" in (chat_notes.json()["registration_data"].get("additional_details") or "").lower()

    # Patient auth profile automatically exposes demographic/address defaults for chatbot prefill
    p1_tok = login_token(client, "patient@camppulse.demo")
    me_res = client.get("/api/v1/auth/me", headers=auth_headers(p1_tok))
    assert me_res.status_code == 200
    assert me_res.json()["patient_profiles"][0]["address"]

    # Register a fresh patient account to verify 1-per-camp limit, multi-camp support, and deletion
    reg_acct = client.post(
        "/api/v1/auth/register",
        json={"email": "meenakshi@camppulse.demo", "full_name": "Meenakshi Devi", "phone": "9812345670", "password": "PatientUser@2026"},
    )
    assert reg_acct.status_code == 200
    m_tok = reg_acct.json()["access_token"]

    with patch("uipath_service.start_uipath") as mock_uipath:
        mock_uipath.return_value = None
        reg_res = client.post(
            "/api/v1/registrations",
            headers=auth_headers(m_tok),
            json={
                "camp_id": 1,
                "full_name": "Meenakshi Devi",
                "age": 41,
                "gender": "Female",
                "mobile_number": "9812345670",
                "address": "Aliganj Sector C",
                "health_service": "General Checkup",
                "symptoms": "Routine health screening",
                "additional_details": "None reported",
                "consent_accepted": True,
            },
        )
        assert reg_res.status_code == 200, reg_res.text
        assert reg_res.json()["rpa_verified"] is False
        created_req_id = reg_res.json()["request_id"]

        # Multiple entries in SAME camp (even with different mobile!) MUST be blocked with 409
        dup_same_user = client.post(
            "/api/v1/registrations",
            headers=auth_headers(m_tok),
            json={
                "camp_id": 1,
                "full_name": "Meenakshi Devi",
                "age": 41,
                "gender": "Female",
                "mobile_number": "9899998888",
                "address": "Aliganj Sector C",
                "health_service": "Eye Checkup",
                "consent_accepted": True,
            },
        )
        assert dup_same_user.status_code == 409

        # Same patient CAN register across MULTIPLE DIFFERENT camps (camp_id=2 is REGISTRATION_OPEN)
        other_camp_res = client.post(
            "/api/v1/registrations",
            headers=auth_headers(m_tok),
            json={
                "camp_id": 2,
                "full_name": "Meenakshi Devi",
                "age": 41,
                "gender": "Female",
                "mobile_number": "9812345670",
                "address": "Aliganj Sector C",
                "health_service": "Eye Checkup",
                "symptoms": "Routine eye check",
                "consent_accepted": True,
            },
        )
        assert other_camp_res.status_code == 200, other_camp_res.text

        # Another patient MUST NOT delete Meenakshi's registration (403 Forbidden)
        assert client.delete(f"/api/v1/registrations/{created_req_id}", headers=auth_headers(p1_tok)).status_code == 403

        # Owning patient CAN delete their registration from Camp 1, freeing re-registration
        del_res = client.delete(f"/api/v1/registrations/{created_req_id}", headers=auth_headers(m_tok))
        assert del_res.status_code == 200, del_res.text
        assert del_res.json()["deleted"] is True

        # Re-registering in Camp 1 succeeds cleanly after deletion
        rereg_res = client.post(
            "/api/v1/registrations",
            headers=auth_headers(m_tok),
            json={
                "camp_id": 1,
                "full_name": "Meenakshi Devi",
                "age": 41,
                "gender": "Female",
                "mobile_number": "9812345670",
                "address": "Aliganj Sector C",
                "health_service": "Dental Checkup",
                "consent_accepted": True,
            },
        )
        assert rereg_res.status_code == 200, rereg_res.text

        # Registering against an UPCOMING camp MUST be blocked with 400
        upcoming_res = client.post(
            "/api/v1/registrations",
            headers=auth_headers(m_tok),
            json={
                "camp_id": 3,
                "full_name": "Meenakshi Devi",
                "age": 41,
                "gender": "Female",
                "mobile_number": "9812345671",
                "address": "Gomti Nagar",
                "health_service": "Eye Checkup",
                "consent_accepted": True,
            },
        )
        assert upcoming_res.status_code == 400


def test_signed_qr_pass_duplicate_checkin_block_and_public_queue_privacy(client, db_session):
    admin_tok = login_token(client, "admin@camppulse.demo")
    p1_tok = login_token(client, "patient@camppulse.demo")

    pat_user = db_session.query(User).filter(User.email == "patient@camppulse.demo").first()

    # Create verified registration row directly to test QR generation + PDF + check-in
    reg = Registration(
        request_id="req_qrunittest",
        camp_id=1,
        patient_profile_id=1,
        user_id=pat_user.id,
        registration_code="HC2026QRT01",
        full_name="Ananya Sharma",
        age=34,
        gender="Female",
        mobile_number="9800000010",
        address="Lucknow",
        health_service="General Checkup",
        consent_accepted=True,
        status="REGISTERED",
        rpa_verified=True,
        qr_token=generate_signed_qr_token("HC2026QRT01", 1),
    )
    db_session.add(reg)
    db_session.commit()

    # Opaque QR verification does not expose diagnosis/sensitive PHI in token string
    assert "diabetes" not in reg.qr_token.lower()
    assert verify_signed_qr_token(reg.qr_token)["r"] == "HC2026QRT01"
    assert verify_signed_qr_token(reg.qr_token + "tamper") is None

    pass_json = client.get("/api/v1/registrations/req_qrunittest/pass", headers=auth_headers(p1_tok))
    assert pass_json.status_code == 200
    assert pass_json.json()["qr_image_data_url"].startswith("data:image/png;base64,")

    pass_pdf = client.get("/api/v1/registrations/req_qrunittest/pass.pdf")
    assert pass_pdf.status_code == 200
    assert pass_pdf.content.startswith(b"%PDF-")

    # Admin scans QR -> issues token
    scan1 = client.post(
        "/api/v1/check-ins/scan",
        headers=auth_headers(admin_tok),
        json={"qr_token": reg.qr_token, "camp_id": 1},
    )
    assert scan1.status_code == 200, scan1.text
    token_num = scan1.json()["token_number"]

    # Duplicate check-in MUST be rejected with 409
    scan_dup = client.post(
        "/api/v1/check-ins/scan",
        headers=auth_headers(admin_tok),
        json={"qr_token": reg.qr_token, "camp_id": 1},
    )
    assert scan_dup.status_code == 409

    # Create second verified pass and test Health Pass PDF upload QR decoding
    reg2 = Registration(
        request_id="req_qrpdf02",
        camp_id=1,
        patient_profile_id=1,
        user_id=pat_user.id,
        registration_code="HC2026QRT02",
        full_name="Ananya Sharma",
        age=34,
        gender="Female",
        mobile_number="9800000010",
        address="Lucknow",
        health_service="General Checkup",
        consent_accepted=True,
        status="REGISTERED",
        rpa_verified=True,
        qr_token=generate_signed_qr_token("HC2026QRT02", 1),
    )
    db_session.add(reg2)
    db_session.commit()

    pdf2 = client.get("/api/v1/registrations/req_qrpdf02/pass.pdf")
    assert pdf2.status_code == 200
    up_res = client.post(
        "/api/v1/check-ins/scan-upload",
        headers=auth_headers(admin_tok),
        files={"file": ("HealthPass_HC2026QRT02.pdf", pdf2.content, "application/pdf")},
    )
    assert up_res.status_code == 200, up_res.text
    assert up_res.json()["registration_code"] == "HC2026QRT02"
    assert up_res.json()["decoded_value"].startswith("CP2.")

    # Public Waiting Room Board removed completely; patient sees only their own camp-day position
    assert client.get("/api/v1/queue/public/1").status_code == 404

    my_pos = client.get("/api/v1/queue/my-position", headers=auth_headers(p1_tok))
    assert my_pos.status_code == 200, my_pos.text
    rows = my_pos.json()
    assert len(rows) >= 1
    mine = next(r for r in rows if r["token_number"] == token_num)
    assert mine["queue_position"] == 1
    assert mine["patients_ahead"] == 0

    # Another patient must never see Ananya's queue position token
    p2_reg = client.post(
        "/api/v1/auth/register",
        json={"email": "otherq@camppulse.demo", "full_name": "Other Patient", "phone": "9811112222", "password": "OtherUser@2026"},
    )
    assert p2_reg.status_code == 200
    other_tok = p2_reg.json()["access_token"]
    other_pos = client.get("/api/v1/queue/my-position", headers=auth_headers(other_tok))
    assert other_pos.status_code == 200 and other_pos.json() == []

    # Staff/Doctor calls checked-in patient -> sends immediate QUEUE_CALL notification to patient inbox
    qt = db_session.query(QueueToken).filter(QueueToken.token_number == token_num).first()
    assert qt is not None
    call_res = client.patch(
        f"/api/v1/queue/{qt.id}",
        headers=auth_headers(admin_tok),
        json={"status": "CALLED"},
    )
    assert call_res.status_code == 200, call_res.text
    assert call_res.json()["status"] == "CALLED"
    assert call_res.json()["notification_sent"] is True
    assert call_res.json()["notifications_created"] >= 1

    # Patient sees the QUEUE_CALL notification; other patient does not
    p1_notifs = client.get("/api/v1/notifications", headers=auth_headers(p1_tok)).json()
    call_notif = next((n for n in p1_notifs if n["category"] == "QUEUE_CALL" and token_num in n["title"]), None)
    assert call_notif is not None
    assert call_notif["status"] == "SENT" and call_notif["delivered_confirmed"] is True

    other_notifs = client.get("/api/v1/notifications", headers=auth_headers(other_tok)).json()
    assert not any(n["category"] == "QUEUE_CALL" and token_num in n["title"] for n in other_notifs)


def test_consultation_rx_pdf_and_pharmacy_safety(client, db_session):
    doc_tok = login_token(client, "doctor@camppulse.demo")
    pharm_tok = doc_tok

    med = db_session.query(MedicineCatalog).first()
    cons_res = client.post(
        "/api/v1/consultations",
        headers=auth_headers(doc_tok),
        json={
            "camp_id": 1,
            "patient_profile_id": 1,
            "chief_complaint": "Mild gastritis",
            "observations": "BP 118/76",
            "diagnosis": "Acid reflux (Non-urgent)",
            "medicines": [
                {
                    "catalog_medicine_id": med.id,
                    "medicine_name": med.brand_name,
                    "generic_name": med.generic_name,
                    "strength": med.strength,
                    "dosage": "1 Tablet",
                    "frequency": "Once daily",
                    "frequency_abbreviation": "OD",
                    "duration_days": 5,
                    "meal_instruction": "BEFORE_MEAL",
                }
            ],
        },
    )
    assert cons_res.status_code == 200, cons_res.text
    rx_id = cons_res.json()["prescription_id"]

    # Rx PDF download works cleanly
    pdf_res = client.get(f"/api/v1/prescriptions/{rx_id}/pdf", headers=auth_headers(doc_tok))
    assert pdf_res.status_code == 200 and pdf_res.content.startswith(b"%PDF-")

    rx_med = db_session.query(PrescriptionMedicine).filter(PrescriptionMedicine.prescription_id == rx_id).first()

    # Add an EXPIRED batch and an active batch for same medicine
    expired_batch = InventoryBatch(
        medicine_id=med.id,
        camp_id=1,
        batch_number="EXP-001",
        quantity_available=50,
        reorder_threshold=10,
        expiry_date=date.today() - timedelta(days=2),
    )
    valid_batch = InventoryBatch(
        medicine_id=med.id,
        camp_id=1,
        batch_number="VAL-002",
        quantity_available=5,
        reorder_threshold=2,
        expiry_date=date.today() + timedelta(days=120),
    )
    db_session.add_all([expired_batch, valid_batch])
    db_session.commit()

    # Dispensing expired batch must be blocked
    exp_disp = client.post(
        "/api/v1/pharmacy/dispense",
        headers=auth_headers(pharm_tok),
        json={
            "prescription_id": rx_id,
            "prescription_medicine_id": rx_med.id,
            "batch_id": expired_batch.id,
            "quantity_dispensed": 2,
        },
    )
    assert exp_disp.status_code == 400

    # Dispensing more than available (prevent negative stock) must be blocked
    over_disp = client.post(
        "/api/v1/pharmacy/dispense",
        headers=auth_headers(pharm_tok),
        json={
            "prescription_id": rx_id,
            "prescription_medicine_id": rx_med.id,
            "batch_id": valid_batch.id,
            "quantity_dispensed": 10,
        },
    )
    assert over_disp.status_code == 409

    # Valid dispense decrements atomically (5 -> 3)
    ok_disp = client.post(
        "/api/v1/pharmacy/dispense",
        headers=auth_headers(pharm_tok),
        json={
            "prescription_id": rx_id,
            "prescription_medicine_id": rx_med.id,
            "batch_id": valid_batch.id,
            "quantity_dispensed": 2,
        },
    )
    assert ok_disp.status_code == 200 and ok_disp.json()["remaining_stock"] == 3


def test_distinct_participant_registration_creates_separate_profile_for_queue_and_doctor_rx(client, db_session):
    """
    When an authenticated user registers a participant whose name differs from an
    existing SELF profile (e.g. Nikhil while PAT-DEMO-001 is Ananya Sharma), a
    dedicated PatientProfile must be linked so Queue, Doctor /patients, and Digital Rx
    show Nikhil instead of overwriting or showing Ananya Sharma.
    """
    admin_tok = login_token(client, "admin@camppulse.demo")
    doc_tok = login_token(client, "doctor@camppulse.demo")

    # Fresh user with an existing SELF profile ("Meera Seed") registering another participant ("Nikhil")
    acct = client.post(
        "/api/v1/auth/register",
        json={"email": "household@camppulse.demo", "full_name": "Meera Seed", "phone": "9811112222", "password": "PatientUser@2026"},
    )
    assert acct.status_code == 200
    h_tok = acct.json()["access_token"]
    self_profile_id = acct.json()["user"]["patient_profiles"][0]["id"]

    with patch("uipath_service.start_uipath") as mock_uipath:
        mock_uipath.return_value = None
        reg_res = client.post(
            "/api/v1/registrations",
            headers=auth_headers(h_tok),
            json={
                "camp_id": 1,
                "full_name": "Nikhil",
                "age": 27,
                "gender": "Male",
                "mobile_number": "9811112299",
                "address": "Gomti Nagar",
                "health_service": "General Checkup",
                "symptoms": "Mild fever",
                "consent_accepted": True,
            },
        )
        assert reg_res.status_code == 200, reg_res.text

        # Second participant via /api/registration/submit using another patient account
        acct2 = client.post(
            "/api/v1/auth/register",
            json={"email": "household2@camppulse.demo", "full_name": "Karan Seed", "phone": "9811112233", "password": "PatientUser@2026"},
        )
        assert acct2.status_code == 200
        h2_tok = acct2.json()["access_token"]
        h2_self_id = acct2.json()["user"]["patient_profiles"][0]["id"]

        submit_res = client.post(
            "/api/registration/submit",
            headers=auth_headers(h2_tok),
            json={
                "registration_data": {
                    "full_name": "Riya Verma",
                    "age": 24,
                    "gender": "Female",
                    "mobile_number": "9811112288",
                    "address": "Aliganj",
                    "health_service": "Eye Checkup",
                    "symptoms": "Blurred vision",
                },
            },
        )
        assert submit_res.status_code == 200, submit_res.text
        riya_reg = db_session.query(Registration).filter(Registration.request_id == submit_res.json()["request_id"]).first()
        assert riya_reg is not None
        assert riya_reg.patient_profile_id != h2_self_id
        riya_profile = db_session.query(PatientProfile).filter(PatientProfile.id == riya_reg.patient_profile_id).first()
        assert riya_profile is not None and riya_profile.full_name == "Riya Verma"

    self_profile = db_session.query(PatientProfile).filter(PatientProfile.id == self_profile_id).first()
    nikhil_reg = db_session.query(Registration).filter(Registration.request_id == reg_res.json()["request_id"]).first()
    assert self_profile.full_name == "Meera Seed"
    assert nikhil_reg is not None
    assert nikhil_reg.patient_profile_id != self_profile_id

    nikhil_profile = db_session.query(PatientProfile).filter(PatientProfile.id == nikhil_reg.patient_profile_id).first()
    assert nikhil_profile is not None and nikhil_profile.full_name == "Nikhil"

    # Simulate UiPath confirmation so QR / check-in code is active, then check Nikhil in
    nikhil_reg.registration_code = "HC2026NIK01"
    nikhil_reg.rpa_verified = True
    nikhil_reg.status = "REGISTERED"
    nikhil_reg.qr_token = generate_signed_qr_token("HC2026NIK01", 1)
    db_session.commit()

    checkin_res = client.post(
        "/api/v1/check-ins/scan",
        headers=auth_headers(admin_tok),
        json={"registration_code": "HC2026NIK01", "camp_id": 1},
    )
    assert checkin_res.status_code == 200, checkin_res.text

    # Doctor sees Nikhil in both /patients and /queue
    doc_patients = client.get("/api/v1/patients", headers=auth_headers(doc_tok)).json()
    assert any(p["id"] == nikhil_profile.id and p["full_name"] == "Nikhil" for p in doc_patients)

    doc_queue = client.get("/api/v1/queue", headers=auth_headers(doc_tok)).json()
    nikhil_qt = next(q for q in doc_queue if q["registration_id"] == nikhil_reg.id)
    assert nikhil_qt["patient_name"] == "Nikhil"
    assert nikhil_qt["patient_profile_id"] == nikhil_profile.id

    # Doctor saves digital Rx -> attributed to Nikhil and visible in patient portal
    rx_res = client.post(
        "/api/v1/consultations",
        headers=auth_headers(doc_tok),
        json={
            "camp_id": 1,
            "registration_id": nikhil_reg.id,
            "queue_token_id": nikhil_qt["id"],
            "patient_profile_id": nikhil_qt["patient_profile_id"],
            "chief_complaint": "Mild fever",
            "diagnosis": "Viral Pyrexia",
            "medicines": [
                {
                    "medicine_name": "Dolo-650",
                    "strength": "650 mg",
                    "dosage": "1 Tablet",
                    "frequency": "BD",
                    "frequency_abbreviation": "BD",
                    "duration_days": 3,
                    "meal_instruction": "AFTER_MEAL",
                }
            ],
        },
    )
    assert rx_res.status_code == 200, rx_res.text
    assert rx_res.json()["patient_name"] == "Nikhil"
    assert rx_res.json()["queue_status"] == "COMPLETED"

    post_queue = client.get("/api/v1/queue", headers=auth_headers(doc_tok)).json()
    nikhil_after = next(q for q in post_queue if q["id"] == nikhil_qt["id"])
    assert nikhil_after["status"] == "COMPLETED"
    db_session.expire_all()
    assert db_session.query(Registration).filter(Registration.id == nikhil_reg.id).first().status == "COMPLETED"

    pat_rxs = client.get("/api/v1/prescriptions", headers=auth_headers(h_tok)).json()
    assert any(r["prescription_uid"] == rx_res.json()["prescription_uid"] for r in pat_rxs)


def test_queue_wait_estimation_tracks_active_consult_and_priority(client, db_session):
    """
    Verify /api/v1/queue and /api/v1/queue/my-position compute wait times from
    CampDepartment avg_consult_minutes, active IN_CONSULTATION slots, and manual priority.
    """
    admin_tok = login_token(client, "admin@camppulse.demo")
    doc_tok = login_token(client, "doctor@camppulse.demo")

    wait_profile = PatientProfile(
        patient_uid="PAT-WAIT-TST",
        full_name="Wait Test Patient",
        age=31,
        gender="Male",
        mobile_number="9870001100",
        is_demo_seed=False,
    )
    db_session.add(wait_profile)
    db_session.flush()

    created_tokens = []
    for idx in range(3):
        reg = Registration(
            request_id=f"req_wait_{idx}",
            camp_id=1,
            patient_profile_id=wait_profile.id,
            registration_code=f"HC2026W{idx:02d}",
            full_name=f"Wait Patient {idx}",
            age=30 + idx,
            gender="Male",
            mobile_number=f"987000110{idx}",
            address="Lucknow",
            health_service="General Checkup",
            consent_accepted=True,
            status="REGISTERED",
            rpa_verified=True,
            qr_token=generate_signed_qr_token(f"HC2026W{idx:02d}", 1),
        )
        db_session.add(reg)
        db_session.commit()
        chk = client.post(
            "/api/v1/check-ins/scan",
            headers=auth_headers(admin_tok),
            json={"registration_code": reg.registration_code, "camp_id": 1},
        )
        assert chk.status_code == 200
        created_tokens.append(chk.json()["token_number"])

    q1 = client.get("/api/v1/queue", headers=auth_headers(doc_tok)).json()
    by_num = {q["token_number"]: q for q in q1}
    w0, w1, w2 = by_num[created_tokens[0]], by_num[created_tokens[1]], by_num[created_tokens[2]]
    assert w1["estimated_wait_minutes"] > w0["estimated_wait_minutes"]
    assert w2["estimated_wait_minutes"] > w1["estimated_wait_minutes"]

    # Starting consult on w0 keeps w1 waiting for the active consultation (>0 min)
    client.patch(f"/api/v1/queue/{w0['id']}", headers=auth_headers(doc_tok), json={"status": "IN_CONSULTATION"})
    # Elevating w2 to URGENT_MANUAL moves w2 ahead of w1
    client.patch(f"/api/v1/queue/{w2['id']}", headers=auth_headers(doc_tok), json={"priority_level": "URGENT_MANUAL"})

    q2 = {q["token_number"]: q for q in client.get("/api/v1/queue", headers=auth_headers(doc_tok)).json()}
    assert q2[created_tokens[0]]["estimated_wait_minutes"] == 0
    assert q2[created_tokens[2]]["estimated_wait_minutes"] > 0
    assert q2[created_tokens[1]]["estimated_wait_minutes"] > q2[created_tokens[2]]["estimated_wait_minutes"]


def test_admin_specialist_doctors_and_illness_based_checkin_routing(client, db_session):
    """
    Verify Admin can create Doctor accounts with specialties, see complete camp patient rosters
    with recommended specialists matched by illness/service, check in patients directly to matching
    or chosen specialists, reassign queue specialists, and filter queue by assigned doctor.
    """
    admin_tok = login_token(client, "admin@camppulse.demo")

    # 1. Create specialist doctors via Admin API
    eye_doc_res = client.post(
        "/api/v1/users/doctors",
        headers=auth_headers(admin_tok),
        json={
            "full_name": "Dr. Priya Eye",
            "email": "priya.eye@camppulse.demo",
            "phone": "9811001122",
            "password": "DoctorPassword123!",
            "specialty": "Ophthalmology / Eye Care",
            "camp_id": 1,
        },
    )
    assert eye_doc_res.status_code == 200, eye_doc_res.text
    eye_doc = eye_doc_res.json()
    assert eye_doc["role"] == "DOCTOR"
    assert eye_doc["specialty"] == "Ophthalmology / Eye Care"

    bp_doc_res = client.post(
        "/api/v1/users/doctors",
        headers=auth_headers(admin_tok),
        json={
            "full_name": "Dr. Arjun Heart",
            "email": "arjun.bp@camppulse.demo",
            "phone": "9811002233",
            "password": "DoctorPassword123!",
            "specialty": "Cardiology / Blood Pressure",
            "camp_id": 1,
        },
    )
    assert bp_doc_res.status_code == 200, bp_doc_res.text
    bp_doc = bp_doc_res.json()

    # Admin can update specialty cleanly
    patch_spec = client.patch(
        f"/api/v1/users/{bp_doc['id']}/specialty",
        headers=auth_headers(admin_tok),
        json={"specialty": "Cardiology & Hypertension"},
    )
    assert patch_spec.status_code == 200
    assert patch_spec.json()["specialty"] == "Cardiology & Hypertension"

    docs_list = client.get("/api/v1/doctors", headers=auth_headers(admin_tok))
    assert docs_list.status_code == 200
    assert any(d["id"] == eye_doc["id"] and d["specialty"] == "Ophthalmology / Eye Care" for d in docs_list.json())

    # 2. Register patients with Eye vs Blood Pressure illnesses in Camp 1
    eye_reg = Registration(
        request_id="req_spec_eye",
        camp_id=1,
        registration_code="HC2026EYE1",
        full_name="Suresh Eye Patient",
        age=54,
        gender="Male",
        mobile_number="9899110001",
        address="Lucknow",
        health_service="Eye Checkup",
        symptoms="Blurred vision in left eye",
        consent_accepted=True,
        status="REGISTERED",
        rpa_verified=True,
        qr_token=generate_signed_qr_token("HC2026EYE1", 1),
    )
    bp_reg = Registration(
        request_id="req_spec_bp",
        camp_id=1,
        registration_code="HC2026BP01",
        full_name="Kamla BP Patient",
        age=60,
        gender="Female",
        mobile_number="9899110002",
        address="Lucknow",
        health_service="Blood Pressure Check",
        symptoms="High blood pressure and headache",
        consent_accepted=True,
        status="REGISTERED",
        rpa_verified=True,
        qr_token=generate_signed_qr_token("HC2026BP01", 1),
    )
    db_session.add_all([eye_reg, bp_reg])
    db_session.commit()

    # 3. Registration roster recommends matching specialists automatically
    roster = client.get("/api/v1/registrations?camp_id=1", headers=auth_headers(admin_tok)).json()
    eye_row = next(r for r in roster if r["registration_code"] == "HC2026EYE1")
    bp_row = next(r for r in roster if r["registration_code"] == "HC2026BP01")
    assert eye_row["recommended_doctor"]["id"] == eye_doc["id"]
    assert bp_row["recommended_doctor"]["id"] == bp_doc["id"]

    # 4. Auto check-in routes Eye patient directly to Eye specialist; explicit override assigns chosen doctor
    chk_eye = client.post(
        "/api/v1/check-ins/scan",
        headers=auth_headers(admin_tok),
        json={"registration_code": "HC2026EYE1", "camp_id": 1},
    )
    assert chk_eye.status_code == 200, chk_eye.text
    assert chk_eye.json()["assigned_doctor_id"] == eye_doc["id"]
    assert chk_eye.json()["assigned_doctor_name"] == "Dr. Priya Eye"

    chk_bp = client.post(
        "/api/v1/check-ins/scan",
        headers=auth_headers(admin_tok),
        json={"registration_code": "HC2026BP01", "camp_id": 1, "doctor_id": bp_doc["id"]},
    )
    assert chk_bp.status_code == 200, chk_bp.text
    assert chk_bp.json()["assigned_doctor_id"] == bp_doc["id"]

    # 5. Doctor login with doctor_only_mine=true sees strictly patients routed to that specialist
    eye_doc_tok = login_token(client, "priya.eye@camppulse.demo", "DoctorPassword123!")
    eye_only_q = client.get("/api/v1/queue?doctor_only_mine=true", headers=auth_headers(eye_doc_tok)).json()
    assert [q["patient_name"] for q in eye_only_q] == ["Suresh Eye Patient"]

    bp_doc_tok = login_token(client, "arjun.bp@camppulse.demo", "DoctorPassword123!")
    bp_only_q = client.get("/api/v1/queue?doctor_only_mine=true", headers=auth_headers(bp_doc_tok)).json()
    assert [q["patient_name"] for q in bp_only_q] == ["Kamla BP Patient"]

    # 6. Admin can reassign queue doctor via PATCH /api/v1/queue/{id}
    bp_tok_id = bp_only_q[0]["id"]
    reassign = client.patch(
        f"/api/v1/queue/{bp_tok_id}",
        headers=auth_headers(admin_tok),
        json={"assigned_doctor_id": eye_doc["id"]},
    )
    assert reassign.status_code == 200
    assert reassign.json()["assigned_doctor_id"] == eye_doc["id"]
    assert reassign.json()["assigned_doctor_name"] == "Dr. Priya Eye"
