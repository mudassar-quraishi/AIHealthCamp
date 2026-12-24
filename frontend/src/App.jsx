import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import LayoutShell from './components/LayoutShell';
import LandingPage from './pages/LandingPage';
import AuthPage from './pages/AuthPage';
import ClassicRegistrationWrapper from './pages/ClassicRegistrationWrapper';
import {
  CampsFinderPage,
  FollowUpsPage,
  MedicinesAndAssistantPage,
  PatientHomePage,
  PatientPassesPage,
  PrescriptionUploadAndVaultPage,
  ScheduleAndAdherencePage,
} from './pages/PatientPortalPages';
import {
  DoctorConsultationPage,
  StaffCheckInQueuePage,
} from './pages/ClinicianAndOpsPages';
import {
  AnalyticsAndCopilotPage,
  CampsAdminPage,
  RpaMissionControlPage,
  UsersAndAuditPage,
} from './pages/AdminAndRpaPages';

function ProtectedRoute({ children, roles }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm font-medium text-slate-600">
        Verifying CampPulse AI session...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }
  return <LayoutShell>{children}</LayoutShell>;
}

function PatientOnlyRegistrationRoute({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm font-medium text-slate-600">
        Verifying CampPulse AI session...
      </div>
    );
  }
  if (!user || user.role !== 'PATIENT') {
    const nextTarget = `${location.pathname}${location.search || ''}`;
    const qs = new URLSearchParams({ next: nextTarget, requirePatient: '1' });
    return <Navigate to={`/login?${qs.toString()}`} replace />;
  }
  return <LayoutShell>{children}</LayoutShell>;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Public Routes */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<AuthPage />} />
          <Route path="/register" element={<PatientOnlyRegistrationRoute><ClassicRegistrationWrapper /></PatientOnlyRegistrationRoute>} />

          {/* Patient Portal */}
          <Route path="/portal/patient" element={<ProtectedRoute><PatientHomePage /></ProtectedRoute>} />
          <Route path="/portal/camps" element={<ProtectedRoute><CampsFinderPage /></ProtectedRoute>} />
          <Route path="/portal/passes" element={<ProtectedRoute><PatientPassesPage /></ProtectedRoute>} />
          <Route path="/portal/prescriptions" element={<ProtectedRoute><PrescriptionUploadAndVaultPage /></ProtectedRoute>} />
          <Route path="/portal/medicines" element={<ProtectedRoute><MedicinesAndAssistantPage /></ProtectedRoute>} />
          <Route path="/portal/adherence" element={<ProtectedRoute><ScheduleAndAdherencePage /></ProtectedRoute>} />
          <Route path="/portal/follow-ups" element={<ProtectedRoute><FollowUpsPage /></ProtectedRoute>} />
          <Route path="/portal/family" element={<Navigate to="/portal/follow-ups" replace />} />

          {/* Clinician & Check-In Queue */}
          <Route path="/portal/queue" element={<ProtectedRoute roles={['ADMIN', 'DOCTOR']}><StaffCheckInQueuePage /></ProtectedRoute>} />
          <Route path="/portal/doctor" element={<ProtectedRoute roles={['DOCTOR']}><DoctorConsultationPage /></ProtectedRoute>} />

          {/* Admin, Analytics & RPA Mission Control */}
          <Route path="/portal/camps-admin" element={<ProtectedRoute roles={['ADMIN']}><CampsAdminPage /></ProtectedRoute>} />
          <Route path="/portal/rpa" element={<ProtectedRoute roles={['ADMIN']}><RpaMissionControlPage /></ProtectedRoute>} />
          <Route path="/portal/analytics" element={<ProtectedRoute roles={['ADMIN', 'DOCTOR']}><AnalyticsAndCopilotPage /></ProtectedRoute>} />
          <Route path="/portal/admin-users" element={<ProtectedRoute roles={['ADMIN']}><UsersAndAuditPage /></ProtectedRoute>} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
