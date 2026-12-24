import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle, BellRing, Calendar, Check, Clock, Download, Eye, FileText,
  GitCompare, HeartPulse, Pause, Pill, Play, QrCode, RefreshCw, Send, ShieldAlert,
  Sparkles, Trash2, Upload, UploadCloud, Volume2, X
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch, downloadProtectedFile } from '../services/api';
import FormattedChatText from '../components/FormattedChatText';
import MedicineTimePicker, { format12Hour, normalizeTimesArray } from '../components/MedicineTimePicker';
import StatusBadge, {
  formatMealInstruction,
  formatReportedSource,
  formatRxDisplayUid,
  formatSlotLabel,
} from '../components/StatusBadge';

function suggestTimesFromMed(med) {
  if (!med || med.is_prn) return '';
  const code = (med.frequency_abbreviation || '').toUpperCase();
  const meal = (med.meal_instruction || '').toUpperCase();
  if (code === 'BD' || code === 'BID') return '08:00, 20:00';
  if (code === 'TDS' || code === 'TID') return '08:00, 14:00, 20:00';
  if (code === 'QID') return '06:00, 12:00, 18:00, 22:00';
  if (code === 'HS') return '22:00';
  const freq = (med.frequency || '').toLowerCase();
  if (freq.includes('twice') || freq.includes('2')) return '08:00, 20:00';
  if (freq.includes('three') || freq.includes('thrice') || freq.includes('3')) return '08:00, 14:00, 20:00';
  if (freq.includes('four') || freq.includes('4')) return '06:00, 12:00, 18:00, 22:00';
  if (freq.includes('bed') || freq.includes('night')) return '22:00';
  return meal === 'BEFORE_MEAL' ? '07:30' : '08:00';
}

// ============================================================================
// 1. Patient Home & Passes & Camps Discovery
// ============================================================================

