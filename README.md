# CampPulse AI — Intelligent AI & RPA Health Camp and Continuous Patient Care Platform

> **From Registration to Recovery:** End-to-end health camp automation and patient care platform combining **Conversational EN/HI/Hinglish Voice & Text AI**, **UiPath Robotic Process Automation**, **Illness-Matched Specialist Check-In**, **Clinically Safe Prescription Intelligence**, **PostgreSQL 18 Persistence**, **Persistent Medication Scheduling**, **Dynamic SMTP Notifications**, and **HTTPS Demo Tunneling**.

---

## Architecture Overview

```mermaid
flowchart LR
    U["Patients, Doctors & Admins"] --> FE["React 19 + Vite + Tailwind CSS v4 Portal"]
    FE -->|"/api proxy"| API["FastAPI Backend (93 Operations / RBAC / IDOR Guard)"]
    API --> DB["PostgreSQL 18 (36 SQLAlchemy Tables via psycopg 3 & Alembic)"]
    API --> APS["APScheduler Persistent Reminder Engine"]
    API --> MAIL["Dynamic Admin SMTP / Local Notification Adapter"]
    API --> AI["Groq LLM + Whisper + Edge TTS / Gemini Vision"]
    API <--> RPAQ["Persistent AutomationJob Queue (X-Robot-Key)"]
    RPAQ <--> UIP["UiPath Robot (AI.HealthCamp.Registration 2.0.0 — 15 XAML Workflows)"]
    UIP --> XLSX["data/registrations.xlsx & Automated Camp Reports"]
```

---

## Core Modules & Capabilities

1. **Conversational EN/HI/Hinglish Registration & Manual Form (`/register`)**
   - Bilingual voice/text registration chatbot plus structured manual form inside the Patient portal (`PATIENT` role gated).
   - Deterministic Indian mobile (`+91` / 10-digit `6-9` prefix), age, gender, and camp capacity validation with duplicate registration prevention (`409` per camp) and CSV/Excel formula injection protection (`CWE-1236`).
   - Collects operational triage details (`symptoms`, `additional_details`), creates dedicated participant profiles per registrant, supports pass deletion by the patient, and dispatches registration automation jobs to UiPath.

2. **Health Camp Lifecycle & Specialist Check-In Routing (`/portal/camps-admin`, `/portal/queue`)**
   - Admins control manual camp states (`UPCOMING`, `REGISTRATION_OPEN`, `REGISTRATION_CLOSED`), while active camp hours and end dates transition camps automatically to `IN_PROGRESS` and `COMPLETED`.
   - **Specialist Doctor Management (`/portal/admin-users`):** Admins can create `DOCTOR` accounts with medical specialties (`General Medicine`, `Cardiology / Blood Pressure`, `Ophthalmology / Eye Care`, `Diabetology / Diabetes Care`, `Dentistry / Dental Care`, or custom) and update specialties inline.
   - **All-Camps Roster & Illness-Based Check-In:** Admin Check-In displays all camps with registered/waiting/checked-in counts, full searchable patient rosters per camp, automatic illness/symptom-to-specialist matching, manual specialist override, camera QR scanning, QR/PDF pass upload decoding, and inline queue specialist reassignment.
   - **Live Patient Queue Notifications:** Calling a patient updates their queue token, computes dynamic `Est. Wait` from department average duration and priority, and pushes live in-app call banners + emails.

3. **Signed Digital QR Health Passes (`/portal/passes`)**
   - Generates HMAC-signed opaque `CP2.` QR tokens (no raw medical PII embedded) and formatted ReportLab Health Pass PDFs (`GET /api/v1/registrations/{request_id}/pass.pdf`).
   - Duplicate check-ins at the camp gate are blocked cleanly (`409`).

