"""
Backend Security, Authentication, 3-Role RBAC (ADMIN, DOCTOR, PATIENT) & Horizontal Patient Isolation (IDOR) Tests.
"""

from conftest import auth_headers, login_token


def test_login_and_token_invalidation_on_logout(client):
    token = login_token(client, "patient@camppulse.demo")
    me = client.get("/api/v1/auth/me", headers=auth_headers(token))
    assert me.status_code == 200
    assert me.json()["role"] == "PATIENT"

    logout_res = client.post("/api/v1/auth/logout", headers=auth_headers(token))
    assert logout_res.status_code == 200

    # Previous JWT must immediately fail once token_version increments
    stale_res = client.get("/api/v1/auth/me", headers=auth_headers(token))
    assert stale_res.status_code == 401


def test_wrong_password_rejected(client):
    res = client.post("/api/v1/auth/login", json={"email": "patient@camppulse.demo", "password": "WrongPassword!123"})
    assert res.status_code == 401


def test_account_registration_validation_and_role_assignment(client):
    res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Kiran Patel",
            "email": "kiran.patel@test.demo",
            "phone": "9811112222",
            "password": "StrongPassword@2026",
            "consent_accepted": True,
        },
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["user"]["role"] == "PATIENT"

    dup = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Kiran Patel",
            "email": "kiran.patel@test.demo",
            "phone": "9811112222",
            "password": "StrongPassword@2026",
            "consent_accepted": True,
        },
    )
    assert dup.status_code in (400, 409)


def test_rbac_enforcement_across_all_three_roles(client):
    patient_tok = login_token(client, "patient@camppulse.demo")
    doctor_tok = login_token(client, "doctor@camppulse.demo")
    admin_tok = login_token(client, "admin@camppulse.demo")

    # Patient blocked from creating camps, RPA Mission Control, user list, consultations, pharmacy inventory
    assert client.post("/api/v1/camps", headers=auth_headers(patient_tok), json={
        "name": "Unauthorized Camp",
        "location": "Lucknow",
        "camp_date": "2026-12-30",
    }).status_code == 403
    assert client.get("/api/v1/rpa/dashboard", headers=auth_headers(patient_tok)).status_code == 403
    assert client.get("/api/v1/users", headers=auth_headers(patient_tok)).status_code == 403
    assert client.get("/api/v1/pharmacy/inventory", headers=auth_headers(patient_tok)).status_code == 403

    # Doctor allowed consultations & pharmacy inventory, blocked from Admin user/role management, camp CRUD & RPA Control
    assert client.get("/api/v1/consultations", headers=auth_headers(doctor_tok)).status_code == 200
    assert client.get("/api/v1/pharmacy/inventory", headers=auth_headers(doctor_tok)).status_code == 200
    assert client.get("/api/v1/users", headers=auth_headers(doctor_tok)).status_code == 403
    assert client.get("/api/v1/rpa/dashboard", headers=auth_headers(doctor_tok)).status_code == 403
    assert client.post("/api/v1/camps", headers=auth_headers(doctor_tok), json={
        "name": "Doctor Camp Attempt",
        "location": "Lucknow",
        "camp_date": "2026-12-30",
    }).status_code == 403

    # Admin allowed users & RPA dashboard, blocked from clinical doctor consultations & clinical Rx verification
    assert client.get("/api/v1/users", headers=auth_headers(admin_tok)).status_code == 200
    assert client.get("/api/v1/rpa/dashboard", headers=auth_headers(admin_tok)).status_code == 200
    assert client.post("/api/v1/consultations", headers=auth_headers(admin_tok), json={"patient_profile_id": 1}).status_code == 403
    assert client.post("/api/v1/prescriptions/1/verify", headers=auth_headers(admin_tok), json={"action": "APPROVE", "medicines": []}).status_code == 403


def test_patient_idor_isolation_and_family_consent(client):
    p1_tok = login_token(client, "patient@camppulse.demo")

    # Register isolated second patient account dynamically for horizontal IDOR check
    reg_p2 = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Vikram Rao IDOR Test",
            "email": "patient2.idor@test.demo",
            "phone": "9800000099",
            "password": "StrongPassword@2026",
            "consent_accepted": True,
        },
    )
    assert reg_p2.status_code == 200
    p2_tok = reg_p2.json()["access_token"]

    # Patient 1 can inspect profile 1 adherence & prescriptions; Patient 2 MUST get 403
    assert client.get("/api/v1/adherence/dashboard/1", headers=auth_headers(p1_tok)).status_code == 200
    assert client.get("/api/v1/adherence/dashboard/1", headers=auth_headers(p2_tok)).status_code == 403
    assert client.get("/api/v1/prescriptions/1", headers=auth_headers(p2_tok)).status_code == 403
    assert client.get("/api/v1/prescriptions/1/pdf", headers=auth_headers(p2_tok)).status_code == 403
    assert client.post(
        "/api/v1/medicines/assistant",
        headers=auth_headers(p2_tok),
        json={"patient_profile_id": 1, "question": "What is my medicine?"},
    ).status_code == 403

    # Patient 1 creates a family profile and then revokes consent cleanly
    fam_res = client.post(
        "/api/v1/patients/family",
        headers=auth_headers(p1_tok),
        json={
            "full_name": "Kavita Sharma",
            "age": 58,
            "gender": "Female",
            "mobile_number": "9822223333",
            "relationship_to_owner": "PARENT",
            "consent_granted": True,
        },
    )
    assert fam_res.status_code == 200
    fam_id = fam_res.json()["id"]

    # Patient 2 still blocked from family profile
    assert client.get(f"/api/v1/adherence/dashboard/{fam_id}", headers=auth_headers(p2_tok)).status_code == 403

    # Consent toggle audit
    rev_res = client.patch(
        f"/api/v1/patients/{fam_id}/family-consent",
        headers=auth_headers(p1_tok),
        json={"consent_granted": False},
    )
    assert rev_res.status_code == 200 and rev_res.json()["consent_granted"] is False
