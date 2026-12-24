import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext';
import LandingPage from '../pages/LandingPage';
import AuthPage from '../pages/AuthPage';
import ClassicRegistrationWrapper from '../pages/ClassicRegistrationWrapper';
import LayoutShell from '../components/LayoutShell';
import { FollowUpsPage, MedicinesAndAssistantPage, PatientHomePage, PatientPassesPage, PrescriptionUploadAndVaultPage, ScheduleAndAdherencePage } from '../pages/PatientPortalPages';
import { DoctorConsultationPage, StaffCheckInQueuePage, VerificationWorkspacePage } from '../pages/ClinicianAndOpsPages';
import { AnalyticsAndCopilotPage, CampsAdminPage, RpaMissionControlPage, UsersAndAuditPage } from '../pages/AdminAndRpaPages';

function jsonRes(body) {
  return {
    ok: true,
    status: 200,
    headers: {
      get: (name) => (String(name).toLowerCase() === 'content-type' ? 'application/json' : ''),
    },
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

function mockApiFetch(overrides = {}) {
  global.fetch = vi.fn(async (url) => {
    const path = String(url);
    if (overrides[path]) {
      return jsonRes(overrides[path]);
    }
    if (path.includes('/api/v1/auth/me')) {
      return jsonRes(
        overrides.me || {
          id: 6,
          email: 'patient@camppulse.demo',
          full_name: 'Ananya Sharma',
          role: 'PATIENT',
          patient_profiles: [{ id: 1, full_name: 'Ananya Sharma' }],
        }
      );
    }
    if (path.includes('/api/v1/camps')) {
      return jsonRes({
        items: [
          {
            id: 1,
            camp_code: 'CAMP-2026-01',
            name: 'Lucknow Community Outreach Camp',
            description: 'General & BP screening outreach',
            camp_date: '2026-12-26',
            start_time: '09:00',
            end_time: '16:00',
            location: 'Civil Lines Community Hall',
            status: 'REGISTRATION_OPEN',
            services_offered: ['General Checkup', 'Blood Pressure Check'],
            registrations_count: 14,
            capacity: 150,
          },
          {
            id: 2,
            camp_code: 'CAMP-2026-02',
            name: 'Upcoming Senior Citizens Eye Camp',
            description: 'Scheduled next week',
            camp_date: '2026-12-30',
            start_time: '09:30',
            end_time: '16:00',
            location: 'Gomti Nagar Hall',
            status: 'UPCOMING',
            services_offered: ['Eye Checkup'],
            registrations_count: 0,
            capacity: 180,
          },
        ],
      });
    }
    if (path.includes('/api/v1/notifications')) {
      return jsonRes([]);
    }
    if (path.includes('/api/v1/prescriptions') && !overrides['/api/v1/prescriptions']) {
      return jsonRes([]);
    }
    if (path.includes('/api/v1/medication-schedules')) {
      return jsonRes([]);
    }
    if (path.includes('/api/v1/queue/my-position')) {
      return jsonRes([]);
    }
    if (path.includes('/api/v1/follow-ups')) {
      return jsonRes([]);
    }
    if (path.includes('/api/v1/auth/demo-accounts')) {
      return jsonRes({
        accounts: [
          { email: 'patient@camppulse.demo', role: 'PATIENT', full_name: 'Ananya Sharma' },
          { email: 'admin@camppulse.demo', role: 'ADMIN', full_name: 'Meera Kulkarni' },
        ],
      });
    }
    return jsonRes({});
  });
}

describe('CampPulse AI 2.0 Frontend Verification', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('renders public landing page with live camps and bilingual toggle', async () => {
    mockApiFetch();
    render(
      <AuthProvider>
        <MemoryRouter>
          <LandingPage />
        </MemoryRouter>
      </AuthProvider>
    );

    expect(screen.getByText('CAMPPULSE AI')).toBeInTheDocument();
    expect(screen.getByText('Sign In')).toBeInTheDocument();
    expect(screen.getByText('Register Now')).toBeInTheDocument();
    expect(screen.getAllByText('Start Registration').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Access Patient, Doctor & RPA Portals/i)).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Lucknow Community Outreach Camp')).toBeInTheDocument();
      expect(screen.getByText('Registration Open')).toBeInTheDocument();
      expect(screen.getByText('Upcoming Senior Citizens Eye Camp')).toBeInTheDocument();
      expect(screen.getByText('Opens Soon')).toBeInTheDocument();
      expect(screen.getAllByRole('link', { name: 'Register' })).toHaveLength(1);
      expect(screen.queryByText('REGISTRATION_OPEN')).not.toBeInTheDocument();
    });

    const langBtn = screen.getByRole('button', { name: 'हिन्दी' });
    fireEvent.click(langBtn);
    expect(screen.getByText('पंजीकरण शुरू करें')).toBeInTheDocument();
  });

  it('renders login/register toggle and demo credentials panel on AuthPage', async () => {
    mockApiFetch();
    render(
      <AuthProvider>
        <MemoryRouter>
          <AuthPage />
        </MemoryRouter>
      </AuthProvider>
    );

    expect(document.querySelector('header')).toBeNull();
    expect(screen.getAllByRole('link', { name: /Home/i })).toHaveLength(1);
    expect(screen.queryByText(/Patient record isolation/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Patient account required for registration/i)).not.toBeInTheDocument();
    expect(screen.getByText('Unified Care, Queue & Automation Portal')).toBeInTheDocument();
    expect(screen.getByText('Sign in to your workspace')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText(/patient@camppulse.demo/)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Create Patient Account/i }));
    expect(screen.getByText('Create a patient account')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('e.g. Ananya Sharma')).toBeInTheDocument();
  });

  it('enforces role-specific navigation for PATIENT vs ADMIN inside LayoutShell', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_patient');
    mockApiFetch({
      me: { id: 6, email: 'patient@camppulse.demo', full_name: 'Ananya Sharma', role: 'PATIENT', patient_profiles: [{ id: 1 }] },
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/portal/patient']}>
          <Routes>
            <Route
              path="/portal/patient"
              element={
                <LayoutShell>
                  <div>Patient Body</div>
                </LayoutShell>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getAllByText('My Health Passes').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Follow-ups').length).toBeGreaterThan(0);
    });
    expect(screen.queryByText(/Family Care/i)).not.toBeInTheDocument();
    expect(screen.queryByText('RPA Mission Control')).not.toBeInTheDocument();

    cleanup();

    // Verify DOCTOR portal navigation excludes Rx Verification Gate & Pharmacy & Dispensing
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_doctor');
    mockApiFetch({
      me: { id: 4, email: 'doctor@camppulse.demo', full_name: 'Dr. Aarav Verma', role: 'DOCTOR', patient_profiles: [] },
    });
    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/portal/doctor']}>
          <Routes>
            <Route
              path="/portal/doctor"
              element={
                <LayoutShell>
                  <div>Doctor Body</div>
                </LayoutShell>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getAllByText('Doctor Overview').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Live Patient Queue').length).toBeGreaterThan(0);
    });
    const sidebarEl = document.querySelector('aside');
    expect(sidebarEl?.className).toContain('md:h-screen');
    expect(sidebarEl?.className).toContain('md:sticky');
    expect(screen.queryByText('Rx Verification Gate')).not.toBeInTheDocument();
    expect(screen.queryByText('Pharmacy & Dispensing')).not.toBeInTheDocument();

    cleanup();

    // Verify ADMIN portal navigation excludes Exception Center & Pharmacy Inventory
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_admin');
    mockApiFetch({
      me: { id: 1, email: 'admin@camppulse.demo', full_name: 'Meera Kulkarni', role: 'ADMIN', patient_profiles: [] },
    });
    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/portal/analytics']}>
          <Routes>
            <Route
              path="/portal/analytics"
              element={
                <LayoutShell>
                  <div>Admin Body</div>
                </LayoutShell>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getAllByText('Analytics & Copilot').length).toBeGreaterThan(0);
      expect(screen.getAllByText('RPA Mission Control').length).toBeGreaterThan(0);
    });
    expect(screen.queryByText('Exception Center')).not.toBeInTheDocument();
    expect(screen.queryByText('Pharmacy Inventory')).not.toBeInTheDocument();
  });

  it('renders Digital Health Pass QR view after fetching signed pass payload', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_patient');
    mockApiFetch({
      '/api/v1/registrations': [
        {
          request_id: 'req_demo0001',
          registration_code: 'HC2026DEMO1',
          full_name: 'Ananya Sharma',
          camp_name: 'Lucknow Camp',
          health_service: 'General Checkup',
          token_number: 'A-101',
          status: 'REGISTERED',
          is_demo_seed: true,
        },
      ],
      '/api/v1/registrations/req_demo0001/pass': {
        registration_code: 'HC2026DEMO1',
        patient_name: 'Ananya Sharma',
        camp_name: 'Lucknow Camp',
        camp_location: 'Lucknow',
        health_service: 'General Checkup',
        token_number: 'A-101',
        qr_token: 'CP2.opaque.signed.token',
        qr_image_data_url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      },
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <PatientPassesPage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('HC2026DEMO1')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Show QR/i }));

    await waitFor(() => {
      expect(screen.getByAltText('Signed Health Pass QR')).toBeInTheDocument();
      expect(screen.getByText(/CP2.opaque.signed.token/)).toBeInTheDocument();
    });
  });

  it('displays clinician verification gate workspace without auto-approving uncertain extraction', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_doc');
    mockApiFetch({
      me: { id: 4, email: 'doctor@camppulse.demo', full_name: 'Dr. Aarav', role: 'DOCTOR' },
      '/api/v1/prescriptions': [
        {
          id: 5,
          prescription_uid: 'RX-2026-0005',
          status: 'VERIFICATION_REQUIRED',
          automation_status: 'COMPLETED',
          verification_notes: '',
          document: { id: 5, original_filename: 'blurry.png', mime_type: 'image/png', rotation_degrees: 0, signed_url: '/api/v1/prescriptions/documents/5?token=abc' },
          extraction: { provider_used: 'LOCAL_DEV_ADAPTER', uncertainty_flags: ['Missing/unreadable strength on handwritten line 2'] },
          medicines: [
            {
              id: 1,
              medicine_name: 'Uncertain Handwritten Antibiotic',
              generic_name: '',
              strength: '',
              dosage: '1 Tablet',
              route: 'Oral',
              frequency: 'Twice daily',
              frequency_abbreviation: 'BD',
              duration_days: 5,
              duration_text: '5 days',
              meal_instruction: 'AFTER_MEAL',
              special_instructions: '',
              uncertainty_reason: 'Strength blurred — clinician review required',
            },
          ],
        },
      ],
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <VerificationWorkspacePage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getAllByText('RX-2026-0005').length).toBeGreaterThan(0);
      expect(screen.getByDisplayValue('Uncertain Handwritten Antibiotic')).toBeInTheDocument();
    });
    expect(screen.getByText(/Missing\/unreadable strength/i)).toBeInTheDocument();
  });

  it('displays honest robot heartbeat availability and real metrics in RPA Mission Control', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_admin');
    mockApiFetch({
      me: { id: 1, email: 'admin@camppulse.demo', full_name: 'Admin', role: 'ADMIN' },
      '/api/v1/rpa/dashboard': {
        metrics: {
          total_jobs: 12,
          successful_jobs: 11,
          failed_jobs: 1,
          pending_jobs: 0,
          running_jobs: 0,
          total_retries: 1,
          avg_execution_duration_ms: 4200,
          success_rate_pct: 91.7,
          queue_depth: 0,
          open_exceptions: 1,
        },
        environment: {
          uipath_robot_available: true,
          uipath_exe_path: 'C:\\Program Files\\UiPathPlatform\\Robot\\UiRobot.exe',
          uipath_package_available: true,
          registrations_xlsx_exists: true,
        },
        robots: [
          {
            robot_id: 'uipath-robot-mudassar',
            machine_name: 'MUDASSAR',
            robot_version: '27.0.208.0',
            effective_status: 'ONLINE',
            last_heartbeat_at: '2026-12-22T17:24:15',
          },
        ],
        jobs: [],
        recent_logs: [],
      },
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <RpaMissionControlPage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('uipath-robot-mudassar')).toBeInTheDocument();
      expect(screen.getByText('91.7%')).toBeInTheDocument();
    });
  });

  it('handles adherence dashboard metrics excluding future doses cleanly', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_patient');
    mockApiFetch({
      '/api/v1/adherence/dashboard/1': {
        patient_name: 'Ananya Sharma',
        adherence_percentage: 100,
        taken_count: 1,
        missed_count: 0,
        pending_count: 1,
        upcoming_future_doses_excluded: 3,
        verification_distinction_note: 'Calculated from eligible doses; future doses excluded.',
        daily_trend_7d: [{ date: '2026-12-22', rate: 100, taken: 1, eligible: 1 }],
        today_by_slot: {
          MORNING: [
            {
              id: 10,
              medicine: 'Pan-40 (40 mg)',
              time: '07:30',
              dosage: '1 Tablet',
              status: 'TAKEN',
              reported_source: 'PATIENT_REPORTED',
            },
          ],
          AFTERNOON: [],
          EVENING: [],
          NIGHT: [],
        },
      },
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <ScheduleAndAdherencePage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Pan-40 (40 mg)')).toBeInTheDocument();
      expect(screen.getByText(/Upcoming scheduled: 3/)).toBeInTheDocument();
      expect(screen.getByText(/Morning • 07:30/)).toBeInTheDocument();
      expect(screen.getByText(/Self-logged/)).toBeInTheDocument();
    });
    expect(screen.queryByText(/APScheduler/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Preview Candidate Schedule/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Send Test Reminder/i)).not.toBeInTheDocument();
  });

  it('shows parsed medicine usage, warnings, and reminder schedule prompt for patient & doctor prescriptions without verification blocker', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_patient');
    mockApiFetch({
      '/api/v1/prescriptions': [
        {
          id: 21,
          prescription_uid: 'RX-SELF-2026',
          source_type: 'UPLOADED_IMAGE',
          status: 'SCHEDULE_PENDING',
          has_active_schedule: false,
          active_schedules_count: 0,
          version: 1,
          medicines: [
            {
              id: 301,
              medicine_name: 'Dolo-650',
              generic_name: 'Paracetamol',
              strength: '650 mg',
              dosage: '1 Tablet',
              frequency: 'Twice daily',
              frequency_abbreviation: 'BD',
              duration_days: 5,
              meal_instruction: 'AFTER_MEAL',
              is_prn: false,
              is_verified: false,
              guide: {
                category: 'Analgesic & Antipyretic',
                general_uses: 'Used for fever reduction and body aches.',
                warnings: ['Never double a missed dose. Check liver precautions.'],
                common_side_effects: 'Occasional mild stomach upset.',
                storage_instructions: 'Store below 30C.',
              },
            },
          ],
        },
        {
          id: 22,
          prescription_uid: 'RX-DOC-2026',
          source_type: 'DOCTOR_DIGITAL',
          doctor_name: 'Dr. Aarav Verma',
          status: 'VERIFIED',
          has_active_schedule: false,
          active_schedules_count: 0,
          version: 1,
          medicines: [
            {
              id: 302,
              medicine_name: 'Pan-40',
              generic_name: 'Pantoprazole',
              strength: '40 mg',
              dosage: '1 Tablet',
              frequency: 'Once daily',
              frequency_abbreviation: 'OD',
              duration_days: 5,
              meal_instruction: 'BEFORE_MEAL',
              is_prn: false,
              is_verified: true,
              guide: {
                category: 'Proton Pump Inhibitor',
                general_uses: 'Used for acid reflux and gastritis relief.',
                warnings: ['Take 30 minutes before breakfast.'],
                common_side_effects: 'Mild headache.',
                storage_instructions: 'Store dry.',
              },
            },
          ],
        },
      ],
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <PrescriptionUploadAndVaultPage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getAllByText('RX-SELF-2026').length).toBeGreaterThan(0);
      expect(screen.getAllByText('RX-DOC-2026').length).toBeGreaterThan(0);
      expect(screen.getByText('Ready to Schedule')).toBeInTheDocument();
      expect(screen.getByText('Doctor Prescribed')).toBeInTheDocument();
      expect(screen.getByText(/Drag & drop your prescription file here/i)).toBeInTheDocument();
      expect(screen.getByText(/Used for fever reduction and body aches/)).toBeInTheDocument();
      expect(screen.getByText(/Never double a missed dose/)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Version v/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/\(SELF\)/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/BEFORE_MEAL|AFTER_MEAL/)).not.toBeInTheDocument();

    // Test dropping a prescription image into the drag & drop zone
    const dropText = screen.getByText(/Drag & drop your prescription file here/i);
    const dropZone = dropText.closest('[role="button"]');
    const sampleFile = new File(['dummy-rx'], 'clinic_rx.png', { type: 'image/png' });
    fireEvent.drop(dropZone, { dataTransfer: { files: [sampleFile] } });
    await waitFor(() => {
      expect(screen.getByText('clinic_rx.png')).toBeInTheDocument();
    });

    // Click to open inline analysis & schedule prompt without needing doctor approval
    const buttons = screen.getAllByRole('button', { name: /Usage, Warnings & Schedule/i });
    fireEvent.click(buttons[0]);

    await waitFor(() => {
      expect(screen.getByText(/Want to create a medication reminder schedule for this medicine/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Create Reminder Schedule$/i })).toBeInTheDocument();
    });
  });

  it('shows patient queue position only for active today camp on patient dashboard', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_patient');
    mockApiFetch({
      '/api/v1/registrations': [],
      '/api/v1/adherence/dashboard/1': { adherence_percentage: 0, taken_doses: 0, total_eligible_doses: 0, today_by_slot: {} },
      '/api/v1/queue/my-position': [
        {
          queue_token_id: 11,
          camp_id: 1,
          camp_name: 'Neoria Community Screening & BP Drive',
          camp_date: '2026-12-23',
          location: 'Neoria PHC',
          patient_name: 'Ananya Sharma',
          department_name: 'General Checkup',
          token_number: 'GEN-003',
          status: 'WAITING',
          queue_position: 2,
          patients_ahead: 1,
          currently_serving_token: 'GEN-001',
          estimated_wait_minutes: 8,
        },
      ],
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <PatientHomePage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Today's Camp Queue Position/i)).toBeInTheDocument();
      expect(screen.getByText('GEN-003')).toBeInTheDocument();
      expect(screen.getByText('Position #2')).toBeInTheDocument();
      expect(screen.getByText(/1 ahead/i)).toBeInTheDocument();
    });
  });

  it('requires Patient login before opening conversational registration (/register)', async () => {
    // 1. Unauthenticated visitor at /register redirects to /login?requirePatient=1
    mockApiFetch();
    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/register']}>
          <Routes>
            <Route path="/register" element={<ClassicRegistrationWrapper />} />
            <Route path="/login" element={<AuthPage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Please sign in or create a/i)).toBeInTheDocument();
    });

    cleanup();

    // 2. Non-Patient (e.g., ADMIN) cannot open conversational registration either
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_admin');
    mockApiFetch({
      me: { id: 1, email: 'admin@camppulse.demo', full_name: 'Meera Kulkarni', role: 'ADMIN' },
    });
    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/register']}>
          <Routes>
            <Route path="/register" element={<ClassicRegistrationWrapper />} />
            <Route path="/login" element={<AuthPage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Please sign in or create a/i)).toBeInTheDocument();
    });

    cleanup();

    // 3. Authenticated PATIENT opens unified intake directly inside LayoutShell (no standalone WelcomeStage)
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_patient');
    mockApiFetch({
      me: { id: 6, email: 'patient@camppulse.demo', full_name: 'Ananya Sharma', phone: '9876543210', role: 'PATIENT', patient_profiles: [{ id: 1, age: 34, gender: 'Female' }] },
    });
    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/register']}>
          <Routes>
            <Route
              path="/register"
              element={
                <LayoutShell>
                  <ClassicRegistrationWrapper />
                </LayoutShell>
              }
            />
            <Route path="/login" element={<AuthPage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Health Camp Registration')).toBeInTheDocument();
      expect(screen.getByText('Conversational AI')).toBeInTheDocument();
      expect(screen.getByText('Intake Details')).toBeInTheDocument();
      expect(screen.getByText('Registration Passport')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Begin AI Health-Camp Intake/i)).not.toBeInTheDocument();

    // Switch seamlessly to Manual Form inside the same unified page
    fireEvent.click(screen.getByRole('button', { name: /Manual Form/i }));
    await waitFor(() => {
      expect(screen.getByText('Standard Camp Registration Form')).toBeInTheDocument();
      expect(screen.getByDisplayValue('Ananya Sharma')).toBeInTheDocument();
      expect(screen.getByDisplayValue('9876543210')).toBeInTheDocument();
    });
  });

  it('renders simplified FollowUpsPage cleanly without Family Care profiles', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_patient');
    mockApiFetch({
      '/api/v1/follow-ups': [
        {
          id: 1,
          patient_profile_id: 1,
          patient_name: 'Ananya Sharma',
          reason: 'BP Review & Fasting Blood Sugar Check',
          recommended_tests: ['Fasting Blood Sugar'],
          due_date: '2026-12-30',
          status: 'SCHEDULED',
        },
      ],
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <FollowUpsPage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('BP Review & Fasting Blood Sugar Check')).toBeInTheDocument();
      expect(screen.getByText('Scheduled')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Family Care Profiles/i)).not.toBeInTheDocument();
  });

  it('renders modern bento AnalyticsAndCopilotPage with department %, camp attendance, and age groups without pharmacy/exceptions', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_admin');
    mockApiFetch({
      me: { id: 1, email: 'admin@camppulse.demo', full_name: 'Meera Kulkarni', role: 'ADMIN' },
      '/api/v1/analytics/overview': {
        summary: {
          date: '2026-12-23',
          total_camps: 3,
          total_registrations: 10,
          today_registrations: 4,
          total_checked_in: 6,
          registrations_needing_review: 0,
          waiting_queue_count: 2,
          completed_consultations: 4,
          rpa_total_jobs: 8,
          rpa_completed_jobs: 8,
          rpa_failed_jobs: 0,
          open_exceptions: 2,
          camp_breakdown: [
            { camp: 'Neoria Community Screening & BP Drive', status: 'REGISTRATION_OPEN', registrations: 6, checked_in: 5 },
          ],
          low_stock_medicines: [
            { medicine: 'Telma-40', batch: 'BCH-004-26', qty: 18, threshold: 25 },
          ],
        },
        service_distribution: [
          { name: 'General Checkup', count: 6 },
          { name: 'Blood Pressure Check', count: 4 },
        ],
        age_distribution: [
          { group: '18-35', count: 5 },
          { group: '36-55', count: 5 },
        ],
        prescription_stats: { total: 4, verified: 3 },
        global_adherence_pct: 91.5,
      },
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <AnalyticsAndCopilotPage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Operations & Analytics Overview/i)).toBeInTheDocument();
      expect(screen.getByText('91.5%')).toBeInTheDocument();
      expect(screen.getAllByText('General Checkup').length).toBeGreaterThan(0);
      expect(screen.getByText('(60%)')).toBeInTheDocument();
      expect(screen.getByText('Neoria Community Screening & BP Drive')).toBeInTheDocument();
      expect(screen.getByText('System & Camp Status')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Pharmacy/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Exception/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Telma-40')).not.toBeInTheDocument();
  });

  it('allows admins to create Upcoming camps and switch any camp status to Upcoming', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_admin');
    mockApiFetch({
      me: { id: 1, email: 'admin@camppulse.demo', full_name: 'Meera Kulkarni', role: 'ADMIN' },
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <CampsAdminPage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Lucknow Community Outreach Camp')).toBeInTheDocument();
    });

    const statusSelect = screen.getByLabelText('Initial Camp Status');
    expect(statusSelect).toBeInTheDocument();
    expect(Array.from(statusSelect.options).map((o) => o.value)).toEqual([
      'UPCOMING',
      'REGISTRATION_OPEN',
      'REGISTRATION_CLOSED',
    ]);
    expect(screen.getAllByRole('button', { name: 'Upcoming' }).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole('button', { name: 'In Progress' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Completed' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelled' })).not.toBeInTheDocument();
  });

  it('renders camera QR scanner and QR/PDF pass upload controls on StaffCheckInQueuePage', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_admin');
    mockApiFetch({
      me: { id: 1, email: 'admin@camppulse.demo', full_name: 'Meera Kulkarni', role: 'ADMIN' },
      '/api/v1/queue': [],
      '/api/v1/registrations': [],
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <StaffCheckInQueuePage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/QR Pass Check-In/i)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Open Camera/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Upload QR \/ Pass/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Verify & Check In/i })).toBeInTheDocument();
  });

  it('allows re-analyzing a vault prescription with empty medicines via POST /extract', async () => {
    const emptyRx = {
      id: 42,
      prescription_uid: 'RX-45CF6592',
      source_type: 'UPLOADED_IMAGE',
      status: 'EXTRACTION_COMPLETED',
      document: { id: 9, original_filename: 'rx.pdf', signed_url: '/api/v1/prescriptions/documents/9?token=t' },
      extraction: { uncertainty_flags: ['No readable medicine lines were detected automatically from this file.'] },
      medicines: [],
    };
    const parsedRx = {
      ...emptyRx,
      status: 'SCHEDULE_PENDING',
      extraction: { uncertainty_flags: [] },
      medicines: [
        {
          id: 99,
          medicine_name: 'Pan-40',
          generic_name: 'Pantoprazole Sodium',
          strength: '40 mg',
          dosage: '1 Tablet',
          frequency: 'Once daily before breakfast',
          frequency_abbreviation: 'OD',
          duration_days: 5,
          meal_instruction: 'BEFORE_MEAL',
          is_prn: false,
          guide: {
            category: 'Proton Pump Inhibitor',
            general_uses: 'Reduces stomach acid and relieves acidity.',
            warnings: ['Take 30 minutes before breakfast.'],
          },
        },
      ],
    };

    let extracted = false;
    global.fetch = vi.fn(async (url, opts = {}) => {
      const path = String(url);
      if (path.includes('/api/v1/auth/me')) {
        return jsonRes({ id: 6, email: 'patient@camppulse.demo', full_name: 'Ananya Sharma', role: 'PATIENT', patient_profile_id: 1 });
      }
      if (path.includes('/api/v1/prescriptions/42/extract') && opts.method === 'POST') {
        extracted = true;
        return jsonRes({ extraction_job_id: 12, provider_used: 'LOCAL_OCR_PARSER', prescription: parsedRx });
      }
      if (path.endsWith('/api/v1/prescriptions')) {
        return jsonRes([extracted ? parsedRx : emptyRx]);
      }
      return jsonRes([]);
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <PrescriptionUploadAndVaultPage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('RX-45CF6592')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Re-Analyze/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Re-Analyze/i }));

    await waitFor(() => {
      expect(screen.getByText(/Re-analyzed RX-45CF6592: extracted 1 medicine/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Pan-40/).length).toBeGreaterThan(0);
    });
  });

  it('auto-extracts patient profile details on /register, guards duplicate camp entry, and deletes registration on Passes page', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_patient');
    const regRow = {
      id: 1,
      request_id: 'req_demo0001',
      registration_code: 'HC2026DEMO1',
      camp_id: 1,
      camp_name: 'Lucknow Community Outreach Camp',
      full_name: 'Ananya Sharma',
      health_service: 'General Checkup',
      symptoms: 'Mild fatigue',
      status: 'COMPLETED',
      token_number: 'GEN-001',
    };

    mockApiFetch({
      me: {
        id: 6,
        email: 'patient@camppulse.demo',
        full_name: 'Ananya Sharma',
        phone: '9800000010',
        role: 'PATIENT',
        patient_profiles: [
          { id: 1, age: 34, gender: 'Female', mobile_number: '9800000010', address: 'Civil Lines, Lucknow', allergies: 'None' },
        ],
      },
      '/api/v1/registrations': [regRow],
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/register']}>
          <Routes>
            <Route path="/register" element={<ClassicRegistrationWrapper />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Civil Lines, Lucknow/).length).toBeGreaterThanOrEqual(2);
      expect(screen.getByText(/Symptoms \/ Concern/)).toBeInTheDocument();
      expect(screen.getByText(/Already Registered for Lucknow Community Outreach Camp/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Delete Registration/i })).toBeInTheDocument();
    });

    cleanup();

    // Verify Delete Registration flow in PatientPassesPage
    global.fetch = vi.fn(async (url, opts = {}) => {
      const path = String(url);
      if (path.includes('/api/v1/auth/me')) {
        return jsonRes({ id: 6, email: 'patient@camppulse.demo', full_name: 'Ananya Sharma', role: 'PATIENT', patient_profiles: [{ id: 1 }] });
      }
      if (path.includes('/api/v1/registrations/req_demo0001') && opts.method === 'DELETE') {
        return jsonRes({ deleted: true, request_id: 'req_demo0001' });
      }
      if (path.endsWith('/api/v1/registrations')) {
        return jsonRes([regRow]);
      }
      return jsonRes([]);
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <PatientPassesPage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('HC2026DEMO1')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Confirm Delete' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));

    await waitFor(() => {
      expect(screen.getByText(/Camp registration deleted cleanly/i)).toBeInTheDocument();
      expect(screen.queryByText('HC2026DEMO1')).not.toBeInTheDocument();
    });
  });

  it('renders a hovering bottom-right chatbot icon across all logins that expands on click with role presets and collapses back to icon only on close', async () => {
    // 1. Test DOCTOR login with waiting queue quick question
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_doctor');
    global.fetch = vi.fn(async (url, opts = {}) => {
      const path = String(url);
      if (path.includes('/api/v1/auth/me')) {
        return jsonRes({ id: 4, email: 'doctor@camppulse.demo', full_name: 'Dr. Aarav Verma', role: 'DOCTOR' });
      }
      if (path.includes('/api/v1/portal-assistant/ask') && opts.method === 'POST') {
        return jsonRes({
          role: 'DOCTOR',
          answer: 'Active queue (1 patient(s)): GEN-002 (General Checkup): Ananya Sharma [WAITING]',
        });
      }
      return jsonRes([]);
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <LayoutShell>
            <div>Doctor Content</div>
          </LayoutShell>
        </MemoryRouter>
      </AuthProvider>
    );

    // Starts collapsed as ONLY the floating icon/symbol button (dialog not rendered)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open CampPulse Assistant' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('dialog', { name: 'CampPulse Portal Assistant' })).not.toBeInTheDocument();

    // Open assistant and click predesigned Doctor quick question
    fireEvent.click(screen.getByRole('button', { name: 'Open CampPulse Assistant' }));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'CampPulse Portal Assistant' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Who is waiting in the live queue\?/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Who is waiting in the live queue\?/i }));
    await waitFor(() => {
      expect(screen.getByText(/GEN-002 \(General Checkup\): Ananya Sharma/)).toBeInTheDocument();
    });

    // Close assistant -> collapses cleanly back to ONLY the icon/symbol button
    fireEvent.click(screen.getByRole('button', { name: 'Close assistant' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'CampPulse Portal Assistant' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Open CampPulse Assistant' })).toBeInTheDocument();
    });
  });

  it('allows deleting self-uploaded prescriptions from Vault while protecting doctor prescriptions', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_patient');
    const uploadedRx = {
      id: 77,
      prescription_uid: 'RX-UP770011',
      source_type: 'UPLOADED_IMAGE',
      status: 'SCHEDULE_PENDING',
      document: { id: 12, original_filename: 'scan.png', signed_url: '/api/v1/prescriptions/documents/12?token=t' },
      extraction: { uncertainty_flags: [] },
      medicines: [
        {
          id: 501,
          medicine_name: 'Pan-40',
          strength: '40 mg',
          dosage: '1 Tablet',
          frequency: 'Once daily',
          meal_instruction: 'BEFORE_MEAL',
          is_prn: false,
          guide: { general_uses: 'Acid reflux relief.', warnings: ['Before meals.'] },
        },
      ],
    };
    const doctorRx = {
      id: 1,
      prescription_uid: 'RX-DEMO-2026-01',
      source_type: 'DOCTOR_DIGITAL',
      doctor_name: 'Dr. Aarav Verma',
      status: 'SCHEDULE_ACTIVE',
      medicines: [],
    };

    global.fetch = vi.fn(async (url, opts = {}) => {
      const path = String(url);
      if (path.includes('/api/v1/auth/me')) {
        return jsonRes({ id: 6, email: 'patient@camppulse.demo', full_name: 'Ananya Sharma', role: 'PATIENT', patient_profiles: [{ id: 1 }] });
      }
      if (path.includes('/api/v1/prescriptions/77') && opts.method === 'DELETE') {
        return jsonRes({ deleted: true, id: 77, prescription_uid: 'RX-UP770011' });
      }
      if (path.endsWith('/api/v1/prescriptions')) {
        return jsonRes([uploadedRx, doctorRx]);
      }
      return jsonRes([]);
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <PrescriptionUploadAndVaultPage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getAllByText('RX-UP770011').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText('RX-2026-01').length).toBeGreaterThanOrEqual(1);
    });

    // Only 1 Delete button rendered (for the self-uploaded prescription, NOT the doctor prescription)
    const delButtons = screen.getAllByRole('button', { name: 'Delete' });
    expect(delButtons).toHaveLength(1);

    fireEvent.click(delButtons[0]);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Confirm Delete' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));

    await waitFor(() => {
      expect(screen.getByText(/Deleted uploaded prescription RX-UP770011 cleanly/i)).toBeInTheDocument();
      expect(screen.queryByText('RX-UP770011')).not.toBeInTheDocument();
      expect(screen.getByText('RX-2026-01')).toBeInTheDocument();
    });
  });

  it('renders MedicinesAndAssistantPage without runtime errors and submits medicine queries', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_patient');
    global.fetch = vi.fn(async (url, opts = {}) => {
      const path = String(url);
      if (path.includes('/api/v1/auth/me')) {
        return jsonRes({
          id: 6,
          email: 'patient@camppulse.demo',
          full_name: 'Ananya Sharma',
          role: 'PATIENT',
          patient_profiles: [{ id: 1, full_name: 'Ananya Sharma' }],
        });
      }
      if (path.includes('/api/v1/medicines/lookup')) {
        return jsonRes({
          medicines: [
            {
              id: 1,
              brand_name: 'Pan-40',
              generic_name: 'Pantoprazole',
              strength: '40 mg',
              category: 'Proton Pump Inhibitor',
              general_established_uses: 'Used to reduce stomach acid and acidity.',
              how_it_works: 'Blocks proton pumps in the stomach lining.',
              common_side_effects: 'Mild headache or nausea.',
              precautions: 'Take before breakfast.',
              storage_instructions: 'Store in a cool dry place.',
              distinction_notice: 'General reference only.',
              information_source: 'DailyMed / Indian Formulary',
            },
          ],
        });
      }
      if (path.includes('/api/v1/medicines/assistant') && opts.method === 'POST') {
        return jsonRes({
          answer: 'Pan-40 (Pantoprazole 40 mg) is taken before breakfast for acid reflux.',
          safety_escalated: false,
        });
      }
      return jsonRes([]);
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/portal/medicines']}>
          <LayoutShell>
            <MedicinesAndAssistantPage />
          </LayoutShell>
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Verified Medicine Knowledge Engine')).toBeInTheDocument();
      expect(screen.getByText(/Pan-40 \(Pantoprazole\)/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText('Ask about your verified medicines...'), {
      target: { value: 'What is Pan-40 generally used for?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send medicine question' }));

    await waitFor(() => {
      expect(screen.getByText(/Pantoprazole 40 mg.*before breakfast/i)).toBeInTheDocument();
    });
  });

  it('switches the entire portal chrome, statuses, and prescription guides to Hindi cleanly when हिन्दी is clicked', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_patient');
    global.fetch = vi.fn(async (url) => {
      const path = String(url);
      if (path.includes('/api/v1/auth/me')) {
        return jsonRes({
          id: 6,
          email: 'patient@camppulse.demo',
          full_name: 'Nikhil',
          role: 'PATIENT',
          patient_profiles: [{ id: 1, full_name: 'Nikhil' }],
        });
      }
      if (path.includes('/api/v1/prescriptions')) {
        const isHiReq = path.includes('language=hi');
        return jsonRes([
          {
            id: 1,
            prescription_uid: 'RX-2026-01',
            source_type: 'DOCTOR_DIGITAL',
            doctor_name: 'Dr. Aarav Verma',
            clinic_or_hospital: 'Neoria Community Screening Camp',
            status: 'SCHEDULE_ACTIVE',
            has_active_schedule: true,
            active_schedules_count: 1,
            medicines: [
              {
                id: 11,
                medicine_name: 'Pan-40',
                strength: '40 mg',
                dosage: '1 Tablet',
                frequency: 'Once daily before breakfast',
                meal_instruction: 'BEFORE_MEAL',
                duration_days: 5,
                is_verified: true,
                guide: {
                  general_uses: isHiReq
                    ? 'एसिडिटी, सीने की जलन और गैस्ट्राइटिस से राहत के लिए।'
                    : 'Generally used to relieve acid reflux and gastritis.',
                  warnings: [
                    isHiReq
                      ? 'भोजन से पहले (खाली पेट) लेने का निर्देश है।'
                      : 'Take on an empty stomach / before meals as instructed.',
                  ],
                },
              },
            ],
          },
        ]);
      }
      return jsonRes([]);
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/portal/prescriptions']}>
          <LayoutShell>
            <PrescriptionUploadAndVaultPage />
          </LayoutShell>
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Prescription Upload, Usage Guide & Vault/i)).toBeInTheDocument();
      expect(screen.getByText('Doctor Prescribed')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'हिन्दी' }));

    await waitFor(() => {
      expect(screen.getByText('पर्चा अपलोड, उपयोग मार्गदर्शिका और वॉल्ट')).toBeInTheDocument();
      expect(screen.getByText('रोगी देखभाल पोर्टल')).toBeInTheDocument();
      expect(screen.getByText('साइन आउट')).toBeInTheDocument();
      expect(screen.getByText('डॉक्टर द्वारा लिखित')).toBeInTheDocument();
      expect(screen.getByText('फ़ाइल चुनें')).toBeInTheDocument();
      expect(screen.getByText('अपलोड व विश्लेषण करें')).toBeInTheDocument();
      expect(screen.getByText(/एसिडिटी, सीने की जलन और गैस्ट्राइटिस से राहत के लिए।/)).toBeInTheDocument();
      expect(screen.getByText(/भोजन से पहले \(खाली पेट\) लेने का निर्देश है।/)).toBeInTheDocument();
    });
  });

  it('provides visual time slots, presets, start date, and pause controls in ScheduleAndAdherencePage', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_patient');
    let confirmBody = null;
    let statusPatchBody = null;
    let currentSchedStatus = 'ACTIVE';

    global.fetch = vi.fn(async (url, opts = {}) => {
      const path = String(url);
      if (path.includes('/api/v1/auth/me')) {
        return jsonRes({ id: 6, email: 'patient@camppulse.demo', full_name: 'Nikhil', role: 'PATIENT', patient_profiles: [{ id: 1 }] });
      }
      if (path.includes('/api/v1/prescriptions')) {
        return jsonRes([
          {
            id: 1,
            prescription_uid: 'RX-2026-01',
            source_type: 'DOCTOR_DIGITAL',
            doctor_name: 'Dr. Aarav Verma',
            status: 'SCHEDULE_PENDING',
            medicines: [{ id: 101, medicine_name: 'Pan-40', strength: '40 mg', dosage: '1 Tablet', frequency: 'Once daily', meal_instruction: 'BEFORE_MEAL', duration_days: 5 }],
          },
        ]);
      }
      if (path.includes('/api/v1/medication-schedules/proposals/1')) {
        return jsonRes({
          prescription_id: 1,
          proposals: [
            {
              prescription_medicine_id: 101,
              medicine_display_name: 'Pan-40 (40 mg)',
              verified_dosage: '1 Tablet',
              frequency_label: 'Once daily',
              frequency_type: 'DAILY_TIMES',
              suggested_times: ['07:30'],
              duration_days: 5,
              meal_instruction: 'BEFORE_MEAL',
              is_as_needed: false,
            },
          ],
        });
      }
      if (path.includes('/api/v1/medication-schedules/confirm') && opts.method === 'POST') {
        confirmBody = JSON.parse(opts.body);
        return jsonRes({ schedule_id: 55, confirmed_times: confirmBody.confirmed_times, status: 'ACTIVE' });
      }
      if (path.includes('/api/v1/medication-schedules/55/status') && opts.method === 'PATCH') {
        statusPatchBody = JSON.parse(opts.body);
        currentSchedStatus = statusPatchBody.status;
        return jsonRes({ id: 55, status: currentSchedStatus });
      }
      if (path.includes('/api/v1/medication-schedules')) {
        return jsonRes([
          {
            id: 55,
            prescription_id: 1,
            medicine_display_name: 'Pan-40 (40 mg)',
            verified_dosage: '1 Tablet',
            meal_instruction: 'BEFORE_MEAL',
            confirmed_times: ['07:30', '21:30'],
            is_as_needed: false,
            start_date: '2026-12-23',
            end_date: '2026-12-27',
            status: currentSchedStatus,
          },
        ]);
      }
      if (path.includes('/api/v1/adherence/dashboard/1')) {
        return jsonRes({ adherence_percentage: 0, taken_doses: 0, total_eligible_doses: 0, upcoming_future_doses_excluded: 2, today_by_slot: {}, daily_trend_7d: [] });
      }
      return jsonRes([]);
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/portal/adherence']}>
          <ScheduleAndAdherencePage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Night \/ Bedtime • 9:30 PM/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/Start date for Pan-40/i)).toBeInTheDocument();
    });

    // Toggle preset 1:30 PM -> adds 13:30 cleanly in sorted order
    fireEvent.click(screen.getByRole('button', { name: /Afternoon \/ Lunch • 1:30 PM/i }));
    fireEvent.click(screen.getByRole('button', { name: /Update Times/i }));

    await waitFor(() => {
      expect(confirmBody?.confirmed_times).toEqual(['07:30', '13:30', '21:30']);
    });

    // Pause active medication schedule via backend status endpoint
    fireEvent.click(screen.getByRole('button', { name: /Pause/i }));
    await waitFor(() => {
      expect(statusPatchBody).toEqual({ status: 'PAUSED' });
    });
  });

  it('dispatches live queue call notification feedback from StaffCheckInQueuePage and displays alert banner in LayoutShell', async () => {
    // Part 1: Staff clicks Call on waiting queue token
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_admin');
    let queueRowStatus = 'WAITING';
    let patchPayload = null;

    global.fetch = vi.fn(async (url, opts = {}) => {
      const path = String(url);
      if (path.includes('/api/v1/auth/me')) {
        return jsonRes({ id: 1, email: 'admin@camppulse.demo', full_name: 'Meera Kulkarni', role: 'ADMIN' });
      }
      if (path.includes('/api/v1/queue/9') && opts.method === 'PATCH') {
        patchPayload = JSON.parse(opts.body);
        queueRowStatus = patchPayload.status;
        return jsonRes({
          id: 9,
          token_number: 'GC-001',
          status: queueRowStatus,
          notification_sent: true,
          notifications_created: 1,
        });
      }
      if (path.includes('/api/v1/queue')) {
        return jsonRes([
          {
            id: 9,
            token_number: 'GC-001',
            patient_name: 'Nikhil',
            registration_code: 'HC20260006',
            department_name: 'General Checkup',
            priority_level: 'NORMAL',
            estimated_wait_minutes: 0,
            status: queueRowStatus,
          },
        ]);
      }
      return jsonRes([]);
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <StaffCheckInQueuePage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('GC-001')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Call' }));
    await waitFor(() => {
      expect(patchPayload).toEqual({ status: 'CALLED' });
      expect(screen.getByText(/Live alert notification sent to patient portal/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Notify Again' })).toBeInTheDocument();
    });

    cleanup();

    // Part 2: Patient sees prominent live QUEUE_CALL alert banner inside LayoutShell and can acknowledge it
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_patient');
    let readMarked = false;
    global.fetch = vi.fn(async (url, opts = {}) => {
      const path = String(url);
      if (path.includes('/api/v1/auth/me')) {
        return jsonRes({ id: 7, email: 'nikhil@camppulse.demo', full_name: 'Nikhil', role: 'PATIENT', patient_profiles: [{ id: 2 }] });
      }
      if (path.includes('/api/v1/notifications/401/read') && opts.method === 'PATCH') {
        readMarked = true;
        return jsonRes({ id: 401, is_read: true });
      }
      if (path.includes('/api/v1/notifications')) {
        return jsonRes([
          {
            id: 401,
            category: 'QUEUE_CALL',
            channel: 'IN_APP',
            title: 'Your Turn Now: Token GC-001 Called',
            body: 'Nikhil, please proceed to the General Checkup consultation desk.',
            is_read: readMarked,
            status: 'SENT',
          },
        ]);
      }
      return jsonRes([]);
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/portal/patient']}>
          <LayoutShell>
            <div>Patient Workspace</div>
          </LayoutShell>
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByText('Your Turn Now: Token GC-001 Called')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Acknowledge' }));
    await waitFor(() => {
      expect(readMarked).toBe(true);
      expect(screen.queryByText('Your Turn Now: Token GC-001 Called')).not.toBeInTheDocument();
    });
  });

  it('displays newly queued patients in the doctor prescription box and submits consultation for them', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_doctor');
    let submittedBody = null;
    global.fetch = vi.fn(async (url, opts = {}) => {
      const path = String(url);
      if (path.includes('/api/v1/auth/me')) {
        return jsonRes({ id: 2, email: 'doctor@camppulse.demo', full_name: 'Dr. Mudassar', role: 'DOCTOR', patient_profiles: [] });
      }
      if (path.includes('/api/v1/patients')) {
        return jsonRes([
          { id: 1, patient_uid: 'PAT-DEMO-001', full_name: 'Ananya Sharma', mobile_number: '9800000010' },
          { id: 9, patient_uid: 'PAT-NIK99', full_name: 'Nikhil', mobile_number: '9811112299' },
        ]);
      }
      if (path.includes('/api/v1/queue')) {
        return jsonRes([
          {
            id: 10,
            camp_id: 1,
            department_name: 'General Checkup',
            token_number: 'GEN-001',
            sequence_num: 1,
            status: 'COMPLETED',
            registration_id: 1,
            patient_profile_id: 1,
            patient_name: 'Ananya Sharma',
            age: 34,
            gender: 'Female',
          },
          {
            id: 11,
            camp_id: 1,
            department_name: 'General Checkup',
            token_number: 'GC-001',
            sequence_num: 2,
            status: 'IN_CONSULTATION',
            registration_id: 4,
            patient_profile_id: 9,
            patient_name: 'Nikhil',
            age: 28,
            gender: 'Male',
            symptoms: 'Fever',
          },
        ]);
      }
      if (path.includes('/api/v1/consultations') && opts.method === 'POST') {
        submittedBody = JSON.parse(opts.body);
        return jsonRes({ consultation_id: 55, patient_name: 'Nikhil', prescription_id: 77, prescription_uid: 'RX-NIKHIL01' });
      }
      return jsonRes([]);
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <DoctorConsultationPage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Prescribing For:\s*Nikhil/i)).toBeInTheDocument();
    });

    const rxSelect = screen.getByLabelText('Select patient for prescription');
    expect(rxSelect.value).toBe('token:11');
    expect(screen.getByRole('option', { name: /GC-001 — Nikhil/i })).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Doctor Diagnosis *'), { target: { value: 'Acute Gastritis' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Consultation & Send Rx to Patient Portal/i }));

    await waitFor(() => {
      expect(submittedBody).toBeTruthy();
      expect(submittedBody.patient_profile_id).toBe(9);
      expect(submittedBody.registration_id).toBe(4);
      expect(submittedBody.queue_token_id).toBe(11);
      expect(screen.getByText(/RX-NIKHIL01/)).toBeInTheDocument();
    });
  });

  it('formats chatbot markdown responses cleanly without raw asterisks or underscores', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_patient');
    global.fetch = vi.fn(async (url, opts = {}) => {
      const path = String(url);
      if (path.includes('/api/v1/auth/me')) {
        return jsonRes({
          id: 6,
          email: 'patient@camppulse.demo',
          full_name: 'Nikhil',
          role: 'PATIENT',
          patient_profiles: [{ id: 1, full_name: 'Nikhil' }],
        });
      }
      if (path.includes('/api/v1/medicines/lookup')) {
        return jsonRes({ medicines: [] });
      }
      if (path.includes('/api/v1/medicines/assistant') && opts.method === 'POST') {
        return jsonRes({
          answer: [
            '**Pan-40 (Pantoprazole Sodium, 40 mg)** — *Proton Pump Inhibitor (Antacid)*',
            '• **General uses:** Relieves acid reflux and gastritis.',
            '• **Storage:** Store at room temperature.',
            '_Note: General reference only._ (Source: RxNorm CUI 40790)',
          ].join('\n'),
          safety_escalated: false,
        });
      }
      return jsonRes([]);
    });

    const { container } = render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/portal/medicines']}>
          <MedicinesAndAssistantPage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('AI Medicine Support Assistant')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText('Ask about your verified medicines...'), {
      target: { value: 'What is Pan-40 generally used for?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send medicine question' }));

    await waitFor(() => {
      expect(screen.getByText('Pan-40 (Pantoprazole Sodium, 40 mg)')).toBeInTheDocument();
      expect(screen.getByText('General uses:')).toBeInTheDocument();
      expect(screen.getByText('Relieves acid reflux and gastritis.')).toBeInTheDocument();
    });

    expect(container.textContent).not.toContain('**Pan-40');
    expect(container.textContent).not.toContain('**General uses:**');
    expect(container.textContent).not.toContain('_Note:');
  });

  it('shows 0% adherence when 0 of 0 eligible doses exist rather than 100%', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_patient');
    mockApiFetch({
      '/api/v1/registrations': [],
      '/api/v1/prescriptions': [],
      '/api/v1/follow-ups': [],
      '/api/v1/adherence/dashboard/1': { adherence_percentage: 0, taken_doses: 0, total_eligible_doses: 0, today_by_slot: {} },
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <PatientHomePage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('0%')).toBeInTheDocument();
      expect(screen.getByText('0 of 0 eligible doses')).toBeInTheDocument();
    });
    expect(screen.queryByText('100%')).not.toBeInTheDocument();
  });

  it('redirects doctor from Start Consult in queue directly to prescription page pre-selected for that patient', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_doctor');
    let patchStatus = null;
    global.fetch = vi.fn(async (url, opts = {}) => {
      const path = String(url);
      if (path.includes('/api/v1/auth/me')) {
        return jsonRes({ id: 2, email: 'doctor@camppulse.demo', full_name: 'Dr. Mudassar', role: 'DOCTOR', patient_profiles: [] });
      }
      if (path.includes('/api/v1/queue/22') && opts.method === 'PATCH') {
        patchStatus = JSON.parse(opts.body).status;
        return jsonRes({ id: 22, status: patchStatus, notification_sent: false });
      }
      if (path.includes('/api/v1/queue')) {
        return jsonRes([
          {
            id: 21,
            camp_id: 1,
            department_name: 'General Checkup',
            token_number: 'GC-001',
            sequence_num: 1,
            status: 'WAITING',
            estimated_wait_minutes: 0,
            registration_id: 1,
            registration_code: 'HC20260001',
            patient_profile_id: 1,
            patient_name: 'Ananya Sharma',
            age: 34,
            gender: 'Female',
          },
          {
            id: 22,
            camp_id: 1,
            department_name: 'General Checkup',
            token_number: 'GC-002',
            sequence_num: 2,
            status: patchStatus || 'WAITING',
            estimated_wait_minutes: 8,
            registration_id: 4,
            registration_code: 'HC20260006',
            patient_profile_id: 4,
            patient_name: 'Nikhil',
            age: 28,
            gender: 'Male',
          },
        ]);
      }
      if (path.includes('/api/v1/patients')) {
        return jsonRes([
          { id: 1, patient_uid: 'PAT-DEMO-001', full_name: 'Ananya Sharma', mobile_number: '9800000010' },
          { id: 4, patient_uid: 'PAT-NIK04', full_name: 'Nikhil', mobile_number: '9800000099' },
        ]);
      }
      return jsonRes([]);
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/portal/queue']}>
          <Routes>
            <Route path="/portal/queue" element={<StaffCheckInQueuePage />} />
            <Route path="/portal/doctor" element={<DoctorConsultationPage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('GC-002')).toBeInTheDocument();
    });

    const consultButtons = screen.getAllByRole('button', { name: 'Start Consult' });
    fireEvent.click(consultButtons[1]);

    await waitFor(() => {
      expect(patchStatus).toBe('IN_CONSULTATION');
      expect(screen.getByText(/Prescribing For:\s*Nikhil/i)).toBeInTheDocument();
    });
    expect(screen.getByLabelText('Select patient for prescription').value).toBe('token:22');
  });

  it('renders redesigned Doctor Clinical Desk with KPI strip, queue filters, history toggle, and quick formulary chips', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_doctor');
    global.fetch = vi.fn(async (url) => {
      const path = String(url);
      if (path.includes('/api/v1/auth/me')) {
        return jsonRes({ id: 2, email: 'doctor@camppulse.demo', full_name: 'Dr. Mudassar', role: 'DOCTOR', patient_profiles: [] });
      }
      if (path.includes('/api/v1/medicines/lookup')) {
        return jsonRes({
          medicines: [
            { id: 1, brand_name: 'Dolo-650', generic_name: 'Paracetamol', strength: '650 mg' },
          ],
        });
      }
      if (path.includes('/api/v1/patients/9')) {
        return jsonRes({
          id: 9,
          full_name: 'Nikhil',
          allergies: 'Sulfa drugs',
          consultations: [
            { id: 70, diagnosis: 'Seasonal Coryza', clinical_notes: 'Hydration advised', created_at: '2026-12-20T10:00:00Z' },
          ],
        });
      }
      if (path.includes('/api/v1/patients')) {
        return jsonRes([
          { id: 9, patient_uid: 'PAT-NIK99', full_name: 'Nikhil', mobile_number: '9811112299', age: 28, gender: 'Male' },
        ]);
      }
      if (path.includes('/api/v1/queue')) {
        return jsonRes([
          {
            id: 11,
            camp_id: 1,
            department_name: 'General Checkup',
            token_number: 'GC-001',
            sequence_num: 1,
            status: 'WAITING',
            registration_id: 4,
            patient_profile_id: 9,
            patient_name: 'Nikhil',
            age: 28,
            gender: 'Male',
            symptoms: 'Mild fever',
          },
        ]);
      }
      return jsonRes([]);
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <DoctorConsultationPage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Doctor Clinical Desk & Digital Prescription')).toBeInTheDocument();
      expect(screen.getByText('Waiting / Called')).toBeInTheDocument();
      expect(screen.getByText(/Sulfa drugs/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /\+ Dolo-650 650 mg/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Visit History \(1\)/i }));
    await waitFor(() => {
      expect(screen.getByText('Seasonal Coryza')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /\+ Dolo-650 650 mg/i }));
    expect(screen.getByDisplayValue('Dolo-650')).toBeInTheDocument();
  });

  it('merges Admin AI Camp Copilot into the bottom-right FloatingAssistant without duplicating chat on Analytics page', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_admin');
    let askedQuestion = null;
    global.fetch = vi.fn(async (url, opts = {}) => {
      const path = String(url);
      if (path.includes('/api/v1/auth/me')) {
        return jsonRes({ id: 1, email: 'admin@camppulse.demo', full_name: 'Meera Kulkarni', role: 'ADMIN' });
      }
      if (path.includes('/api/v1/analytics/overview')) {
        return jsonRes({
          summary: {
            date: '2026-12-23',
            total_camps: 3,
            total_registrations: 5,
            total_checked_in: 3,
            waiting_queue_count: 1,
            completed_consultations: 2,
            rpa_total_jobs: 5,
            rpa_completed_jobs: 5,
            rpa_failed_jobs: 0,
            camp_breakdown: [],
          },
          service_distribution: [],
          age_distribution: [],
          prescription_stats: { total: 2, verified: 2 },
          global_adherence_pct: 80,
        });
      }
      if (path.includes('/api/v1/portal-assistant/ask') && opts.method === 'POST') {
        askedQuestion = JSON.parse(opts.body).question;
        return jsonRes({
          role: 'ADMIN',
          answer: 'Today (2026-12-23), there are 3 new registrations recorded.',
          safety_escalated: false,
        });
      }
      return jsonRes([]);
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <LayoutShell>
            <AnalyticsAndCopilotPage />
          </LayoutShell>
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Ask AI Camp Copilot' })).toBeInTheDocument();
    });
    // No duplicate inline chat input rendered on Analytics page
    expect(screen.queryByPlaceholderText(/Ask CampPulse Copilot/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ask AI Camp Copilot' }));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'CampPulse Portal Assistant' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'How many patients registered today?' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'How many RPA jobs failed?' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'How many patients registered today?' }));
    await waitFor(() => {
      expect(askedQuestion).toBe('How many patients registered today?');
      expect(screen.getByText(/3 new registrations recorded/i)).toBeInTheDocument();
    });
  });

  it('formats notifications cleanly without raw enums and supports Mark all read', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_patient');
    let markAllCalled = false;
    global.fetch = vi.fn(async (url, opts = {}) => {
      const path = String(url);
      if (path.includes('/api/v1/auth/me')) {
        return jsonRes({ id: 6, email: 'patient@camppulse.demo', full_name: 'Nikhil', role: 'PATIENT', patient_profiles: [{ id: 1 }] });
      }
      if (path.includes('/api/v1/notifications/read-all') && opts.method === 'PATCH') {
        markAllCalled = true;
        return jsonRes({ updated: 1, all_read: true });
      }
      if (path.includes('/api/v1/notifications')) {
        return jsonRes([
          {
            id: 901,
            category: 'MEDICATION_REMINDER',
            channel: 'IN_APP',
            status: 'SENT',
            title: 'Time for Pan-40 (Pantoprazole) (40 mg)',
            body: 'Scheduled dose: 1 Tablet (BEFORE_MEAL) at 07:30. Tap to mark Taken, Snooze, or Missed.',
            is_read: markAllCalled,
            created_at: '2026-12-23T07:30:00Z',
          },
        ]);
      }
      return jsonRes([]);
    });

    const { container } = render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/portal/patient']}>
          <LayoutShell>
            <div>Body Content</div>
          </LayoutShell>
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Notifications panel' })).toBeInTheDocument();
      expect(screen.getByText(/Scheduled dose: 1 Tablet \(Before Meal\) at 7:30 AM\./)).toBeInTheDocument();
      expect(screen.getByText('Dose Reminder')).toBeInTheDocument();
      expect(screen.getByText('In-App Alert')).toBeInTheDocument();
    });
    expect(container.textContent).not.toContain('BEFORE_MEAL');
    expect(container.textContent).not.toContain('IN_APP');

    fireEvent.click(screen.getByRole('button', { name: 'Mark all read' }));
    await waitFor(() => {
      expect(markAllCalled).toBe(true);
    });
  });

  it('allows Admins to configure SMTP settings and send a test email from UsersAndAuditPage', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_admin');
    let savedSmtpPayload = null;
    let testedRecipient = null;
    global.fetch = vi.fn(async (url, opts = {}) => {
      const path = String(url);
      if (path.includes('/api/v1/auth/me')) {
        return jsonRes({ id: 1, email: 'admin@camppulse.demo', full_name: 'Meera Kulkarni', role: 'ADMIN' });
      }
      if (path.includes('/api/v1/settings/providers')) {
        return jsonRes({ groq_llm_configured: true, gemini_vision_configured: false, smtp_email_configured: false, uipath: { uipath_robot_available: true } });
      }
      if (path.includes('/api/v1/settings/smtp/test') && opts.method === 'POST') {
        testedRecipient = JSON.parse(opts.body).recipient_email;
        return jsonRes({ sent: true, recipient: testedRecipient, detail: 'Submitted to SMTP server smtp.gmail.com:587' });
      }
      if (path.includes('/api/v1/settings/smtp') && opts.method === 'PUT') {
        savedSmtpPayload = JSON.parse(opts.body);
        return jsonRes({ ...savedSmtpPayload, has_password: true, configured: true, source: 'ADMIN_SETTINGS' });
      }
      if (path.includes('/api/v1/settings/smtp')) {
        return jsonRes({ enabled: true, host: '', port: 587, security: 'STARTTLS', username: '', has_password: false, from_email: '', from_name: 'CampPulse AI', configured: false, source: 'UNCONFIGURED' });
      }
      return jsonRes([]);
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <UsersAndAuditPage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('SMTP Email Server Configuration')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText('smtp.gmail.com'), { target: { value: 'smtp.gmail.com' } });
    fireEvent.change(screen.getByPlaceholderText('your-account@gmail.com'), { target: { value: 'camp@gmail.com' } });
    fireEvent.change(screen.getByPlaceholderText('Enter app password'), { target: { value: 'abcd efgh ijkl mnop' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save SMTP Settings' }));

    await waitFor(() => {
      expect(savedSmtpPayload?.host).toBe('smtp.gmail.com');
      expect(savedSmtpPayload?.username).toBe('camp@gmail.com');
      expect(screen.getByText(/SMTP settings saved cleanly/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText('Test recipient email...'), { target: { value: 'verify@example.org' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send Test Email' }));

    await waitFor(() => {
      expect(testedRecipient).toBe('verify@example.org');
      expect(screen.getByText(/Test email dispatched to verify@example.org/i)).toBeInTheDocument();
    });
  });

  it('allows Admins to create a specialist doctor account from UsersAndAuditPage', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_admin');
    let doctorPayload = null;
    global.fetch = vi.fn(async (url, opts = {}) => {
      const path = String(url);
      if (path.includes('/api/v1/auth/me')) {
        return jsonRes({ id: 1, email: 'admin@camppulse.demo', full_name: 'Meera Kulkarni', role: 'ADMIN' });
      }
      if (path.includes('/api/v1/users/doctors') && opts.method === 'POST') {
        doctorPayload = JSON.parse(opts.body);
        return jsonRes({
          id: 55,
          email: doctorPayload.email,
          full_name: doctorPayload.full_name,
          phone: doctorPayload.phone,
          role: 'DOCTOR',
          specialty: doctorPayload.specialty,
          assigned_camp_ids: [1],
          is_active: true,
        });
      }
      if (path.includes('/api/v1/camps')) {
        return jsonRes({ items: [{ id: 1, name: 'Neoria Eye & BP Camp', camp_date: '2026-12-24' }] });
      }
      if (path.includes('/api/v1/settings/smtp')) {
        return jsonRes({ enabled: false, port: 587, security: 'STARTTLS' });
      }
      return jsonRes([]);
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <UsersAndAuditPage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Create Specialist Doctor Account')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText('Dr. Priya Sharma'), { target: { value: 'Dr. Kavita Vision' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ophthalmology / Eye Care' }));
    fireEvent.change(screen.getByPlaceholderText('doctor@camppulse.org'), { target: { value: 'kavita@camppulse.org' } });
    fireEvent.change(screen.getByPlaceholderText('9811223344'), { target: { value: '9876500112' } });
    fireEvent.change(screen.getByPlaceholderText('Set doctor login password'), { target: { value: 'SecretPass123' } });
    fireEvent.change(screen.getByLabelText('Assign to Health Camp'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Doctor Account' }));

    await waitFor(() => {
      expect(doctorPayload).toEqual({
        full_name: 'Dr. Kavita Vision',
        email: 'kavita@camppulse.org',
        phone: '9876500112',
        password: 'SecretPass123',
        specialty: 'Ophthalmology / Eye Care',
        camp_id: 1,
      });
      expect(screen.getByText(/Created specialist doctor account Dr. Kavita Vision/i)).toBeInTheDocument();
    });
  });

  it('lists all camps and registered patients on StaffCheckInQueuePage and checks patient in to matched specialist', async () => {
    sessionStorage.setItem('camppulse_access_token', 'fake_jwt_admin');
    let checkInPayload = null;
    global.fetch = vi.fn(async (url, opts = {}) => {
      const path = String(url);
      if (path.includes('/api/v1/auth/me')) {
        return jsonRes({ id: 1, email: 'admin@camppulse.demo', full_name: 'Meera Kulkarni', role: 'ADMIN' });
      }
      if (path.includes('/api/v1/camps')) {
        return jsonRes({
          items: [
            { id: 1, name: 'Neoria Screening Camp', location: 'Neoria Hall', camp_date: '2026-12-24', status: 'REGISTRATION_OPEN' },
            { id: 2, name: 'Lucknow Eye Camp', location: 'Gomti Nagar', camp_date: '2026-12-25', status: 'REGISTRATION_OPEN' },
          ],
        });
      }
      if (path.includes('/api/v1/doctors')) {
        return jsonRes([
          { id: 20, full_name: 'Dr. Aarav General', specialty: 'General Medicine', assigned_camp_ids: [1, 2] },
          { id: 21, full_name: 'Dr. Priya Eye', specialty: 'Ophthalmology / Eye Care', assigned_camp_ids: [2] },
        ]);
      }
      if (path.includes('/api/v1/registrations')) {
        return jsonRes([
          {
            id: 101,
            request_id: 'req_g',
            registration_code: 'HC2026GEN',
            camp_id: 1,
            camp_name: 'Neoria Screening Camp',
            full_name: 'Ramesh General',
            age: 40,
            gender: 'Male',
            mobile_number: '9800001001',
            health_service: 'General Checkup',
            symptoms: 'Fever',
            status: 'REGISTERED',
            recommended_doctor: { id: 20, full_name: 'Dr. Aarav General', specialty: 'General Medicine' },
          },
          {
            id: 102,
            request_id: 'req_eye',
            registration_code: 'HC2026EYE',
            camp_id: 2,
            camp_name: 'Lucknow Eye Camp',
            full_name: 'Sita Eye',
            age: 55,
            gender: 'Female',
            mobile_number: '9800001002',
            health_service: 'Eye Checkup',
            symptoms: 'Blurred vision',
            status: 'REGISTERED',
            recommended_doctor: { id: 21, full_name: 'Dr. Priya Eye', specialty: 'Ophthalmology / Eye Care' },
          },
        ]);
      }
      if (path.includes('/api/v1/check-ins/scan') && opts.method === 'POST') {
        checkInPayload = JSON.parse(opts.body);
        return jsonRes({
          status: 'CHECKED_IN',
          registration_code: 'HC2026EYE',
          patient_name: 'Sita Eye',
          department: 'Eye Checkup',
          token_number: 'EYE-001',
          assigned_doctor_id: 21,
          assigned_doctor_name: 'Dr. Priya Eye',
          assigned_doctor_specialty: 'Ophthalmology / Eye Care',
        });
      }
      return jsonRes([]);
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <StaffCheckInQueuePage />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('All Health Camps (2)')).toBeInTheDocument();
      expect(screen.getByText('Ramesh General')).toBeInTheDocument();
      expect(screen.getByText('Sita Eye')).toBeInTheDocument();
    });

    // Click Lucknow Eye Camp card -> scopes patient roster to Sita Eye
    fireEvent.click(screen.getByRole('button', { name: /Lucknow Eye Camp/i }));
    await waitFor(() => {
      expect(screen.getByText('Registered Patients — Lucknow Eye Camp')).toBeInTheDocument();
      expect(screen.queryByText('Ramesh General')).not.toBeInTheDocument();
      expect(screen.getByText('Sita Eye')).toBeInTheDocument();
    });

    // Recommended specialist Dr. Priya Eye is pre-selected; click Check In to Specialist
    const docSelect = screen.getByLabelText('Specialist for Sita Eye');
    expect(docSelect.value).toBe('21');
    fireEvent.click(screen.getByRole('button', { name: 'Check In to Specialist' }));

    await waitFor(() => {
      expect(checkInPayload).toEqual({
        registration_code: 'HC2026EYE',
        camp_id: 2,
        doctor_id: 21,
      });
      expect(screen.getByText(/Assigned Token EYE-001 \(Eye Checkup\) • Dr. Priya Eye/i)).toBeInTheDocument();
    });
  });
});