4. **Doctor Clinical Desk & Consultation Publishing (`/portal/doctor`)**
   - Split-screen workspace with KPI summary, `My Assigned` vs `All Camp Queue` scope toggle, searchable queue cards with specialist badges, expandable patient consultation history, quick medicine formulary chips, and digital prescription builder (`GET /api/v1/prescriptions/{id}/pdf`).
   - Saving a consultation automatically completes the active queue token (`COMPLETED`) and publishes the digital prescription directly to the patient's portal with medication schedules ready.

5. **Patient Prescription Vault, AI Medicine Assistant & Reminders (`/portal/prescriptions`, `/portal/medicines`, `/portal/adherence`)**
   - Drag-and-drop handwritten or printed prescription uploads (`JPG`, `PNG`, `PDF`) stored in private vault storage with magic-byte checks and SHA-256 deduplication.
   - Structured medicine extraction (Gemini Vision with `LOCAL_DEV_ADAPTER` fallback), plain-language **Usage** guides, **Safety Warnings**, **Text-to-Speech**, and one-click reminder setup.
   - Grounded bilingual Medicine Knowledge Assistant with clinical guardrails (never diagnoses, alters doses, or recommends doubling missed doses), plus a **hovering role-aware floating chatbot** across portals (integrating Patient medicine Q&A and Admin read-only AI Camp Copilot metrics).
   - Persistent `APScheduler` (`SQLAlchemyJobStore`) reminder engine supporting interactive `OD/BD/TDS/QID/HS` time slots, strict `SOS/PRN` guards, and accurate adherence tracking (`0%` when `0 of 0` eligible doses exist; future doses excluded).

6. **UiPath RPA Mission Control & Excel Reconciliation (`/portal/rpa`)**
   - Modular UiPath Studio project (`uipath/AI HealthCamp Registration/` -> `AI.HealthCamp.Registration.2.0.0.nupkg`) with **15 `.xaml` workflows**: `Main.xaml` dispatcher, `Framework/` (`InitAllSettings`, `GetNextJob`, `UpdateJobStatus`, `HandleException`), `Utilities/` (`CallBackendAPI`, `ValidatePayload`, `WriteExecutionLog`), and `Workflows/` (`RegisterPatient`, `ProcessPrescription`, `LookupMedicine`, `SendMedicationReminder`, `GenerateCampReport`, `ReconcileRecords`, `RecoverFailedJob`).
   - Live robot heartbeats, atomic lease claiming, retry recovery on workbook locks/timeouts, **Reconcile DB vs Excel** discrepancy checks, and downloadable 7-sheet Excel/PDF/CSV camp reports.

7. **Dynamic Admin SMTP Settings & Bilingual Accessibility (`/portal/admin-users`)**
   - Live Admin SMTP configuration UI (TLS/SSL/STARTTLS, test email dispatch) persisted in database settings for registration passes, queue calls, digital prescriptions, dose reminders, and password recovery.
   - Full **English / हिन्दी** toggle across navigation, statuses, forms, and portals, alongside Dark/Light mode, Large Text mode, and installable PWA assets.

---

## Project Structure

```text
AI Health Camp/
├── backend/
│   ├── main.py                      # FastAPI entry point & legacy conversational/voice endpoints
│   ├── config.py                    # Env config, CORS regex for tunnels, PostgreSQL URL normalization
│   ├── db.py & db_models.py         # PostgreSQL SQLAlchemy engine & 36 ORM models
│   ├── migrations/                  # Alembic migrations
│   ├── routers/                     # auth, camps, clinical, prescriptions, rpa_ops routes
│   ├── services/                    # camp_lifecycle, email_service, pdf/qr/excel, scheduler, copilot
│   ├── scripts/                     # init_postgres.py, reset_demo.py, benchmark_platform.py, ESE/UiPath scripts
│   ├── tests/                       # PostgreSQL-isolated Pytest suite (camppulse_test)
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── pages/                   # Landing, Auth, Registration, Patient, Doctor & Admin portals
│   │   ├── components/              # LayoutShell, FloatingAssistant, ChatBox, MedicineTimePicker, etc.
│   │   ├── context/AuthContext.jsx  # JWT session, language (EN/HI), theme & accessibility state
│   │   ├── services/api.js          # Authenticated fetch & protected file downloads
│   │   └── test/app.test.jsx        # Vitest UI & workflow test suite
│   ├── vite.config.js               # Vite server (:5173), /api proxy -> :8001, allowedHosts: true
│   └── package.json
├── uipath/
│   ├── AI HealthCamp Registration/  # Main.xaml, Framework/, Utilities/, Workflows/, Config.xlsx, project.json
│   └── packages/                    # Compiled AI.HealthCamp.Registration.2.0.0.nupkg
├── run.bat                          # All-in-One Windows launcher (PostgreSQL + Backend + Frontend + Tunnel)
└── start_tunnel_demo.ps1            # PowerShell HTTPS tunnel helper (ngrok / cloudflared)
```

