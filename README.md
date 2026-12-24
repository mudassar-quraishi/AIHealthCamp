# CampPulse AI 2.0 — Intelligent AI & RPA Health Camp and Patient Care Platform

> **From Registration to Recovery:** Combining Conversational AI, **UiPath Robotic Process Automation**, Clinically Gated Prescription Intelligence, **PostgreSQL 18** Persistence, Persistent Medication Scheduling, and Camp Analytics.

---

## Architecture Overview

```mermaid
flowchart LR
    U["Patients, Doctors & Admins"] --> FE["React 19 + Vite + Tailwind Portal"]
    FE --> API["FastAPI Backend (76 API Routes / RBAC / IDOR Guard)"]
    API --> DB["PostgreSQL 18.6 (36 Tables via psycopg 3 & Alembic)"]
    API --> APS["APScheduler Persistent Reminder Engine"]
    API --> AI["Groq LLM + Whisper + Edge TTS / Gemini Vision"]
    API <--> RPAQ["Persistent AutomationJob Queue (X-Robot-Key)"]
    RPAQ <--> UIP["UiPath Robot 27.0 (AI.HealthCamp.Registration 2.0.0)"]
    UIP --> XLSX["data/registrations.xlsx & Automated Camp Reports"]
```

---

## Core Modules Implemented

1. **Conversational EN/HI/Hinglish Voice & Text Registration + Manual Form (`/register`)** — Deterministic Indian mobile/age/gender validation, duplicate camp+mobile blocking (`409`), CWE-1236 formula sanitization.
2. **Modular UiPath RPA Automation (`uipath/AI HealthCamp Registration/` → `.2.0.0.nupkg`)** — 15 modular `.xaml` workflows executing real `UiRobot.exe` automation: `RegisterPatient` (duplicate guard + post-write `ReadRangeX` readback verification), `ProcessPrescription`, `LookupMedicine`, `SendMedicationReminder`, `GenerateCampReport`, `ReconcileRecords`, and `RecoverFailedJob`.
3. **Signed Digital QR Health Passes & Live Queue** — HMAC-signed opaque `CP2.` QR codes, ReportLab Health Pass PDFs, staff QR scanner blocking duplicate check-ins (`409`), privacy-safe waiting display (`/queue-display/1`).
4. **Doctor Consultation Portal & Transactional Pharmacy** — Digital consultation notes, downloadable Rx PDFs, batch inventory tracking with low-stock/expiry alerts, blocking expired dispensing and negative inventory.
5. **AI Prescription Intelligence & Clinician Verification Gate** — Magic-byte validated private upload vault (`data/vault/`), SHA-256 deduplication, quality warning checks, Gemini Vision (`LOCAL_DEV_ADAPTER` fallback when key absent), side-by-side clinician zoom/rotate verification workspace enforcing `VERIFICATION_REQUIRED` before scheduling.
6. **Medicine Knowledge Engine & Clinical Safety Assistant** — Verified bilingual formulary with `RxNorm` citations, text-to-speech playback, and safety guardrails escalating diagnose/double-dose/stop prompts.
7. **Persistent Medication Scheduling & Adherence Dashboard** — Candidate `OD/BD/TDS/QID/HS/PRN` schedule builder (`SOS/PRN` never auto-scheduled, expired courses blocked), `APScheduler` `SQLAlchemyJobStore` 30s worker surviving restarts, `LOCAL_TEST_ADAPTER`/SMTP reminders, future-dose-excluded adherence metrics.
8. **RPA Mission Control, Exception Center, Analytics & AI Copilot** — Live robot heartbeats, atomic lease claiming, workbook-lock exception retry recovery, 7-sheet Excel/PDF/CSV exports, whitelisted read-only Copilot aggregates.

---

## Quick Start (Local Development on PostgreSQL 18)

### 1. Ensure PostgreSQL & Alembic Setup
Configure `DATABASE_URL=postgresql+psycopg://<user>:<password>@localhost:5432/camppulse` in `backend/.env`:
```powershell
.\backend\venv\Scripts\python.exe backend\scripts\init_postgres.py
Set-Location backend
.\venv\Scripts\python.exe -m alembic upgrade head
.\venv\Scripts\python.exe scripts\reset_demo.py
```

### 2. Start FastAPI Backend (`http://127.0.0.1:8001`)
```powershell
Set-Location backend
.\venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8001
```

### 3. Start React + Vite Frontend (`http://127.0.0.1:5173`)
```powershell
Set-Location frontend
npm run dev
```

Sign in at `http://127.0.0.1:5173/login` with the 3 consolidated demo accounts (`DEMO_DEV_PASSWORD` default: `CampPulse@Demo2026`):
- `admin@camppulse.demo` (`ADMIN` — camps, QR check-in & queue, RPA Mission Control, exceptions, analytics, reports, user governance)
- `doctor@camppulse.demo` (`DOCTOR` — consultations, Rx verification gate, pharmacy inventory & dispensing)
- `patient@camppulse.demo` (`PATIENT` — AI/form registration, QR passes, prescription vault, medicine assistant, adherence)

---

## Verified Tests & Documentation

- **Backend Pytest (PostgreSQL 18):** `.\backend\venv\Scripts\python.exe -m pytest backend/tests -v` (`15 passed`)
- **Frontend Vitest + Build:** `Set-Location frontend; npx vitest run; npm run build` (`7 passed`, production build clean)
- **Live UiPath E2E Verification:** `.\backend\venv\Scripts\python.exe backend\scripts\verify_uipath_execution.py`
- **31-Step ESE Walkthrough:** `.\backend\venv\Scripts\python.exe backend\scripts\run_ese_demo.py`
- **Full Documentation Suite:** See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md), [docs/API_DOCUMENTATION.md](docs/API_DOCUMENTATION.md), [docs/UIPATH_WORKFLOW_GUIDE.md](docs/UIPATH_WORKFLOW_GUIDE.md), [docs/SECURITY.md](docs/SECURITY.md), [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md), [docs/PERFORMANCE_REPORT.md](docs/PERFORMANCE_REPORT.md), [docs/ESE_DEMONSTRATION.md](docs/ESE_DEMONSTRATION.md), [docs/TECHNICAL_VIVA.md](docs/TECHNICAL_VIVA.md), and [docs/FINAL_IMPLEMENTATION_AUDIT.md](docs/FINAL_IMPLEMENTATION_AUDIT.md).

---

## License

Academic and community healthcare automation platform. Not certified as an autonomous clinical medical device.
