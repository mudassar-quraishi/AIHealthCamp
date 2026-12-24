import React from 'react';
import { useAuth } from '../context/AuthContext';

const STATUS_STYLES = {
  // Camp statuses
  REGISTRATION_OPEN: { label: 'Registration Open', labelHi: 'पंजीकरण खुला है', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  UPCOMING: { label: 'Upcoming', labelHi: 'आगामी', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  IN_PROGRESS: { label: 'In Progress', labelHi: 'जारी है', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  REGISTRATION_CLOSED: { label: 'Registration Closed', labelHi: 'पंजीकरण बंद', cls: 'bg-slate-100 text-slate-700 border-slate-300' },
  DRAFT: { label: 'Draft', labelHi: 'ड्राफ्ट', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  CANCELLED: { label: 'Cancelled', labelHi: 'रद्द', cls: 'bg-rose-50 text-rose-700 border-rose-200' },

  // Patient / Queue / Registration
  REGISTERED: { label: 'Registered', labelHi: 'पंजीकृत', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  CHECKED_IN: { label: 'Checked In', labelHi: 'चेक-इन पूर्ण', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  WAITING: { label: 'Waiting', labelHi: 'प्रतीक्षारत', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  CALLED: { label: 'Called', labelHi: 'बुलाया गया', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  IN_CONSULTATION: { label: 'In Consultation', labelHi: 'परामर्श जारी', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  CONSULTATION_COMPLETED: { label: 'Consultation Done', labelHi: 'परामर्श पूर्ण', cls: 'bg-slate-100 text-slate-700 border-slate-300' },
  PHARMACY_PENDING: { label: 'Pharmacy Pending', labelHi: 'दवा लंबित', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  PENDING_RPA: { label: 'Submitting', labelHi: 'सबमिट हो रहा है', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  RPA_PROCESSING: { label: 'Processing', labelHi: 'प्रोसेसिंग जारी', cls: 'bg-blue-50 text-blue-700 border-blue-200' },

  // Prescriptions & Schedules & Doses
  DOCTOR_DIGITAL: { label: 'Doctor Prescribed', labelHi: 'डॉक्टर द्वारा लिखित', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  VERIFIED: { label: 'Doctor Verified', labelHi: 'डॉक्टर द्वारा सत्यापित', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  SCHEDULE_ACTIVE: { label: 'Reminders Active', labelHi: 'रिमाइंडर सक्रिय', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  SCHEDULE_PENDING: { label: 'Ready to Schedule', labelHi: 'समय सेट करने हेतु तैयार', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  EXTRACTION_COMPLETED: { label: 'Parsed', labelHi: 'विश्लेषित', cls: 'bg-slate-100 text-slate-700 border-slate-300' },
  VERIFICATION_REQUIRED: { label: 'Review Recommended', labelHi: 'समीक्षा अनुशंसित', cls: 'bg-amber-50 text-amber-800 border-amber-300' },
  UPLOADED: { label: 'Uploaded', labelHi: 'अपलोड किया गया', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  ACTIVE: { label: 'Active', labelHi: 'सक्रिय', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  PAUSED: { label: 'Paused', labelHi: 'रोका गया', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  TAKEN: { label: 'Taken', labelHi: 'ली गई', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  SNOOZED: { label: 'Snoozed', labelHi: 'स्नूज़ की गई', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  REMINDED: { label: 'Reminded', labelHi: 'याद दिलाया गया', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  MISSED: { label: 'Missed', labelHi: 'छूटी हुई', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  PENDING: { label: 'Pending', labelHi: 'लंबित', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  REJECTED: { label: 'Rejected', labelHi: 'अस्वीकृत', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  SCHEDULED: { label: 'Scheduled', labelHi: 'निर्धारित', cls: 'bg-blue-50 text-blue-700 border-blue-200' },

  // Roles
  SELF: { label: 'Self', labelHi: 'स्वयं', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  ADMIN: { label: 'Admin', labelHi: 'प्रशासक', cls: 'bg-slate-100 text-slate-700 border-slate-300' },
  DOCTOR: { label: 'Doctor', labelHi: 'डॉक्टर', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  PATIENT: { label: 'Patient', labelHi: 'मरीज़', cls: 'bg-blue-50 text-blue-700 border-blue-200' },

  // RPA / Exceptions / General
  COMPLETED: { label: 'Completed', labelHi: 'पूर्ण', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  ONLINE: { label: 'Online', labelHi: 'ऑनलाइन', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  RESOLVED: { label: 'Resolved', labelHi: 'हल किया गया', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  OFFLINE: { label: 'Offline', labelHi: 'ऑफ़लाइन', cls: 'bg-slate-100 text-slate-600 border-slate-300' },
  OPEN: { label: 'Open', labelHi: 'खुला', cls: 'bg-amber-50 text-amber-800 border-amber-300' },
  QUEUED: { label: 'Queued', labelHi: 'कतार में', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  CLAIMED: { label: 'Claimed', labelHi: 'प्राप्त', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  RUNNING: { label: 'Running', labelHi: 'चालू', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  PROCESSING: { label: 'Processing', labelHi: 'प्रोसेसिंग', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  RETRYING: { label: 'Retrying', labelHi: 'पुनः प्रयास', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  REVIEW_REQUIRED: { label: 'Review Required', labelHi: 'समीक्षा आवश्यक', cls: 'bg-amber-50 text-amber-800 border-amber-300' },
  FAILED: { label: 'Failed', labelHi: 'असफल', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
};

const MEAL_LABELS = {
  BEFORE_MEAL: { en: 'Before Meal', hi: 'भोजन से पहले' },
  AFTER_MEAL: { en: 'After Meal', hi: 'भोजन के बाद' },
  WITH_MEAL: { en: 'With Meal', hi: 'भोजन के साथ' },
  AT_BEDTIME: { en: 'At Bedtime', hi: 'सोते समय' },
  BEDTIME: { en: 'At Bedtime', hi: 'सोते समय' },
  ANY: { en: 'Anytime', hi: 'किसी भी समय' },
  ANYTIME: { en: 'Anytime', hi: 'किसी भी समय' },
};

const SLOT_LABELS = {
  MORNING: { en: 'Morning', hi: 'सुबह' },
  AFTERNOON: { en: 'Afternoon', hi: 'दोपहर' },
  EVENING: { en: 'Evening', hi: 'शाम' },
  NIGHT: { en: 'Night', hi: 'रात्रि' },
};

export function formatStatusLabel(raw, lang = 'en') {
  const key = String(raw || '').trim().toUpperCase();
  if (!key) return '';
  if (STATUS_STYLES[key]) {
    return lang === 'hi' && STATUS_STYLES[key].labelHi ? STATUS_STYLES[key].labelHi : STATUS_STYLES[key].label;
  }
  return key
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatMealInstruction(raw, lang = 'en') {
  const key = String(raw || '').trim().toUpperCase();
  if (!key) return lang === 'hi' ? 'निर्देशानुसार' : 'As directed';
  if (MEAL_LABELS[key]) return lang === 'hi' ? MEAL_LABELS[key].hi : MEAL_LABELS[key].en;
  return formatStatusLabel(key, lang);
}

export function formatSlotLabel(raw, lang = 'en') {
  const key = String(raw || '').trim().toUpperCase();
  if (SLOT_LABELS[key]) return lang === 'hi' ? SLOT_LABELS[key].hi : SLOT_LABELS[key].en;
  return formatStatusLabel(key, lang);
}

export function formatReportedSource(raw, lang = 'en') {
  const key = String(raw || '').trim().toUpperCase();
  if (key === 'PATIENT_REPORTED') return lang === 'hi' ? 'स्व-दर्ज' : 'Self-logged';
  if (key === 'CLINICIAN_VERIFIED') return lang === 'hi' ? 'डॉक्टर-सत्यापित' : 'Doctor-verified';
  return formatStatusLabel(raw, lang);
}

export function formatRxDisplayUid(uid) {
  return String(uid || '').replace(/-DEMO-/gi, '-');
}

export default function StatusBadge({ status, value, language: propLang }) {
  const auth = useAuth();
  const lang = propLang || auth?.language || 'en';
  const raw = status || value || '';
  const key = String(raw).trim().toUpperCase();
  const styleCfg = STATUS_STYLES[key];
  const label = styleCfg
    ? lang === 'hi' && styleCfg.labelHi
      ? styleCfg.labelHi
      : styleCfg.label
    : formatStatusLabel(raw, lang);
  const cls = styleCfg?.cls || 'bg-slate-100 text-slate-600 border-slate-200';
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-semibold whitespace-nowrap ${cls}`}>
      {label}
    </span>
  );
}