---

## Quick Start (Windows + PostgreSQL 18)

### 1. Configure Environment & Database
Copy `backend/.env.example` to `backend/.env`, set your PostgreSQL credentials (`DATABASE_URL=postgresql+psycopg://postgres:<password>@localhost:5432/camppulse`) and optional `GROQ_API_KEY` / `GEMINI_API_KEY`, then initialize PostgreSQL:

```powershell
cd backend
.\venv\Scripts\python.exe scripts\init_postgres.py
.\venv\Scripts\python.exe -m alembic upgrade head
.\venv\Scripts\python.exe scripts\reset_demo.py
```

### 2. Launch Everything in One Click (`run.bat`)
Double-click **`run.bat`** (or run from PowerShell/CMD at the project root) to start the entire stack automatically:

```powershell
.\run.bat              # Starts FastAPI (:8001), React Vite (:5173), and ngrok HTTPS tunnel
.\run.bat cloudflared  # Uses Cloudflare Quick Tunnel instead of ngrok
```

`run.bat` checks PostgreSQL (`postgresql-x64-18`), launches the FastAPI backend and React Vite dev server in dedicated windows, opens an HTTPS tunnel (`ngrok` or `cloudflared`), prints both `http://127.0.0.1:5173` and the live public `https://...` share URL, and gives single-key actions to open the app in your browser or stop all services (`[S]`).

### 3. Consolidated Demo Accounts
Sign in at `/login` (`DEMO_DEV_PASSWORD` default: `CampPulse@Demo2026`):
- **`admin@camppulse.demo`** (`ADMIN`) — Camps lifecycle, specialist doctor creation, camp roster check-in & queue routing, RPA Mission Control, analytics, audit logs, SMTP settings.
- **`doctor@camppulse.demo`** (`DOCTOR`) — Assigned patient queue, consultations, digital Rx builder, live queue control.
- **`patient@camppulse.demo`** (`PATIENT`) — AI/form camp registration, QR health passes, prescription vault, medicine assistant, medication reminders & adherence.

---

## Verification & Tests

Run the automated backend and frontend verification suites locally:

- **Backend Pytest (isolated `camppulse_test` PostgreSQL DB):**
  ```powershell
  cd backend
  .\venv\Scripts\python.exe -m pytest tests -v
  ```
  *(Latest run: `21 passed` across `test_auth_and_rbac.py`, `test_camps_checkin_queue_pharmacy.py`, `test_prescriptions_and_scheduler.py`, and `test_rpa_and_reconciliation.py`.)*

- **Frontend Vitest & Production Build:**
  ```powershell
  cd frontend
  npx vitest run
  npm run build
  ```
  *(Latest run: `32 passed` in `src/test/app.test.jsx`; Vite production build clean across `2280` modules.)*

- **Additional Verification Scripts:**
  ```powershell
  .\backend\venv\Scripts\python.exe backend\scripts\verify_uipath_execution.py
  .\backend\venv\Scripts\python.exe backend\scripts\run_ese_demo.py
  .\backend\venv\Scripts\python.exe backend\scripts\benchmark_platform.py
  ```

---

## License

Academic and community healthcare automation platform. Not certified as an autonomous clinical medical device.