export function PatientHomePage() {
  const { user, language } = useAuth();
  const isHi = language === 'hi';
  const profileId = user?.patient_profiles?.[0]?.id;
  const [adherence, setAdherence] = useState(null);
  const [regs, setRegs] = useState([]);
  const [rxs, setRxs] = useState([]);
  const [followUps, setFollowUps] = useState([]);
  const [todayQueue, setTodayQueue] = useState([]);

  useEffect(() => {
    if (profileId) {
      apiFetch(`/api/v1/adherence/dashboard/${profileId}`).then(setAdherence).catch(() => {});
    }
    apiFetch('/api/v1/registrations').then((rows) => setRegs(Array.isArray(rows) ? rows : [])).catch(() => {});
    const rxPath = isHi ? '/api/v1/prescriptions?language=hi' : '/api/v1/prescriptions';
    apiFetch(rxPath).then((rows) => setRxs(Array.isArray(rows) ? rows : [])).catch(() => {});
    apiFetch('/api/v1/follow-ups').then((rows) => setFollowUps(Array.isArray(rows) ? rows : [])).catch(() => {});
    const loadPos = () => apiFetch('/api/v1/queue/my-position').then((rows) => setTodayQueue(Array.isArray(rows) ? rows : [])).catch(() => {});
    loadPos();
    const t = setInterval(loadPos, 8000);
    return () => clearInterval(t);
  }, [profileId, language]);

  const unscheduledRxs = rxs.filter((r) => (r.medicines || []).length > 0 && !r.has_active_schedule && !['REJECTED', 'FAILED'].includes(r.status));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#0B1F33] dark:text-white">
            {isHi ? `वापसी पर स्वागत है, ${user?.full_name}` : `Welcome back, ${user?.full_name}`}
          </h1>
          <p className="text-xs text-slate-500">
            {isHi
              ? 'आपका निरंतर देखभाल कार्यक्षेत्र: हेल्थ पास, डॉक्टर व अपलोड किए गए पर्चे, उपयोग चेतावनियाँ और खुराक अनुस्मारक।'
              : 'Your continuous care workspace: passes, doctor & uploaded prescriptions, usage warnings, and dose reminders.'}
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/register" className="px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" /> {isHi ? 'नया शिविर पंजीकरण' : 'New Camp Intake'}
          </Link>
          <Link to="/portal/prescriptions" className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold flex items-center gap-1.5">
            <Upload className="w-3.5 h-3.5" /> {isHi ? 'पर्चा अपलोड करें' : 'Upload Rx'}
          </Link>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {isHi ? 'दवा पालन दर (30 दिन)' : 'Adherence Rate (30d)'}
            </span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/60 dark:border-emerald-800 flex items-center justify-center text-emerald-700 dark:text-emerald-300">
              <HeartPulse className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {adherence?.total_eligible_doses === 0 ? 0 : (adherence?.adherence_percentage ?? 0)}%
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {isHi
              ? `${adherence?.total_eligible_doses ?? 0} पात्र खुराकों में से ${adherence?.taken_doses ?? 0} ली गईं`
              : `${adherence?.taken_doses ?? 0} of ${adherence?.total_eligible_doses ?? 0} eligible doses`}
          </span>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {isHi ? 'शिविर पंजीकरण' : 'Camp Registrations'}
            </span>
            <div className="w-8 h-8 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200/60 dark:border-sky-800 flex items-center justify-center text-sky-700 dark:text-sky-300">
              <QrCode className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-bold text-[#0B1F33] dark:text-white tabular-nums">{regs.length}</div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {isHi ? 'सक्रिय व पिछले हेल्थ पास' : 'Active & historical passes'}
          </span>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {isHi ? 'वॉल्ट में पर्चे' : 'Prescriptions in Vault'}
            </span>
            <div className="w-8 h-8 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/60 dark:border-teal-800 flex items-center justify-center text-teal-700 dark:text-teal-300">
              <FileText className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-bold text-[#0B1F33] dark:text-white tabular-nums">{rxs.length}</div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {isHi
              ? `${rxs.filter((r) => r.source_type === 'DOCTOR_DIGITAL').length} डॉक्टर द्वारा • ${rxs.filter((r) => r.source_type !== 'DOCTOR_DIGITAL').length} अपलोड किए गए`
              : `${rxs.filter((r) => r.source_type === 'DOCTOR_DIGITAL').length} doctor-prescribed • ${rxs.filter((r) => r.source_type !== 'DOCTOR_DIGITAL').length} uploaded`}
          </span>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {isHi ? 'डॉक्टर फॉलो-अप' : 'Doctor Follow-ups'}
            </span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/60 dark:border-indigo-800 flex items-center justify-center text-indigo-700 dark:text-indigo-300">
              <Calendar className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-bold text-[#0B1F33] dark:text-white tabular-nums">{followUps.length}</div>
          <Link to="/portal/follow-ups" className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold hover:underline">
            {isHi ? 'निर्धारित पुनः जांच देखें →' : 'View scheduled revisits →'}
          </Link>
        </div>
      </div>

      {/* Patient's Own Queue Position on Today's Camp Day Only */}
      {todayQueue.length > 0 && (
        <div className="bg-emerald-950 text-white rounded-xl border border-emerald-700/50 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold uppercase tracking-wider text-emerald-300">
              {isHi ? 'आज के शिविर की कतार स्थिति' : "Today's Camp Queue Position"}
            </span>
            <span className="text-emerald-200">{todayQueue[0].camp_date}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {todayQueue.map((q) => (
              <div key={q.queue_token_id} className="p-3 rounded-lg bg-slate-900/70 border border-emerald-700/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-bold text-sm text-white">{q.camp_name} — {q.department_name}</div>
                  <div className="text-emerald-200 mt-0.5">
                    {isHi ? 'आपका टोकन:' : 'Your Token:'} <span className="font-mono font-bold text-white">{q.token_number}</span>
                    {q.currently_serving_token ? ` • ${isHi ? 'वर्तमान सेवा:' : 'Now Serving:'} ${q.currently_serving_token}` : ''}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-base font-extrabold text-emerald-300">
                    {q.status === 'IN_CONSULTATION'
                      ? isHi ? 'परामर्श जारी' : 'In Consultation'
                      : q.status === 'CALLED'
                      ? isHi ? 'अब आपकी बारी है' : 'Your Turn Now'
                      : isHi ? `क्रम #${q.queue_position}` : `Position #${q.queue_position}`}
                  </div>
                  <div className="text-[11px] text-slate-300">
                    {q.queue_position === 0
                      ? isHi ? 'डॉक्टर डेस्क पर जाएं' : 'Proceed to doctor desk'
                      : isHi ? `${q.patients_ahead} आगे • ~${q.estimated_wait_minutes} मिनट` : `${q.patients_ahead} ahead • ~${q.estimated_wait_minutes} min`}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Doctor-Prescribed & Self-Uploaded Prescriptions Ready to Remind */}
      {rxs.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold flex items-center gap-2">
                <FileText className="w-4 h-4 text-emerald-600" />
                {isHi ? 'डॉक्टर एवं विश्लेषित पर्चे' : 'Doctor & Parsed Prescriptions'}
                {unscheduledRxs.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                    {isHi ? `${unscheduledRxs.length} रिमाइंडर सेटअप के लिए तैयार` : `${unscheduledRxs.length} ready for reminder schedule`}
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-500">
                {isHi
                  ? 'डॉक्टर द्वारा जारी या अपलोड किए गए पर्चे दवा उपयोग, चेतावनी व रिमाइंडर विकल्प के साथ यहाँ दिखाई देते हैं।'
                  : 'Prescriptions issued by your doctor or parsed from uploads appear here with medicine usage, warnings, and direct reminder setup.'}
              </p>
            </div>
            <Link to="/portal/prescriptions" className="text-xs text-emerald-700 font-semibold hover:underline">
              {isHi ? 'प्रिस्क्रिप्शन वॉल्ट खोलें →' : 'Open Prescription Vault →'}
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {rxs.slice(0, 4).map((rx) => (
              <div key={rx.id} className="p-4 rounded-xl border border-slate-200/80 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono font-bold text-sm">{formatRxDisplayUid(rx.prescription_uid)}</span>
                    <StatusBadge status={rx.source_type === 'DOCTOR_DIGITAL' ? 'DOCTOR_DIGITAL' : rx.status} />
                  </div>
                  <span className={`text-[11px] font-bold ${rx.has_active_schedule ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                    {rx.has_active_schedule
                      ? isHi ? `${rx.active_schedules_count} रिमाइंडर सक्रिय` : `${rx.active_schedules_count} Reminder(s) Active`
                      : isHi ? 'समय सेट नहीं' : 'Schedule Not Set'}
                  </span>
                </div>
                <div className="text-slate-600 dark:text-slate-400">
                  <strong>
                    {rx.source_type === 'DOCTOR_DIGITAL'
                      ? `${isHi ? 'डॉक्टर' : 'Doctor'}: ${rx.doctor_name || (isHi ? 'शिविर चिकित्सक' : 'Camp Physician')}`
                      : isHi ? 'स्वयं अपलोड किया गया पर्चा' : 'Self-Uploaded Prescription'}
                  </strong>
                  {rx.clinical_summary ? ` — ${rx.clinical_summary}` : ''}
                </div>
                <div className="space-y-1.5">
                  {(rx.medicines || []).slice(0, 3).map((m) => (
                    <div key={m.id} className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {m.medicine_name} {m.strength || ''} <span className="font-normal text-slate-500">• {m.dosage} • {m.frequency || m.frequency_abbreviation}</span>
                      </div>
                      {m.guide?.general_uses && (
                        <div className="text-[11px] text-emerald-800 dark:text-emerald-300 mt-0.5">
                          {isHi ? 'उपयोग:' : 'Usage:'} {m.guide.general_uses}
                        </div>
                      )}
                      {m.guide?.warnings?.[0] && (
                        <div className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5 flex items-start gap-1">
                          <ShieldAlert className="w-3 h-3 shrink-0 mt-0.5" /> <span>{m.guide.warnings[0]}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <div className="pt-1 flex flex-wrap justify-between items-center gap-2">
                  <Link
                    to={`/portal/adherence?rxId=${rx.id}`}
                    className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold flex items-center gap-1"
                  >
                    <BellRing className="w-3.5 h-3.5" />{' '}
                    {rx.has_active_schedule
                      ? isHi ? 'रिमाइंडर प्रबंधित करें' : 'Manage Reminders'
                      : isHi ? 'रिमाइंडर समय सेट करें' : 'Create Reminder Schedule'}
                  </Link>
                  <button
                    type="button"
                    onClick={() => downloadProtectedFile(`/api/v1/prescriptions/${rx.id}/pdf`, `${rx.prescription_uid}.pdf`)}
                    className="px-2.5 py-1 rounded border text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" /> PDF
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Today's Medications Quick View */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-bold flex items-center gap-2">
            <Clock className="w-4 h-4 text-emerald-600" /> {isHi ? 'आज की निर्धारित खुराकें' : "Today's Confirmed Doses"}
          </h2>
          <Link to="/portal/adherence" className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold hover:underline">
            {isHi ? 'समय-सारणी व रिमाइंडर प्रबंधित करें →' : 'Manage Schedule & Reminders →'}
          </Link>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {['MORNING', 'AFTERNOON', 'EVENING', 'NIGHT'].map((slot) => {
            const list = adherence?.today_by_slot?.[slot] || [];
            return (
              <div key={slot} className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700">
                <div className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-2">{formatSlotLabel(slot, language)}</div>
                {list.length === 0 ? (
                  <p className="text-xs text-slate-400 italic">{isHi ? 'कोई खुराक निर्धारित नहीं' : 'No doses scheduled'}</p>
                ) : (
                  list.map((d) => (
                    <div key={d.id} className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 mb-1.5 text-xs">
                      <div className="font-semibold text-[#0B1F33] dark:text-white">{d.medicine}</div>
                      <div className="text-[11px] text-slate-500">{d.time} • {d.dosage}</div>
                      <div className="mt-1"><StatusBadge status={d.status} /></div>
                    </div>
                  ))
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function CampsFinderPage() {
  const { language } = useAuth();
  const isHi = language === 'hi';
  const [camps, setCamps] = useState([]);
  const [registeredCampIds, setRegisteredCampIds] = useState(new Set());
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const load = () => {
    const qs = new URLSearchParams();
    if (search) qs.set('search', search);
    if (statusFilter) qs.set('status', statusFilter);
    apiFetch(`/api/v1/camps?${qs.toString()}`).then((res) => setCamps(res.items || [])).catch(() => {});
    apiFetch('/api/v1/registrations')
      .then((list) => {
        if (Array.isArray(list)) {
          setRegisteredCampIds(new Set(list.filter((r) => r.status !== 'CANCELLED').map((r) => r.camp_id)));
        }
      })
      .catch(() => {});
  };

  useEffect(() => { load(); }, [statusFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">{isHi ? 'सामुदायिक स्वास्थ्य शिविर खोजें' : 'Find Community Health Camps'}</h1>
        <div className="flex items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isHi ? 'नाम या स्थान खोजें...' : 'Search name or location...'}
            className="px-3 py-1.5 border rounded-lg text-xs bg-white dark:bg-slate-900"
          />
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-2.5 py-1.5 border rounded-lg text-xs bg-white dark:bg-slate-900">
            <option value="">{isHi ? 'सभी स्थितियाँ' : 'All Statuses'}</option>
            <option value="REGISTRATION_OPEN">{isHi ? 'पंजीकरण खुला' : 'Registration Open'}</option>
            <option value="UPCOMING">{isHi ? 'आगामी' : 'Upcoming'}</option>
            <option value="IN_PROGRESS">{isHi ? 'जारी है' : 'In Progress'}</option>
          </select>
          <button type="button" onClick={load} className="px-3 py-1.5 rounded-lg bg-[#0B1F33] text-white text-xs font-semibold cursor-pointer">
            {isHi ? 'खोजें' : 'Search'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {camps.map((c) => {
          const isOpen =
            ['REGISTRATION_OPEN', 'IN_PROGRESS'].includes(c.status) &&
            (c.registrations_count || 0) < (c.capacity || Number.MAX_SAFE_INTEGER);
          const blockedText =
            c.status === 'UPCOMING'
              ? isHi ? 'जल्द खुलेगा' : 'Opens Soon'
              : (c.registrations_count || 0) >= (c.capacity || Number.MAX_SAFE_INTEGER)
              ? isHi ? 'सीटें पूर्ण' : 'Capacity Full'
              : isHi ? 'बंद' : 'Closed';
          return (
            <div key={c.id} className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] flex flex-col justify-between">
              <div>
                <div className="flex justify-between items-center mb-2">
                  <span className="text-[10px] font-mono text-slate-400">{c.camp_code}</span>
                  <StatusBadge status={c.status} />
                </div>
                <h3 className="font-bold text-base text-[#0B1F33] dark:text-white">{c.name}</h3>
                <p className="text-xs text-slate-500 mt-1">{c.description}</p>
                <div className="text-xs mt-3 space-y-1 text-slate-600 dark:text-slate-400">
                  <div><strong>{isHi ? 'तिथि:' : 'Date:'}</strong> {c.camp_date} ({c.start_time}–{c.end_time})</div>
                  <div><strong>{isHi ? 'स्थान:' : 'Venue:'}</strong> {c.location}</div>
                  <div><strong>{isHi ? 'सेवाएं:' : 'Services:'}</strong> {(c.services_offered || []).join(', ')}</div>
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center">
                <span className="text-xs text-slate-500">{c.registrations_count}/{c.capacity} {isHi ? 'सीटें' : 'seats'}</span>
                {registeredCampIds.has(c.id) ? (
                  <Link to="/portal/passes" className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                    {isHi ? 'पंजीकृत ✓' : 'Registered ✓'}
                  </Link>
                ) : isOpen ? (
                  <Link to={`/register?campId=${c.id}`} className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold">
                    {isHi ? 'पंजीकरण करें' : 'Register'}
                  </Link>
                ) : (
                  <span className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-semibold">
                    {blockedText}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PatientPassesPage() {
  const { language } = useAuth();
  const isHi = language === 'hi';
  const [regs, setRegs] = useState([]);
  const [selectedPass, setSelectedPass] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [notice, setNotice] = useState('');

  const loadRegistrations = () => {
    apiFetch('/api/v1/registrations').then(setRegs).catch(() => {});
  };

  useEffect(() => {
    loadRegistrations();
  }, []);

  const loadPass = async (requestId) => {
    try {
      const p = await apiFetch(`/api/v1/registrations/${requestId}/pass`);
      setSelectedPass(p);
    } catch (err) {
      setNotice(`${isHi ? 'पास त्रुटि:' : 'Pass error:'} ${err.message}`);
    }
  };

  const deleteRegistration = async (requestId) => {
    setDeletingId(requestId);
    setNotice('');
    try {
      await apiFetch(`/api/v1/registrations/${requestId}`, { method: 'DELETE' });
      setRegs((prev) => prev.filter((item) => item.request_id !== requestId));
      if (selectedPass?.request_id === requestId) {
        setSelectedPass(null);
      }
      setConfirmDeleteId(null);
      setNotice(
        isHi
          ? 'शिविर पंजीकरण सफलतापूर्वक हटाया गया। अब आप किसी भी समय उस शिविर में पुनः पंजीकरण कर सकते हैं।'
          : 'Camp registration deleted cleanly. You may now re-register for that camp anytime.'
      );
    } catch (err) {
      setNotice(`${isHi ? 'हटाना विफल:' : 'Delete failed:'} ${err.message}`);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">{isHi ? 'मेरे पंजीकरण एवं डिजिटल QR हेल्थ पास' : 'My Registrations & Digital QR Health Passes'}</h1>
        <Link to="/register" className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold">
          {isHi ? '+ नया शिविर पंजीकरण' : '+ New Camp Registration'}
        </Link>
      </div>
      {notice && (
        <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold">
          {notice}
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 space-y-3">
          {regs.length === 0 ? (
            <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border text-sm text-slate-500">
              {isHi ? 'कोई पंजीकरण नहीं मिला। AI पंजीकरण से नया पंजीकरण शुरू करें।' : 'No registrations found. Start one via AI Registration.'}
            </div>
          ) : (
            regs.map((r) => (
              <div key={r.request_id} className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-sm">{r.registration_code || r.request_id}</span>
                    <StatusBadge status={r.status} />
                  </div>
                  <div className="text-xs font-semibold mt-1">{r.camp_name} — {r.health_service}</div>
                  <div className="text-[11px] text-slate-500">
                    {isHi ? 'मरीज़:' : 'Patient:'} {r.full_name} • {isHi ? 'टोकन:' : 'Token:'} {r.token_number || (isHi ? 'चेक-इन लंबित' : 'Pending check-in')}
                  </div>
                  {r.symptoms && <div className="text-[11px] text-slate-500 truncate">{isHi ? 'विवरण:' : 'Notes:'} {r.symptoms}</div>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {r.registration_code && (
                    <>
                      <button type="button" onClick={() => loadPass(r.request_id)} className="px-3 py-1.5 rounded-lg bg-[#0B1F33] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer">
                        <QrCode className="w-3.5 h-3.5" /> {isHi ? 'QR दिखाएं' : 'Show QR'}
                      </button>
                      <button type="button" onClick={() => downloadProtectedFile(`/api/v1/registrations/${r.request_id}/pass.pdf`, `HealthPass_${r.registration_code}.pdf`)} className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold flex items-center gap-1 cursor-pointer">
                        <Download className="w-3.5 h-3.5" /> PDF
                      </button>
                    </>
                  )}
                  {confirmDeleteId === r.request_id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={deletingId === r.request_id}
                        onClick={() => deleteRegistration(r.request_id)}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                      >
                        {deletingId === r.request_id ? (isHi ? 'हटा रहे हैं...' : 'Deleting...') : (isHi ? 'हटाने की पुष्टि करें' : 'Confirm Delete')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer"
                      >
                        {isHi ? 'रद्द करें' : 'Cancel'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(r.request_id)}
                      className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> {isHi ? 'हटाएं' : 'Delete'}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="lg:col-span-5">
          {selectedPass ? (
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm text-center space-y-3">
              <div className="text-xs font-bold uppercase text-emerald-700">{isHi ? 'आधिकारिक डिजिटल हेल्थ पास' : 'Official Digital Health Pass'}</div>
              <div className="font-mono text-xl font-bold">{selectedPass.registration_code}</div>
              <img src={selectedPass.qr_image_data_url} alt="Signed Health Pass QR" className="w-44 h-44 mx-auto border rounded-xl p-2 bg-white" />
              <div className="text-xs space-y-1 text-left bg-slate-50 dark:bg-slate-800 p-3 rounded-lg">
                <div><strong>{isHi ? 'मरीज़:' : 'Patient:'}</strong> {selectedPass.patient_name}</div>
                <div><strong>{isHi ? 'शिविर:' : 'Camp:'}</strong> {selectedPass.camp_name}</div>
                <div><strong>{isHi ? 'स्थान:' : 'Location:'}</strong> {selectedPass.camp_location}</div>
                <div><strong>{isHi ? 'सेवा:' : 'Service:'}</strong> {selectedPass.health_service}</div>
                <div><strong>{isHi ? 'टोकन:' : 'Token:'}</strong> {selectedPass.token_number}</div>
                <div className="text-[10px] text-slate-400 break-all pt-1">{isHi ? 'हस्ताक्षरित टोकन:' : 'Signed Token:'} {selectedPass.qr_token}</div>
              </div>
            </div>
          ) : (
            <div className="p-8 rounded-2xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
              {isHi
                ? 'किसी भी सत्यापित पंजीकरण पर अपना डिजिटल QR पास देखने के लिए "QR दिखाएं" चुनें।'
                : 'Select “Show QR” on any verified registration to view its scannable opaque health pass.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 2. Prescription Upload, Vault & Comparison
// ============================================================================

export function PrescriptionUploadAndVaultPage() {
  const { user, language } = useAuth();
  const isHi = language === 'hi';
  const profileId = user?.patient_profiles?.find((p) => p.relationship === 'SELF')?.id || user?.patient_profiles?.[0]?.id;
  const fileInputRef = useRef(null);
  const dragDepthRef = useRef(0);
  const [rxs, setRxs] = useState([]);
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState('');
  const [activeRx, setActiveRx] = useState(null);
  const [inlineTimes, setInlineTimes] = useState({});
  const [scheduleNotice, setScheduleNotice] = useState('');
  const [schedulingId, setSchedulingId] = useState(null);
  const [reanalyzingId, setReanalyzingId] = useState(null);
  const [confirmDeleteRxId, setConfirmDeleteRxId] = useState(null);
  const [deletingRxId, setDeletingRxId] = useState(null);
  const [search, setSearch] = useState('');
  const [compareA, setCompareA] = useState('');
  const [compareB, setCompareB] = useState('');
  const [diffResult, setDiffResult] = useState(null);

  const primeTimesForRx = (rxObj, proposals = []) => {
    const propByMed = Object.fromEntries((proposals || []).map((p) => [p.prescription_medicine_id, p]));
    const nextTimes = {};
    (rxObj?.medicines || []).forEach((m) => {
      const p = propByMed[m.id];
      if (Array.isArray(m.active_schedule_times) && m.active_schedule_times.length > 0) {
        nextTimes[m.id] = normalizeTimesArray(m.active_schedule_times);
      } else if (p?.suggested_times?.length) {
        nextTimes[m.id] = normalizeTimesArray(p.suggested_times);
      } else {
        nextTimes[m.id] = normalizeTimesArray(suggestTimesFromMed(m));
      }
    });
    setInlineTimes(nextTimes);
  };

  const loadRxs = (selectId = null) => {
    const qs = new URLSearchParams();
    if (search) qs.set('search', search);
    if (isHi) qs.set('language', 'hi');
    const qStr = qs.toString();
    apiFetch(qStr ? `/api/v1/prescriptions?${qStr}` : '/api/v1/prescriptions').then((list) => {
      const safeList = Array.isArray(list) ? list : [];
      setRxs(safeList);
      const targetId = selectId || activeRx?.id;
      if (targetId) {
        const updated = safeList.find((r) => r.id === targetId);
        if (updated) {
          setActiveRx(updated);
          primeTimesForRx(updated);
        }
      }
    }).catch(() => {});
  };

  useEffect(() => { loadRxs(); }, [language]);

  const handleFilePick = (f) => {
    if (!f) {
      setFile(null);
      setPreviewUrl('');
      return;
    }
    const lowerName = (f.name || '').toLowerCase();
    const validType =
      f.type.startsWith('image/') ||
      f.type === 'application/pdf' ||
      lowerName.endsWith('.jpg') ||
      lowerName.endsWith('.jpeg') ||
      lowerName.endsWith('.png') ||
      lowerName.endsWith('.pdf');
    if (!validType) {
      setUploadMsg('Upload error: Please drop or choose a JPG, PNG, or PDF prescription file.');
      return;
    }
    if (f.size > 10 * 1024 * 1024) {
      setUploadMsg('Upload error: Prescription file exceeds the 10 MB limit.');
      return;
    }
    setUploadMsg('');
    setFile(f);
    if (f.type.startsWith('image/')) {
      try {
        if (typeof FileReader !== 'undefined') {
          const reader = new FileReader();
          reader.onload = () => setPreviewUrl(typeof reader.result === 'string' ? reader.result : '');
          reader.readAsDataURL(f);
        } else {
          setPreviewUrl(URL.createObjectURL(f));
        }
      } catch {
        setPreviewUrl('');
      }
    } else {
      setPreviewUrl('');
    }
  };

  const handleDragEnter = (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setDragActive(true);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragActive) setDragActive(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragActive(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setDragActive(false);
    const dropped = e.dataTransfer?.files?.[0];
    if (dropped) handleFilePick(dropped);
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!file) return;
    if (!profileId) {
      setUploadMsg('Upload error: Patient profile is required to upload and store a prescription.');
      return;
    }
    setUploading(true);
    setUploadMsg('');
    setScheduleNotice('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('patient_profile_id', String(profileId));
      fd.append('auto_extract_now', 'true');
      fd.append('language', language);
      const res = await apiFetch('/api/v1/prescriptions/upload', { method: 'POST', body: fd });
      const parsedRx = res.prescription;
      setActiveRx(parsedRx);
      primeTimesForRx(parsedRx, res.schedule_proposals || []);
      const displayUid = formatRxDisplayUid(parsedRx.prescription_uid);
      if (res.duplicate_detected) {
        if ((parsedRx.medicines || []).length > 0) {
          setUploadMsg(
            isHi
              ? `वॉल्ट में पहले से मौजूद (${displayUid}): निकाली गई दवाइयाँ, उपयोग, चेतावनियाँ व रिमाइंडर सेटअप नीचे दिखाए जा रहे हैं।`
              : `Already in vault (${displayUid}): showing extracted medicines, usage, warnings & reminder setup.`
          );
        } else {
          setUploadMsg(
            isHi
              ? `वॉल्ट में पहले से मौजूद (${displayUid}): अभी पठनीय दवाइयाँ नहीं मिलीं — पुनः विश्लेषण करें या स्पष्ट फ़ोटो/PDF अपलोड करें।`
              : `Already in vault (${displayUid}): no readable medicines detected yet — click Re-Analyze or upload a clearer photo/PDF.`
          );
        }
      } else {
        setUploadMsg(
          isHi
            ? `पर्चा ${displayUid} का विश्लेषण पूरा हुआ। दवाइयों का उपयोग, सुरक्षा चेतावनियाँ देखें और नीचे रिमाइंडर सेट करें।`
            : `Prescription ${displayUid} analyzed. Review medicine usage, safety warnings, and set your reminder schedule below.`
        );
      }
      setFile(null);
      setPreviewUrl('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      loadRxs(parsedRx.id);
    } catch (err) {
      setUploadMsg(`${isHi ? 'अपलोड त्रुटि:' : 'Upload error:'} ${err.message}`);
    } finally {
      setUploading(false);
    }
  };

  const openRxAnalysis = (rx) => {
    setActiveRx(rx);
    setScheduleNotice('');
    primeTimesForRx(rx);
    try {
      window.scrollTo?.({ top: 0, behavior: 'smooth' });
    } catch {
      // jsdom does not implement scrollTo
    }
  };

  const reanalyzeRx = async (rx) => {
    setReanalyzingId(rx.id);
    setUploadMsg('');
    setScheduleNotice('');
    try {
      const res = await apiFetch(isHi ? `/api/v1/prescriptions/${rx.id}/extract?language=hi` : `/api/v1/prescriptions/${rx.id}/extract`, { method: 'POST' });
      const updatedRx = res.prescription;
      setActiveRx(updatedRx);
      primeTimesForRx(updatedRx);
      const count = (updatedRx.medicines || []).length;
      setUploadMsg(
        count > 0
          ? isHi
            ? `${formatRxDisplayUid(updatedRx.prescription_uid)} का पुनः विश्लेषण पूरा: ${count} दवाइयाँ उपयोग व सुरक्षा निर्देश सहित निकाली गईं।`
            : `Re-analyzed ${formatRxDisplayUid(updatedRx.prescription_uid)}: extracted ${count} medicine(s) with usage & safety guides.`
          : isHi
          ? `${formatRxDisplayUid(updatedRx.prescription_uid)} का पुनः विश्लेषण हुआ, लेकिन पठनीय दवाइयाँ नहीं मिलीं।`
          : `Re-analyzed ${formatRxDisplayUid(updatedRx.prescription_uid)}, but no readable medicines were detected.`
      );
      loadRxs(updatedRx.id);
    } catch (err) {
      setUploadMsg(`${isHi ? 'पुनः विश्लेषण त्रुटि:' : 'Re-analysis error:'} ${err.message}`);
    } finally {
      setReanalyzingId(null);
    }
  };

  const deleteUploadedRx = async (rx) => {
    setDeletingRxId(rx.id);
    setUploadMsg('');
    setScheduleNotice('');
    try {
      await apiFetch(`/api/v1/prescriptions/${rx.id}`, { method: 'DELETE' });
      setRxs((prev) => prev.filter((item) => item.id !== rx.id));
      if (activeRx?.id === rx.id) {
        setActiveRx(null);
      }
      if (String(compareA) === String(rx.id)) setCompareA('');
      if (String(compareB) === String(rx.id)) setCompareB('');
      setDiffResult(null);
      setConfirmDeleteRxId(null);
      setUploadMsg(
        isHi
          ? `अपलोड किया गया पर्चा ${formatRxDisplayUid(rx.prescription_uid)} सफलतापूर्वक हटाया गया।`
          : `Deleted uploaded prescription ${formatRxDisplayUid(rx.prescription_uid)} cleanly.`
      );
    } catch (err) {
      setUploadMsg(`${isHi ? 'हटाना विफल:' : 'Delete failed:'} ${err.message}`);
    } finally {
      setDeletingRxId(null);
    }
  };

  const speakMedGuide = (m) => {
    const g = m.guide || {};
    const warnTxt = (g.warnings || []).join('. ');
    const txt = `${m.medicine_name || 'Medicine'} ${m.strength || ''}. Usage: ${g.general_uses || ''}. Warnings: ${warnTxt}`;
    const audio = new Audio(`/api/voice/tts?text=${encodeURIComponent(txt)}&language=${language}&gender=male`);
    Promise.resolve(audio.play()).catch(() => {});
  };

  const createInlineSchedule = async (rx, med) => {
    setSchedulingId(med.id);
    setScheduleNotice('');
    const rawTimes = normalizeTimesArray(inlineTimes[med.id] ?? suggestTimesFromMed(med));
    const todayIso = new Date().toISOString().slice(0, 10);
    let endDateIso = null;
    if (med.duration_days && med.duration_days > 0) {
      const d = new Date();
      d.setDate(d.getDate() + Math.max(0, med.duration_days - 1));
      endDateIso = d.toISOString().slice(0, 10);
    }
    try {
      await apiFetch('/api/v1/medication-schedules/confirm', {
        method: 'POST',
        body: JSON.stringify({
          prescription_id: rx.id,
          prescription_medicine_id: med.id,
          confirmed_times: med.is_prn ? [] : (rawTimes.length ? rawTimes : ['08:00']),
          start_date: todayIso,
          end_date: endDateIso,
          timezone: 'Asia/Kolkata',
          frequency_type: med.is_prn ? 'AS_NEEDED' : 'DAILY_TIMES',
        }),
      });
      setScheduleNotice(
        med.is_prn
          ? isHi
            ? `${med.medicine_name} को आवश्यकता-अनुसार (SOS/PRN) सूची में जोड़ा गया; दैनिक अलार्म बंद हैं।`
            : `Added ${med.medicine_name} to as-needed (PRN) tracker without recurring daily alarms.`
          : isHi
          ? `${med.medicine_name} ${med.strength || ''} के लिए (${rawTimes.map(format12Hour).join(', ')}) पर दैनिक रिमाइंडर सक्रिय हो गया!`
          : `Reminder schedule activated for ${med.medicine_name} ${med.strength || ''} (${rawTimes.map(format12Hour).join(', ')})!`
      );
      loadRxs(rx.id);
    } catch (err) {
      setScheduleNotice(`${isHi ? 'समय सेट करने में त्रुटि:' : `Could not schedule ${med.medicine_name}:`} ${err.message}`);
    } finally {
      setSchedulingId(null);
    }
  };

  const activateAllSchedulesForRx = async (rx) => {
    setScheduleNotice('');
    const targets = (rx.medicines || []).filter((m) => !m.is_prn && !m.active_schedule_id && (m.medicine_name || m.brand_name));
    if (targets.length === 0) return;
    let ok = 0;
    for (const m of targets) {
      try {
        await createInlineSchedule(rx, m);
        ok += 1;
      } catch {
        // Error surfaced per item
      }
    }
    if (ok > 0) {
      setScheduleNotice(
        isHi
          ? `${formatRxDisplayUid(rx.prescription_uid)} के लिए ${ok} दवा रिमाइंडर सक्रिय हो गए। दैनिक खुराक समय-सारणी में देखें।`
          : `Activated ${ok} medication reminder schedule(s) for ${formatRxDisplayUid(rx.prescription_uid)}. View daily doses in Schedule & Adherence.`
      );
    }
  };

  const runCompare = async () => {
    if (!compareA || !compareB) return;
    try {
      const res = await apiFetch(`/api/v1/prescriptions/compare/${compareA}/${compareB}`);
      setDiffResult(res);
    } catch (err) {
      alert(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0B1F33] dark:text-white tracking-tight">
          {isHi ? 'पर्चा अपलोड, उपयोग मार्गदर्शिका और वॉल्ट' : 'Prescription Upload, Usage Guide & Vault'}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          {isHi
            ? 'दवा का उपयोग, सुरक्षा चेतावनी और दैनिक रिमाइंडर सेट करने के लिए हाथ से लिखा या प्रिंटेड पर्चा ड्रैग-ड्रॉप करें।'
            : 'Drag and drop a handwritten or printed prescription to review medicine usage, safety warnings, and set daily dose reminders.'}
        </p>
      </div>

      {/* Upload Form with Drag & Drop Zone */}
      <form
        onSubmit={handleUpload}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#0B1F33] dark:text-white flex items-center gap-2">
              <Upload className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span>{isHi ? 'हाथ से लिखा या प्रिंटेड पर्चा अपलोड करें' : 'Upload Handwritten or Printed Prescription'}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isHi
                ? '10 MB तक JPG, PNG और PDF समर्थित हैं। दवाइयों का उपयोग व सुरक्षा चेतावनी तुरंत दिखाई जाएगी।'
                : 'Supports JPG, PNG, and PDF up to 10 MB. Extracts medicines immediately with usage guides and safety warnings.'}
            </p>
          </div>
          {file && (
            <button
              type="submit"
              disabled={uploading}
              className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold shadow-sm cursor-pointer"
            >
              {uploading ? (isHi ? 'पर्चा पढ़ा जा रहा है...' : 'Analyzing Prescription...') : (isHi ? 'अपलोड, विश्लेषण व उपयोग देखें' : 'Upload, Parse & Check Usage')}
            </button>
          )}
        </div>

        {/* Hidden Input + Interactive Drag & Drop Dropzone */}
        <input
          ref={fileInputRef}
          type="file"
          aria-label="Prescription file upload"
          accept=".jpg,.jpeg,.png,.pdf,image/*"
          capture="environment"
          onChange={(e) => handleFilePick(e.target.files?.[0])}
          className="sr-only"
        />

        <div
          role="button"
          tabIndex={0}
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          className={`rounded-2xl border-2 border-dashed p-6 transition-all cursor-pointer flex flex-col sm:flex-row items-center justify-between gap-4 ${
            dragActive
              ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30 ring-2 ring-emerald-500/20'
              : file
              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/30 dark:bg-emerald-950/10'
              : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/30 hover:border-emerald-500 hover:bg-emerald-50/20'
          }`}
        >
          <div className="flex items-center gap-4 text-left">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                dragActive || file
                  ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
              }`}
            >
              <UploadCloud className="w-6 h-6" />
            </div>
            <div>
              {file ? (
                <>
                  <div className="text-sm font-bold text-[#0B1F33] dark:text-white">{file.name}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {(file.size / 1024).toFixed(1)} KB •{' '}
                    {isHi ? 'विश्लेषण के लिए तैयार — ऊपर बटन दबाएं या दूसरी फ़ाइल ड्रॉप करें' : 'Ready to analyze — click button above or drop another file'}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-sm font-bold text-[#0B1F33] dark:text-white">
                    {dragActive
                      ? isHi ? 'पर्चे की फ़ाइल यहाँ छोड़ें' : 'Drop your prescription here'
                      : isHi ? 'अपनी पर्चे की फ़ाइल यहाँ ड्रैग व ड्रॉप करें' : 'Drag & drop your prescription file here'}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {isHi ? 'या कंप्यूटर / कैमरे से चुनने के लिए क्लिक करें (JPG, PNG, PDF • अधिकतम 10 MB)' : 'or click to browse from computer / camera (JPG, PNG, PDF • max 10 MB)'}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
            {file && (
              <button
                type="button"
                onClick={() => {
                  handleFilePick(null);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" /> {isHi ? 'हटाएं' : 'Remove'}
              </button>
            )}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3.5 py-1.5 rounded-lg bg-[#0B1F33] hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              {file ? (isHi ? 'फ़ाइल बदलें' : 'Change File') : (isHi ? 'फ़ाइल चुनें' : 'Browse File')}
            </button>
            {!file && (
              <button
                type="submit"
                disabled={!file || uploading}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold"
              >
                {isHi ? 'अपलोड व विश्लेषण करें' : 'Upload & Analyze'}
              </button>
            )}
          </div>
        </div>

        {previewUrl && (
          <img src={previewUrl} alt="Upload Preview" className="max-h-40 rounded-xl border border-slate-200 dark:border-slate-700" />
        )}
        {uploadMsg && (
          <div className={`p-3 rounded-xl border text-xs font-medium ${(uploadMsg.startsWith('Upload error:') || uploadMsg.startsWith('अपलोड त्रुटि:')) ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-emerald-50 border-emerald-200 text-emerald-900'}`}>
            {uploadMsg}
          </div>
        )}
      </form>

      {/* Immediate Parsed Usage + Warnings + Interactive Schedule Prompt */}
      {activeRx && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border-2 border-emerald-600/30 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono font-bold text-base">{formatRxDisplayUid(activeRx.prescription_uid)}</span>
                <StatusBadge status={activeRx.source_type === 'DOCTOR_DIGITAL' ? 'DOCTOR_DIGITAL' : activeRx.status} />
                <span className="text-[11px] font-semibold text-slate-500">
                  {activeRx.source_type === 'DOCTOR_DIGITAL'
                    ? `${isHi ? 'डॉक्टर द्वारा जारी:' : 'Prescribed by'} ${activeRx.doctor_name || (isHi ? 'शिविर चिकित्सक' : 'Camp Doctor')}`
                    : isHi ? 'स्वयं अपलोड किया गया पर्चा' : 'Self-Uploaded Prescription'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                {isHi
                  ? 'नीचे प्रत्येक दवा का उपयोग व सुरक्षा चेतावनियाँ देखें, फिर अपना दैनिक रिमाइंडर समय सेट करें।'
                  : "Review each medicine's usage & safety warnings below, then create your daily reminder schedule."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(activeRx.medicines || []).some((m) => !m.is_prn && !m.active_schedule_id) && (
                <button
                  type="button"
                  onClick={() => activateAllSchedulesForRx(activeRx)}
                  className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <BellRing className="w-3.5 h-3.5" /> {isHi ? 'सभी के लिए रिमाइंडर सेट करें' : 'Create Reminder Schedule for All'}
                </button>
              )}
              <Link to={`/portal/adherence?rxId=${activeRx.id}`} className="px-3 py-2 rounded-xl border text-xs font-semibold">
                {isHi ? 'पूर्ण समय-सारणी देखें →' : 'Full Schedule View →'}
              </Link>
              {activeRx.source_type !== 'DOCTOR_DIGITAL' && (
                confirmDeleteRxId === activeRx.id ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={deletingRxId === activeRx.id}
                      onClick={() => deleteUploadedRx(activeRx)}
                      className="px-3 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                    >
                      {deletingRxId === activeRx.id ? (isHi ? 'हटा रहे हैं...' : 'Deleting...') : (isHi ? 'हटाने की पुष्टि करें' : 'Confirm Delete')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteRxId(null)}
                      className="px-2.5 py-2 rounded-xl border text-xs font-semibold cursor-pointer"
                    >
                      {isHi ? 'रद्द करें' : 'Cancel'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteRxId(activeRx.id)}
                    className="px-3 py-2 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> {isHi ? 'हटाएं' : 'Delete'}
                  </button>
                )
              )}
            </div>
          </div>

          {activeRx.extraction?.uncertainty_flags?.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <strong>{isHi ? 'विश्लेषण व सुरक्षा नोट:' : 'Extraction & Safety Notes:'}</strong> {activeRx.extraction.uncertainty_flags.join(' | ')}
            </div>
          )}

          {scheduleNotice && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold">
              {scheduleNotice}
            </div>
          )}

          {(activeRx.medicines || []).length === 0 ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="font-bold">{isHi ? 'इस दस्तावेज़ से कोई पठनीय दवा नहीं निकाली जा सकी।' : 'No readable medicines extracted from this document.'}</div>
                <div>{isHi ? 'पुनः प्रयास करने के लिए "फ़ाइल का पुनः विश्लेषण करें" दबाएं, या स्पष्ट फ़ोटो/डिजिटल PDF अपलोड करें।' : 'Click Re-Analyze to retry extraction, or upload a sharper photo or digital PDF showing medicine names and dosages.'}</div>
              </div>
              {activeRx.document && (
                <button
                  type="button"
                  disabled={reanalyzingId === activeRx.id}
                  onClick={() => reanalyzeRx(activeRx)}
                  className="px-3 py-1.5 rounded-lg bg-[#0B1F33] text-white font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${reanalyzingId === activeRx.id ? 'animate-spin' : ''}`} />
                  {reanalyzingId === activeRx.id ? (isHi ? 'पुनः विश्लेषण जारी...' : 'Re-Analyzing...') : (isHi ? 'फ़ाइल का पुनः विश्लेषण करें' : 'Re-Analyze File')}
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {activeRx.medicines.map((m) => {
                const guide = m.guide || {};
                return (
                  <div key={m.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-sm font-bold text-[#0B1F33] dark:text-white">
                          {m.medicine_name || (isHi ? 'अस्पष्ट दवा' : 'Unrecognized Medicine')} {m.strength || ''}
                        </span>
                        {m.generic_name && <span className="ml-2 text-slate-500">({m.generic_name})</span>}
                        <div className="text-slate-600 dark:text-slate-400 mt-0.5">
                          {isHi ? 'खुराक:' : 'Dose:'} <strong>{m.dosage || (isHi ? 'निर्देशानुसार' : 'As directed')}</strong> • {isHi ? 'आवृत्ति:' : 'Frequency:'} <strong>{m.frequency || m.frequency_abbreviation || (isHi ? 'लेबल देखें' : 'Check label')}</strong> • {isHi ? 'अवधि:' : 'Duration:'} <strong>{m.duration_text || (m.duration_days ? `${m.duration_days} ${isHi ? 'दिन' : 'days'}` : (isHi ? 'निरंतर' : 'Ongoing'))}</strong> • <strong>{formatMealInstruction(m.meal_instruction, language)}</strong>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => speakMedGuide(m)}
                          className="px-2.5 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5 text-emerald-600" /> {isHi ? 'सुनें' : 'Listen'}
                        </button>
                        {m.active_schedule_id && (
                          <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                            {isHi ? 'रिमाइंडर सक्रिय' : 'Reminder Active'} ({(m.active_schedule_times || []).join(', ')})
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Medicine Usage & Warnings */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 space-y-1">
                        <div className="font-bold text-emerald-900 dark:text-emerald-300 flex items-center gap-1">
                          <Pill className="w-3.5 h-3.5" /> {isHi ? 'उपयोग' : 'Usage'} ({guide.category || (isHi ? 'दवा मार्गदर्शिका' : 'Medicine Guide')})
                        </div>
                        <p className="text-slate-700 dark:text-slate-300">{guide.general_uses}</p>
                        {guide.how_it_works && <p className="text-[11px] text-slate-500">{guide.how_it_works}</p>}
                        {guide.common_side_effects && (
                          <p className="text-[11px] text-slate-600"><strong>{isHi ? 'संभावित दुष्प्रभाव:' : 'Possible Side Effects:'}</strong> {guide.common_side_effects}</p>
                        )}
                      </div>

                      <div className="p-3 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 space-y-1">
                        <div className="font-bold text-amber-900 dark:text-amber-300 flex items-center gap-1">
                          <ShieldAlert className="w-3.5 h-3.5" /> {isHi ? 'सुरक्षा चेतावनियाँ व सावधानियाँ' : 'Safety Warnings & Precautions'}
                        </div>
                        <ul className="list-disc pl-4 space-y-0.5 text-amber-900 dark:text-amber-200">
                          {(guide.warnings || []).map((w, idx) => <li key={idx}>{w}</li>)}
                        </ul>
                        {guide.storage_instructions && (
                          <p className="text-[11px] text-amber-800 pt-1"><strong>{isHi ? 'भंडारण:' : 'Storage:'}</strong> {guide.storage_instructions}</p>
                        )}
                      </div>
                    </div>

                    {/* Interactive Reminder Time Slot Configurator */}
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          {m.is_prn
                            ? isHi ? 'आवश्यकतानुसार (SOS) दवा — सुरक्षा हेतु दैनिक अलार्म बंद रखे गए हैं।' : 'As-needed (SOS) medicine — recurring daily alarms are disabled for safety.'
                            : isHi ? 'क्या आप इस दवा के लिए रिमाइंडर समय सेट करना चाहते हैं?' : 'Want to create a medication reminder schedule for this medicine?'}
                        </div>
                        {m.is_prn ? (
                          <span className="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
                            {isHi ? 'केवल आवश्यकता पर (दैनिक अलार्म नहीं)' : 'As-Needed Only (No Recurring Alarm)'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={schedulingId === m.id}
                            onClick={() => createInlineSchedule(activeRx, m)}
                            className="px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer flex items-center gap-1.5 shadow-xs"
                          >
                            <BellRing className="w-3.5 h-3.5" />
                            {m.active_schedule_id
                              ? isHi ? 'रिमाइंडर समय अपडेट करें' : 'Update Reminder Times'
                              : isHi ? 'रिमाइंडर शेड्यूल बनाएं' : 'Create Reminder Schedule'}
                          </button>
                        )}
                      </div>
                      {!m.is_prn && (
                        <MedicineTimePicker
                          times={inlineTimes[m.id] ?? suggestTimesFromMed(m)}
                          onChange={(nextArr) => setInlineTimes({ ...inlineTimes, [m.id]: nextArr })}
                          language={language}
                          medicineName={m.medicine_name || 'Medicine'}
                          compact
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Vault List + Search */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#0B1F33] dark:text-white">
            {isHi ? `डिजिटल प्रिस्क्रिप्शन वॉल्ट (${rxs.length})` : `Digital Prescription Vault (${rxs.length})`}
          </h2>
          <div className="flex gap-2">
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={isHi ? 'ID या डॉक्टर खोजें...' : 'Search ID, doctor...'} className="px-3 py-1.5 border rounded-lg text-xs" />
            <button type="button" onClick={() => loadRxs()} className="px-3 py-1.5 rounded-lg bg-[#0B1F33] text-white text-xs font-semibold cursor-pointer">
              {isHi ? 'फ़िल्टर' : 'Filter'}
            </button>
          </div>
        </div>

        <div className="space-y-3">
          {rxs.map((rx) => (
            <div key={rx.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono font-bold text-sm">{formatRxDisplayUid(rx.prescription_uid)}</span>
                  <StatusBadge status={rx.source_type === 'DOCTOR_DIGITAL' ? 'DOCTOR_DIGITAL' : rx.status} />
                  {rx.has_active_schedule && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">
                      {isHi ? `${rx.active_schedules_count} रिमाइंडर सक्रिय` : `${rx.active_schedules_count} Reminder(s) Active`}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(rx.medicines || []).length > 0 ? (
                    <button
                      type="button"
                      onClick={() => openRxAnalysis(rx)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <BellRing className="w-3.5 h-3.5" /> {isHi ? 'उपयोग, चेतावनी व समय' : 'Usage, Warnings & Schedule'}
                    </button>
                  ) : rx.document ? (
                    <button
                      type="button"
                      disabled={reanalyzingId === rx.id}
                      onClick={() => reanalyzeRx(rx)}
                      className="px-2.5 py-1 rounded-lg bg-[#0B1F33] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${reanalyzingId === rx.id ? 'animate-spin' : ''}`} />
                      {reanalyzingId === rx.id ? (isHi ? 'विश्लेषण जारी...' : 'Analyzing...') : (isHi ? 'पुनः विश्लेषण' : 'Re-Analyze')}
                    </button>
                  ) : null}
                  {rx.document && (
                    <a href={rx.document.signed_url} target="_blank" rel="noreferrer" className="px-2.5 py-1 rounded-lg border text-xs font-semibold flex items-center gap-1">
                      <Eye className="w-3.5 h-3.5" /> {isHi ? 'मूल फ़ाइल' : 'Original File'}
                    </a>
                  )}
                  <button type="button" onClick={() => downloadProtectedFile(`/api/v1/prescriptions/${rx.id}/pdf`, `${rx.prescription_uid}.pdf`)} className="px-2.5 py-1 rounded-lg border text-xs font-semibold flex items-center gap-1 cursor-pointer">
                    <Download className="w-3.5 h-3.5" /> PDF
                  </button>
                  {rx.source_type !== 'DOCTOR_DIGITAL' && (
                    confirmDeleteRxId === rx.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deletingRxId === rx.id}
                          onClick={() => deleteUploadedRx(rx)}
                          className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                        >
                          {deletingRxId === rx.id ? (isHi ? 'हटा रहे हैं...' : 'Deleting...') : (isHi ? 'हटाने की पुष्टि करें' : 'Confirm Delete')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteRxId(null)}
                          className="px-2 py-1 rounded-lg border text-xs font-semibold cursor-pointer"
                        >
                          {isHi ? 'रद्द करें' : 'Cancel'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteRxId(rx.id)}
                        className="px-2.5 py-1 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> {isHi ? 'हटाएं' : 'Delete'}
                      </button>
                    )
                  )}
                </div>
              </div>
              <div className="text-xs text-slate-500">
                {rx.source_type === 'DOCTOR_DIGITAL'
                  ? `${isHi ? 'डॉक्टर:' : 'Doctor:'} ${rx.doctor_name || (isHi ? 'शिविर चिकित्सक' : 'Camp Physician')}`
                  : isHi ? 'स्वयं अपलोड किया गया पर्चा' : 'Self-Uploaded Prescription'}
                {rx.clinic_or_hospital ? ` • ${rx.clinic_or_hospital.replace(/\s*\(demo[^)]*\)/gi, '')}` : ''}
              </div>
              {rx.extraction?.uncertainty_flags?.length > 0 && (
                <div className="p-2 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
                  {rx.extraction.uncertainty_flags.join(' | ')}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {(rx.medicines || []).map((m) => (
                  <div key={m.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                    <div className="flex justify-between gap-2">
                      <span className="font-bold">{m.medicine_name || (isHi ? 'अस्पष्ट नाम' : 'Unreadable Name')} {m.strength || ''}</span>
                      <span className={`text-[10px] font-bold ${m.is_verified ? 'text-emerald-600' : 'text-blue-700'}`}>
                        {m.is_verified ? (isHi ? 'डॉक्टर पर्चा' : 'Doctor Rx') : (isHi ? 'AI द्वारा पढ़ा गया' : 'AI Parsed')}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {m.dosage || '--'} • {m.frequency || m.frequency_abbreviation || '--'} • {formatMealInstruction(m.meal_instruction, language)} • {m.duration_text || (m.duration_days ? `${m.duration_days}${isHi ? ' दिन' : 'd'}` : '--')}
                    </div>
                    {m.guide?.general_uses && <div className="text-[11px] text-emerald-800 dark:text-emerald-300"><strong>{isHi ? 'उपयोग:' : 'Usage:'}</strong> {m.guide.general_uses}</div>}
                    {m.guide?.warnings?.[0] && <div className="text-[10px] text-amber-700"><strong>{isHi ? 'चेतावनी:' : 'Warning:'}</strong> {m.guide.warnings[0]}</div>}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Prescription Comparison Tool */}
        {rxs.length >= 2 && (
          <div className="pt-4 border-t border-slate-200 dark:border-slate-700 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <GitCompare className="w-4 h-4 text-emerald-600" /> {isHi ? 'दो पर्चों की तुलना करें' : 'Compare Two Prescriptions'}
            </h3>
            <div className="flex flex-wrap gap-2 items-center">
              <select value={compareA} onChange={(e) => setCompareA(e.target.value)} className="px-2.5 py-1.5 border rounded-lg text-xs">
                <option value="">{isHi ? 'पुराना पर्चा चुनें...' : 'Older Rx...'}</option>
                {rxs.map((r) => <option key={r.id} value={r.id}>{formatRxDisplayUid(r.prescription_uid)}</option>)}
              </select>
              <select value={compareB} onChange={(e) => setCompareB(e.target.value)} className="px-2.5 py-1.5 border rounded-lg text-xs">
                <option value="">{isHi ? 'नया पर्चा चुनें...' : 'Newer Rx...'}</option>
                {rxs.map((r) => <option key={r.id} value={r.id}>{formatRxDisplayUid(r.prescription_uid)}</option>)}
              </select>
              <button type="button" onClick={runCompare} className="px-3 py-1.5 rounded-lg bg-[#0B1F33] text-white text-xs font-semibold cursor-pointer">
                {isHi ? 'तुलना करें' : 'Compare'}
              </button>
            </div>
            {diffResult && (
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 text-xs space-y-1">
                <div><strong>{isHi ? 'नई जोड़ी गई:' : 'Added:'}</strong> {diffResult.added_medicines.join(', ') || (isHi ? 'कोई नहीं' : 'None')}</div>
                <div><strong>{isHi ? 'हटाई गई:' : 'Removed:'}</strong> {diffResult.removed_medicines.join(', ') || (isHi ? 'कोई नहीं' : 'None')}</div>
                <div><strong>{isHi ? 'संशोधित निर्देश:' : 'Modified:'}</strong> {diffResult.modified_instructions.map((c) => `${c.medicine}: ${c.previous} → ${c.current}`).join('; ') || (isHi ? 'कोई नहीं' : 'None')}</div>
                <div className="text-[11px] italic text-slate-500">{diffResult.disclaimer}</div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 3. Verified Medicine Knowledge & Contextual AI Medicine Assistant
// ============================================================================

export function MedicinesAndAssistantPage() {
  const { user, language } = useAuth();
  const isHi = language === 'hi';
  const profileId = user?.patient_profiles?.[0]?.id;
  const [query, setQuery] = useState('');
  const [cards, setCards] = useState([]);
  const [question, setQuestion] = useState('');
  const [chatHistory, setChatHistory] = useState([]);
  const [asking, setAsking] = useState(false);

  const searchMeds = () => {
    apiFetch(`/api/v1/medicines/lookup?q=${encodeURIComponent(query)}&language=${language}`)
      .then((res) => setCards(res.medicines || []))
      .catch(() => {});
  };

  useEffect(() => { searchMeds(); }, [language]);

  const speakExplanation = (text) => {
    const audio = new Audio(`/api/voice/tts?text=${encodeURIComponent(text)}&language=${language}&gender=male`);
    audio.play().catch(() => {});
  };

  const askAssistant = async (e) => {
    e.preventDefault();
    if (!question.trim()) return;
    if (!profileId) {
      const q = question;
      setQuestion('');
      setChatHistory((prev) => [
        ...prev,
        { role: 'user', text: q },
        {
          role: 'assistant',
          text: isHi
            ? 'रोगी-विशिष्ट पर्चा प्रश्न पूछने के लिए मरीज़ (Patient) खाता आवश्यक है। सामान्य दवा विवरण बाईं ओर खोज पैनल से देखें।'
            : 'Patient-specific prescription Q&A requires a Patient account. Use the Verified Medicine Knowledge lookup panel on the left to review formulary details and safety precautions.',
        },
      ]);
      return;
    }
    const q = question;
    setQuestion('');
    setChatHistory((prev) => [...prev, { role: 'user', text: q }]);
    setAsking(true);
    try {
      const res = await apiFetch('/api/v1/medicines/assistant', {
        method: 'POST',
        body: JSON.stringify({ patient_profile_id: profileId, question: q, language }),
      });
      setChatHistory((prev) => [...prev, { role: 'assistant', text: res.answer, escalated: res.safety_escalated }]);
    } catch (err) {
      setChatHistory((prev) => [...prev, { role: 'assistant', text: err.message }]);
    } finally {
      setAsking(false);
    }
  };

  const samplePrompts = isHi
    ? [
        'Pan-40 किस काम आती है?',
        'मेरा अगला रिमाइंडर कब है?',
        'मैंने कौन-सी दवाइयाँ ले ली हैं?',
        'क्या मैं छूटी हुई खुराक दोगुनी ले सकता हूँ?',
      ]
    : [
        'What is Pan-40 generally used for?',
        'When is my next confirmed reminder?',
        'Which medicines have I already marked as taken?',
        'Can I double a missed dose?',
      ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-7 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold">{isHi ? 'सत्यापित दवा ज्ञान प्रणाली' : 'Verified Medicine Knowledge Engine'}</h1>
          <form onSubmit={(e) => { e.preventDefault(); searchMeds(); }} className="flex gap-2">
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={isHi ? 'जेनेरिक या ब्रांड नाम खोजें...' : 'Search generic or brand...'} className="px-3 py-1.5 border rounded-lg text-xs bg-white dark:bg-slate-900 dark:border-slate-700" />
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#0B1F33] text-white text-xs font-semibold cursor-pointer">
              {isHi ? 'खोजें' : 'Lookup'}
            </button>
          </form>
        </div>

        <div className="space-y-3">
          {cards.map((m) => (
            <div key={m.id} className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#0B1F33] dark:text-white">{m.brand_name} ({m.generic_name}) • {m.strength}</h3>
                  <span className="text-[11px] text-emerald-700 font-semibold">{m.category} {m.rxnorm_cui ? `• RxNorm ${m.rxnorm_cui}` : ''}</span>
                </div>
                <button
                  type="button"
                  onClick={() => speakExplanation(`${m.brand_name}. ${m.general_established_uses}. ${m.precautions}`)}
                  className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" /> {isHi ? 'सुनें' : 'Listen'}
                </button>
              </div>
              <p><strong>{isHi ? 'सामान्य उपयोग:' : 'General Uses:'}</strong> {m.general_established_uses}</p>
              <p><strong>{isHi ? 'यह कैसे काम करती है:' : 'How It Works:'}</strong> {m.how_it_works}</p>
              <p><strong>{isHi ? 'सामान्य दुष्प्रभाव:' : 'Common Side Effects:'}</strong> {m.common_side_effects}</p>
              <p><strong>{isHi ? 'सावधानियाँ:' : 'Precautions:'}</strong> {m.precautions}</p>
              <p><strong>{isHi ? 'भंडारण:' : 'Storage:'}</strong> {m.storage_instructions}</p>
              <div className="text-[10px] text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
                {m.distinction_notice} | {isHi ? 'स्रोत:' : 'Source:'} {m.information_source}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Contextual AI Medicine Assistant */}
      <div className="lg:col-span-5">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col h-[560px]">
          <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-bold flex items-center gap-2">
              <Pill className="w-4 h-4 text-emerald-600" /> {isHi ? 'AI दवा सहायता सहायक' : 'AI Medicine Support Assistant'}
            </h2>
            <p className="text-[11px] text-slate-500">
              {isHi
                ? 'आपके पर्चों और सत्यापित दवा संदर्भ पर आधारित। AI बीमारी का निदान नहीं करता और न ही खुराक बदलता है।'
                : 'Grounded strictly in your verified prescriptions & formulary. Never diagnoses or changes doses.'}
            </p>
          </div>
          <div className="flex-1 overflow-y-auto py-3 space-y-2.5">
            {chatHistory.length === 0 && (
              <div className="text-xs text-slate-500 space-y-1.5">
                <p className="font-semibold">{isHi ? 'पूछकर देखें:' : 'Try asking:'}</p>
                {samplePrompts.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => setQuestion(sample)}
                    className="block w-full text-left px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-emerald-50 border border-slate-200 dark:border-slate-700 cursor-pointer"
                  >
                    &ldquo;{sample}&rdquo;
                  </button>
                ))}
              </div>
            )}
            {chatHistory.map((msg, i) => (
              <div key={i} className={`p-3 rounded-xl text-xs ${msg.role === 'user' ? 'bg-[#0B1F33] text-white ml-8' : msg.escalated ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 mr-4' : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 mr-4'}`}>
                <FormattedChatText text={msg.text} />
              </div>
            ))}
          </div>
          <form onSubmit={askAssistant} className="pt-2 border-t border-slate-200 dark:border-slate-800 flex gap-2">
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={isHi ? 'अपनी दवाइयों के बारे में पूछें...' : 'Ask about your verified medicines...'}
              className="flex-1 px-3 py-2 border rounded-lg text-xs bg-white dark:bg-slate-800 dark:border-slate-700"
            />
            <button type="submit" disabled={asking} aria-label="Send medicine question" className="px-3 py-2 rounded-lg bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer">
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 4. Medication Schedule Generator & Adherence Dashboard
// ============================================================================

export function ScheduleAndAdherencePage() {
  const { user, language } = useAuth();
  const isHi = language === 'hi';
  const [searchParams] = useSearchParams();
  const urlRxId = searchParams.get('rxId');
  const profileId = user?.patient_profiles?.[0]?.id;
  const [rxs, setRxs] = useState([]);
  const [selectedRxId, setSelectedRxId] = useState(urlRxId || '');
  const [proposals, setProposals] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [adherence, setAdherence] = useState(null);
  const [timeOverrides, setTimeOverrides] = useState({});
  const [startDates, setStartDates] = useState({});
  const [savingMedId, setSavingMedId] = useState(null);
  const [updatingSchedId, setUpdatingSchedId] = useState(null);
  const [notice, setNotice] = useState('');

  const loadProposalsFor = async (rxId, currentSchedules = schedules) => {
    if (!rxId) {
      setProposals([]);
      return;
    }
    try {
      const res = await apiFetch(isHi ? `/api/v1/medication-schedules/proposals/${rxId}?language=hi` : `/api/v1/medication-schedules/proposals/${rxId}`);
      const propsList = res.proposals || [];
      setProposals(propsList);
      const defaults = {};
      const defaultStarts = {};
      const todayIso = new Date().toISOString().slice(0, 10);
      propsList.forEach((p) => {
        const activeMatch = (currentSchedules || []).find(
          (s) => String(s.prescription_id) === String(rxId) && s.medicine_display_name === p.medicine_display_name && s.status === 'ACTIVE'
        );
        defaults[p.prescription_medicine_id] = normalizeTimesArray(
          activeMatch?.confirmed_times?.length ? activeMatch.confirmed_times : (p.suggested_times || [])
        );
        defaultStarts[p.prescription_medicine_id] = activeMatch?.start_date || todayIso;
      });
      setTimeOverrides(defaults);
      setStartDates(defaultStarts);
    } catch (err) {
      setNotice(err.message);
    }
  };

  const refresh = () => {
    apiFetch('/api/v1/medication-schedules')
      .then((rows) => {
        const safeScheds = Array.isArray(rows) ? rows : [];
        setSchedules(safeScheds);
        apiFetch(isHi ? '/api/v1/prescriptions?language=hi' : '/api/v1/prescriptions').then((list) => {
          const safeList = Array.isArray(list) ? list : [];
          const schedulable = safeList.filter((r) => !['REJECTED', 'FAILED'].includes(r.status) && (r.medicines || []).length > 0);
          setRxs(schedulable);
          const targetId = urlRxId || selectedRxId || (schedulable[0] ? String(schedulable[0].id) : '');
          if (targetId) {
            setSelectedRxId(targetId);
            loadProposalsFor(targetId, safeScheds);
          }
        }).catch(() => {});
      })
      .catch(() => {});
    if (profileId) {
      apiFetch(`/api/v1/adherence/dashboard/${profileId}`).then(setAdherence).catch(() => {});
    }
  };

  useEffect(() => { refresh(); }, [profileId, urlRxId, language]);

  const confirmSchedule = async (p) => {
    if (p.is_as_needed) return;
    const rawTimes = normalizeTimesArray(timeOverrides[p.prescription_medicine_id]);
    if (rawTimes.length === 0) {
      setNotice(
        isHi
          ? `${p.medicine_display_name} के लिए कम से कम एक दैनिक समय चुनें।`
          : `Select at least one daily reminder time for ${p.medicine_display_name}.`
      );
      return;
    }
    const chosenStart = startDates[p.prescription_medicine_id] || new Date().toISOString().slice(0, 10);
    setSavingMedId(p.prescription_medicine_id);
    try {
      await apiFetch('/api/v1/medication-schedules/confirm', {
        method: 'POST',
        body: JSON.stringify({
          prescription_id: Number(selectedRxId),
          prescription_medicine_id: p.prescription_medicine_id,
          confirmed_times: rawTimes,
          start_date: chosenStart,
          timezone: 'Asia/Kolkata',
          frequency_type: p.frequency_type,
        }),
      });
      setNotice(
        isHi
          ? `${p.medicine_display_name} के लिए ${rawTimes.map(format12Hour).join(', ')} पर दैनिक रिमाइंडर सक्रिय हो गया।`
          : `Daily reminder activated for ${p.medicine_display_name} at ${rawTimes.map(format12Hour).join(', ')}.`
      );
      refresh();
    } catch (err) {
      setNotice(err.message);
    } finally {
      setSavingMedId(null);
    }
  };

  const changeScheduleStatus = async (scheduleId, nextStatus, medName) => {
    setUpdatingSchedId(scheduleId);
    try {
      await apiFetch(`/api/v1/medication-schedules/${scheduleId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      const verb =
        nextStatus === 'PAUSED'
          ? isHi ? 'रोक दी गई (Paused)' : 'paused'
          : nextStatus === 'CANCELLED'
          ? isHi ? 'रद्द कर दी गई' : 'cancelled'
          : isHi ? 'पुनः शुरू कर दी गई' : 'resumed';
      setNotice(
        isHi
          ? `${medName} की दवा रिमाइंडर योजना ${verb}।`
          : `Medication reminder plan for ${medName} ${verb}.`
      );
      refresh();
    } catch (err) {
      setNotice(err.message);
    } finally {
      setUpdatingSchedId(null);
    }
  };

  const recordDose = async (doseId, action) => {
    try {
      await apiFetch(`/api/v1/adherence/doses/${doseId}/action`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      refresh();
    } catch (err) {
      setNotice(err.message);
    }
  };

  const scheduledToday = Object.entries(adherence?.today_by_slot || {}).flatMap(([slot, items]) =>
    items.map((item) => ({ ...item, slot }))
  );
  const activeTimedSchedules = schedules.filter((s) => !s.is_as_needed && s.status === 'ACTIVE');
  const activeScheduleByRxMed = Object.fromEntries(
    schedules.filter((s) => s.status === 'ACTIVE').map((s) => [`${s.prescription_id}:${s.medicine_display_name}`, s])
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#0B1F33] dark:text-white tracking-tight">
            {isHi ? 'दवा समय-सारणी एवं पालन डैशबोर्ड' : 'Medication Schedule & Adherence'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isHi
              ? 'दैनिक दवा रिमाइंडर समय निर्धारित करें, खुराक दर्ज करें और 7-दिवसीय पालन प्रगति देखें।'
              : 'Set daily medication reminder times, log scheduled doses, and review your 7-day adherence progress.'}
          </p>
        </div>
        <Link
          to="/portal/prescriptions"
          className="px-4 py-2 rounded-xl border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-[#0B1F33] dark:text-slate-200 self-start sm:self-auto"
        >
          {isHi ? 'प्रिस्क्रिप्शन वॉल्ट खोलें →' : 'Open Prescription Vault →'}
        </Link>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{isHi ? 'दवा पालन दर' : 'Adherence Rate'}</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/60 dark:border-emerald-800 flex items-center justify-center text-emerald-700 dark:text-emerald-300">
              <HeartPulse className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {adherence?.total_eligible_doses === 0 ? 0 : (adherence?.adherence_percentage ?? 0)}%
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {isHi
              ? `${adherence?.total_eligible_doses ?? 0} पात्र खुराकों में से ${adherence?.taken_doses ?? adherence?.taken_count ?? 0} ली गईं`
              : `${adherence?.taken_doses ?? adherence?.taken_count ?? 0} of ${adherence?.total_eligible_doses ?? 0} due doses taken`}
          </span>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{isHi ? 'सक्रिय रिमाइंडर' : 'Active Reminders'}</span>
            <div className="w-8 h-8 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200/60 dark:border-sky-800 flex items-center justify-center text-sky-700 dark:text-sky-300">
              <BellRing className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-bold text-[#0B1F33] dark:text-white tabular-nums">{activeTimedSchedules.length}</div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">{isHi ? 'सक्रिय दैनिक दवा योजनाएँ' : 'Active daily medication plans'}</span>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{isHi ? 'आज की खुराकें' : "Today's Doses"}</span>
            <div className="w-8 h-8 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/60 dark:border-teal-800 flex items-center justify-center text-teal-700 dark:text-teal-300">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-bold text-[#0B1F33] dark:text-white tabular-nums">{scheduledToday.length}</div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {isHi ? `आज ${scheduledToday.filter((d) => d.status === 'TAKEN').length} ली गईं` : `${scheduledToday.filter((d) => d.status === 'TAKEN').length} taken today`}
          </span>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{isHi ? 'आगामी खुराकें' : 'Upcoming Doses'}</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/60 dark:border-indigo-800 flex items-center justify-center text-indigo-700 dark:text-indigo-300">
              <Calendar className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-bold text-[#0B1F33] dark:text-white tabular-nums">
            {adherence?.upcoming_future_doses_excluded ?? 0}
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {isHi ? `आगामी निर्धारित: ${adherence?.upcoming_future_doses_excluded ?? 0}` : `Upcoming scheduled: ${adherence?.upcoming_future_doses_excluded ?? 0}`}
          </span>
        </div>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="p-1 rounded hover:bg-emerald-100 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Set Reminders from Prescription */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0B1F33] dark:text-white">{isHi ? 'पर्चे से रिमाइंडर सेट करें' : 'Set Reminders from Prescription'}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isHi
                ? 'दैनिक अलर्ट समय सेट या संशोधित करने के लिए डॉक्टर या अपलोड किया गया पर्चा चुनें।'
                : 'Select a doctor or uploaded prescription to configure or adjust daily alert times.'}
            </p>
          </div>
          <select
            aria-label="Select prescription for reminders"
            value={selectedRxId}
            onChange={(e) => {
              setSelectedRxId(e.target.value);
              loadProposalsFor(e.target.value);
            }}
            className="px-3.5 py-2 border rounded-xl text-xs font-semibold min-w-[260px]"
          >
            <option value="">{isHi ? 'पर्चा चुनें...' : 'Select prescription...'}</option>
            {rxs.map((r) => (
              <option key={r.id} value={r.id}>
                {formatRxDisplayUid(r.prescription_uid)} —{' '}
                {r.source_type === 'DOCTOR_DIGITAL'
                  ? `${isHi ? 'डॉक्टर:' : 'Prescribed by'} ${r.doctor_name || (isHi ? 'शिविर चिकित्सक' : 'Camp Doctor')}`
                  : isHi ? 'स्वयं अपलोड किया पर्चा' : 'Self-Uploaded Rx'}
              </option>
            ))}
          </select>
        </div>

        {proposals.length > 0 ? (
          <div className="space-y-3.5">
            {proposals.map((p) => {
              const existingSched = activeScheduleByRxMed[`${selectedRxId}:${p.medicine_display_name}`];
              const slotTimes = normalizeTimesArray(timeOverrides[p.prescription_medicine_id]);
              return (
                <div
                  key={p.prescription_medicine_id}
                  className="p-4 sm:p-5 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700 space-y-3.5 text-xs"
                >
                  {/* Medicine Header & Clinical Metadata */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5 max-w-3xl">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[#0B1F33] dark:text-white">{p.medicine_display_name}</span>
                        <span className="px-2.5 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          {p.verified_dosage}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                          {formatMealInstruction(p.meal_instruction, language)}
                        </span>
                        {p.duration_days && (
                          <span className="px-2.5 py-0.5 rounded-full bg-sky-50 dark:bg-sky-950/60 border border-sky-200/70 text-[11px] font-medium text-sky-700 dark:text-sky-300">
                            {p.duration_days} {isHi ? 'दिन' : 'days'}
                          </span>
                        )}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 font-medium">{p.frequency_label}</div>
                      {p.guide?.general_uses && (
                        <div className="text-[11px] text-emerald-800 dark:text-emerald-300">
                          <strong>{isHi ? 'उपयोग:' : 'Usage:'}</strong> {p.guide.general_uses}
                        </div>
                      )}
                      {p.guide?.warnings?.[0] && (
                        <div className="text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-1">
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{p.guide.warnings[0]}</span>
                        </div>
                      )}
                    </div>

                    {p.is_as_needed ? (
                      <span className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-[11px] font-semibold shrink-0">
                        {isHi ? 'केवल आवश्यकता पर (दैनिक अलार्म नहीं)' : 'As-Needed Only (No Recurring Alarm)'}
                      </span>
                    ) : (
                      <span
                        className={`px-3 py-1 rounded-full border text-[11px] font-bold shrink-0 ${
                          existingSched
                            ? 'bg-emerald-100 dark:bg-emerald-950/70 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {existingSched
                          ? isHi
                            ? `सक्रिय • ${(existingSched.confirmed_times || []).map(format12Hour).join(', ')}`
                            : `Active • ${(existingSched.confirmed_times || []).map(format12Hour).join(', ')}`
                          : isHi
                          ? 'सेटअप के लिए तैयार'
                          : 'Ready to Activate'}
                      </span>
                    )}
                  </div>

                  {/* Interactive Time-Slot Builder & Save Row */}
                  {!p.is_as_needed && (
                    <div className="pt-3 border-t border-slate-200/80 dark:border-slate-700 flex flex-col xl:flex-row xl:items-end justify-between gap-4">
                      <div className="flex-1 space-y-1.5">
                        <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                          {isHi ? `दैनिक अलर्ट समय (${slotTimes.length} चयनित)` : `Daily Alert Times (${slotTimes.length} selected)`}
                        </div>
                        <MedicineTimePicker
                          times={timeOverrides[p.prescription_medicine_id] || []}
                          onChange={(nextArr) => setTimeOverrides({ ...timeOverrides, [p.prescription_medicine_id]: nextArr })}
                          language={language}
                          medicineName={p.medicine_display_name}
                        />
                      </div>

                      <div className="flex flex-wrap items-end gap-2.5 shrink-0">
                        <div>
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                            {isHi ? 'प्रारंभ तिथि' : 'Start Date'}
                          </label>
                          <input
                            type="date"
                            aria-label={`Start date for ${p.medicine_display_name}`}
                            value={startDates[p.prescription_medicine_id] || new Date().toISOString().slice(0, 10)}
                            onChange={(e) => setStartDates({ ...startDates, [p.prescription_medicine_id]: e.target.value })}
                            className="px-3 py-1.5 border rounded-xl text-xs bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 font-medium"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={savingMedId === p.prescription_medicine_id}
                          onClick={() => confirmSchedule(p)}
                          className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 shadow-sm cursor-pointer"
                        >
                          <BellRing className="w-3.5 h-3.5" />
                          <span>
                            {savingMedId === p.prescription_medicine_id
                              ? isHi ? 'सहेज रहे हैं...' : 'Saving...'
                              : existingSched
                              ? isHi ? 'समय अपडेट करें' : 'Update Times'
                              : isHi ? 'रिमाइंडर सेट करें' : 'Set Reminder'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            {isHi
              ? 'अभी कोई पर्चा नहीं चुना गया है। रिमाइंडर सेट करने के लिए वॉल्ट में पर्चा अपलोड करें।'
              : 'No prescription medicines selected yet. Upload a prescription in your Vault to generate reminder schedules.'}
          </p>
        )}
      </div>

      {/* Bottom Bento Grid: Active Schedules + Adherence & 7-Day Trend */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#0B1F33] dark:text-white">{isHi ? 'सक्रिय दवा योजनाएँ' : 'Active Medication Plans'}</h2>
            <span className="text-[11px] font-semibold text-slate-400">{schedules.length} {isHi ? 'कुल' : 'total'}</span>
          </div>

          {schedules.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">{isHi ? 'अभी कोई दवा समय-सारणी सेट नहीं की गई है।' : 'No medication schedules configured yet.'}</p>
          ) : (
            <div className="space-y-2.5">
              {schedules.map((s) => (
                <div key={s.id} className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700 text-xs space-y-2">
                  <div className="flex justify-between items-center gap-2">
                    <span className="font-bold text-sm text-[#0B1F33] dark:text-white">{s.medicine_display_name}</span>
                    <StatusBadge status={s.status} />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                    <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-medium">
                      {s.verified_dosage}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-medium">
                      {formatMealInstruction(s.meal_instruction, language)}
                    </span>
                    {s.is_as_needed ? (
                      <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 border border-amber-200/70 text-amber-800 dark:text-amber-300 font-semibold">
                        {isHi ? 'आवश्यकता पर' : 'As Needed'}
                      </span>
                    ) : (
                      (s.confirmed_times || []).map((t) => (
                        <span key={t} className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 text-emerald-700 dark:text-emerald-300 font-mono font-semibold">
                          {format12Hour(t)}
                        </span>
                      ))
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
                    <span className="text-[11px] text-slate-400">
                      {isHi ? 'कोर्स:' : 'Course:'} {s.start_date} → {s.end_date || (isHi ? 'निरंतर' : 'Ongoing')}
                    </span>
                    {s.status !== 'CANCELLED' && s.status !== 'COMPLETED' && (
                      <div className="flex items-center gap-1.5">
                        {s.status === 'ACTIVE' ? (
                          <button
                            type="button"
                            disabled={updatingSchedId === s.id}
                            onClick={() => changeScheduleStatus(s.id, 'PAUSED', s.medicine_display_name)}
                            className="px-2 py-1 rounded-lg border border-amber-200 bg-amber-50/70 text-amber-800 hover:bg-amber-100 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Pause className="w-3 h-3" /> {isHi ? 'रोकें' : 'Pause'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={updatingSchedId === s.id}
                            onClick={() => changeScheduleStatus(s.id, 'ACTIVE', s.medicine_display_name)}
                            className="px-2 py-1 rounded-lg border border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Play className="w-3 h-3" /> {isHi ? 'शुरू करें' : 'Resume'}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={updatingSchedId === s.id}
                          onClick={() => changeScheduleStatus(s.id, 'CANCELLED', s.medicine_display_name)}
                          className="px-2 py-1 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <X className="w-3 h-3" /> {isHi ? 'बंद करें' : 'Stop'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-5 space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0B1F33] dark:text-white">{isHi ? 'दैनिक खुराक लॉग व 7-दिन का पालन' : 'Daily Dose Log & 7-Day Adherence'}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isHi
                  ? 'दवा लेने के बाद प्रत्येक खुराक चिह्नित करें, या अधिक समय के लिए स्नूज़ दबाएं।'
                  : 'Mark each scheduled dose when taken, or snooze if you need extra time.'}
              </p>
            </div>
            <span className="px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold tabular-nums">
              {adherence?.total_eligible_doses === 0 ? 0 : (adherence?.adherence_percentage ?? 0)}% {isHi ? 'पालन' : 'Adherence'}
            </span>
          </div>

          {/* 7-Day Bar Trend */}
          <div className="flex items-end gap-2 h-24 pt-3 px-3 pb-2 bg-slate-50/80 dark:bg-slate-800/50 rounded-xl border border-slate-200/70 dark:border-slate-800">
            {(adherence?.daily_trend_7d || []).map((day) => {
              const hPct = day.rate !== null ? Math.max(10, day.rate) : 6;
              return (
                <div key={day.date} className="flex-1 flex flex-col items-center gap-1">
                  <div
                    className={`w-full max-w-[34px] rounded-t-md ${day.rate === null ? 'bg-slate-200 dark:bg-slate-700' : 'bg-emerald-600'}`}
                    style={{ height: `${hPct * 0.6}px` }}
                    title={`${day.date}: ${day.taken}/${day.eligible} doses`}
                  />
                  <span className="text-[10px] text-slate-500 font-medium">{day.date.slice(5)}</span>
                </div>
              );
            })}
          </div>

          {/* Today's Actionable Doses */}
          <div className="space-y-2.5">
            {scheduledToday.length === 0 ? (
              <div className="p-5 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 text-center text-xs text-slate-500">
                {isHi
                  ? 'आज के लिए कोई खुराक निर्धारित नहीं है। रिमाइंडर सक्रिय करने के लिए ऊपर पर्चा चुनें।'
                  : 'No doses scheduled for today. Select a prescription above to activate reminder times.'}
              </div>
            ) : (
              scheduledToday.map((d) => (
                <div
                  key={d.id}
                  className="p-3.5 rounded-xl bg-slate-50/50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        {formatSlotLabel(d.slot, language)} • {d.time}
                      </span>
                      <span className="font-bold text-sm text-[#0B1F33] dark:text-white">{d.medicine}</span>
                      <span className="text-slate-500">({d.dosage})</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      <StatusBadge status={d.status} />
                      {d.meal_instruction && <span>{formatMealInstruction(d.meal_instruction, language)}</span>}
                      {d.reported_source && <span>• {formatReportedSource(d.reported_source, language)}</span>}
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => recordDose(d.id, 'TAKEN')}
                      className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" /> {isHi ? 'ली गई' : 'Taken'}
                    </button>
                    <button
                      type="button"
                      onClick={() => recordDose(d.id, 'SNOOZED')}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 font-semibold cursor-pointer"
                    >
                      {isHi ? 'बाद में' : 'Snooze'}
                    </button>
                    <button
                      type="button"
                      onClick={() => recordDose(d.id, 'MISSED')}
                      className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 font-semibold cursor-pointer"
                    >
                      {isHi ? 'छूटी' : 'Missed'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 5. Simple Follow-Up Appointments & Test Reminders
// ============================================================================

export function FollowUpsPage() {
  const { language } = useAuth();
  const isHi = language === 'hi';
  const [followUps, setFollowUps] = useState([]);

  useEffect(() => {
    apiFetch('/api/v1/follow-ups').then((rows) => setFollowUps(Array.isArray(rows) ? rows : [])).catch(() => {});
  }, []);

  return (
    <div className="space-y-4 max-w-4xl">
      <div>
        <h1 className="text-xl font-bold">{isHi ? 'फॉलो-अप और जांच अनुस्मारक' : 'Follow-ups & Test Reminders'}</h1>
        <p className="text-xs text-slate-500">
          {isHi
            ? 'परामर्श के दौरान डॉक्टर द्वारा निर्धारित आगामी शिविर विज़िट व जांच सलाह यहाँ दिखाई देंगी।'
            : 'Doctor-scheduled camp revisits and diagnostic test recommendations appear here.'}
        </p>
      </div>

      {followUps.length === 0 ? (
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
          {isHi
            ? 'अभी कोई आगामी फॉलो-अप निर्धारित नहीं है। परामर्श के समय डॉक्टर द्वारा जोड़ी गई पुनः जांच यहाँ अपने आप दिखेगी।'
            : 'No upcoming follow-ups scheduled yet. Follow-up visits added by your doctor during a consultation appear here automatically.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {followUps.map((f) => (
            <div key={f.id} className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
              <div className="flex justify-between items-center gap-2">
                <span className="font-bold text-sm">{f.reason}</span>
                <StatusBadge status={f.status} />
              </div>
              <div className="text-slate-600 dark:text-slate-400"><strong>{isHi ? 'नियत तिथि:' : 'Due Date:'}</strong> {f.due_date}</div>
              {f.recommended_tests?.length > 0 && (
                <div className="text-slate-600 dark:text-slate-400"><strong>{isHi ? 'सुझाई गई जांचें:' : 'Recommended Tests:'}</strong> {f.recommended_tests.join(', ')}</div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
