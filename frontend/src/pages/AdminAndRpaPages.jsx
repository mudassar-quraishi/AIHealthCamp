import React, { useEffect, useState } from 'react';
import {
  Activity, AlertTriangle, Bot, Calendar, CheckCircle2, Download,
  FileSpreadsheet, FileText, Mail, Pill, RefreshCw, RotateCcw, Send, ShieldAlert, Sparkles, Stethoscope, UserPlus, Users
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch, downloadProtectedFile } from '../services/api';
import StatusPill, { formatStatusLabel } from '../components/StatusBadge';

// ============================================================================
// 1. RPA Mission Control Dashboard
// ============================================================================

export function RpaMissionControlPage() {
  const { language } = useAuth();
  const isHi = language === 'hi';
  const [dash, setDash] = useState(null);
  const [selectedJob, setSelectedJob] = useState(null);
  const [reconcile, setReconcile] = useState(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [msg, setMsg] = useState('');

  const load = () => {
    const qs = statusFilter ? `?status=${statusFilter}` : '';
    apiFetch(`/api/v1/rpa/dashboard${qs}`).then(setDash).catch(() => {});
  };

  useEffect(() => { load(); }, [statusFilter]);

  const inspectJob = async (uid) => {
    const detail = await apiFetch(`/api/v1/rpa/jobs/${uid}`).catch(() => null);
    if (detail) setSelectedJob(detail);
  };

  const retryJob = async (uid) => {
    setMsg('');
    try {
      await apiFetch(`/api/v1/rpa/jobs/${uid}/retry`, { method: 'POST' });
      setMsg(`Retry initiated cleanly for job ${uid}.`);
      load();
      inspectJob(uid);
    } catch (err) {
      setMsg(`Retry error: ${err.message}`);
    }
  };

  const triggerLockFixture = async () => {
    setMsg('');
    try {
      const res = await apiFetch('/api/v1/rpa/demo-workbook-lock-test', { method: 'POST' });
      setMsg(`${res.message} Job ID: ${res.job.job_uid}`);
      load();
    } catch (err) {
      setMsg(err.message);
    }
  };

  const runReconciliation = async () => {
    const res = await apiFetch('/api/v1/rpa/reconcile').catch(() => null);
    if (res) setReconcile(res);
  };

  const m = dash?.metrics || {};
  const env = dash?.environment || {};

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Bot className="w-5 h-5 text-emerald-700" /> {isHi ? 'UiPath RPA मिशन कंट्रोल' : 'UiPath RPA Mission Control'}
          </h1>
          <p className="text-xs text-slate-500">
            {isHi
              ? 'वास्तविक डेटाबेस जॉब कतार, हार्टबीट-आधारित रोबोट स्थिति, निष्पादन लॉग और DB–Excel मिलान।'
              : 'Real persistent job queue, heartbeat-derived robot availability, execution logs, and DB–Excel reconciliation.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={runReconciliation} className="px-3 py-1.5 rounded-lg border bg-white text-xs font-semibold flex items-center gap-1 cursor-pointer">
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" /> {isHi ? 'DB बनाम Excel मिलान' : 'Reconcile DB vs Excel'}
          </button>
          <button type="button" onClick={triggerLockFixture} className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer">
            <AlertTriangle className="w-3.5 h-3.5" /> {isHi ? 'लॉक रिकवरी टेस्ट चलाएं' : 'Test Lock Recovery Fixture'}
          </button>
          <button type="button" onClick={load} className="px-3 py-1.5 rounded-lg bg-[#0B1F33] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer">
            <RefreshCw className="w-3.5 h-3.5" /> {isHi ? 'रीफ्रेश करें' : 'Refresh'}
          </button>
        </div>
      </div>

      {msg && <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold">{msg}</div>}

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {[
          { label: isHi ? 'कुल जॉब्स' : 'Total Jobs', value: m.total_jobs ?? 0 },
          { label: isHi ? 'पूर्ण जॉब्स' : 'Completed', value: m.successful_jobs ?? 0, tone: 'text-emerald-700' },
          { label: isHi ? 'असफल जॉब्स' : 'Failed Jobs', value: m.failed_jobs ?? 0, tone: 'text-rose-600' },
          { label: isHi ? 'सफलता दर' : 'Success Rate', value: `${m.success_rate_pct ?? 100}%` },
          { label: isHi ? 'औसत अवधि' : 'Avg Duration', value: `${m.avg_execution_duration_ms ?? 0} ms` },
        ].map((k) => (
          <div key={k.label} className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <span className="text-[11px] text-slate-500">{k.label}</span>
            <div className={`text-xl font-bold mt-1 ${k.tone || ''}`}>{k.value}</div>
          </div>
        ))}
      </div>

      {/* Robot Environment & Live Heartbeat Status */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border text-xs space-y-1.5">
          <div className="font-bold text-sm">{isHi ? 'स्थानीय UiPath होस्ट पहचान' : 'Local UiPath Host Detection'}</div>
          <div><strong>UiRobot.exe:</strong> {env.uipath_robot_available ? <span className="text-emerald-700 font-mono">{env.uipath_exe_path}</span> : (isHi ? 'अनुपलब्ध' : 'Unavailable')}</div>
          <div><strong>{isHi ? 'सक्रिय पैकेज:' : 'Active Package:'}</strong> <span className="font-mono">{env.uipath_package_path || (isHi ? 'प्राप्त नहीं हुआ' : 'Not resolved')}</span></div>
          <div><strong>{isHi ? 'लक्ष्य Excel:' : 'Target Excel:'}</strong> <span className="font-mono">{env.registrations_xlsx_path}</span></div>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border text-xs space-y-2">
          <div className="font-bold text-sm">{isHi ? 'पंजीकृत रोबोट (हार्टबीट आधारित)' : 'Registered Robots (Heartbeat Derived)'}</div>
          {(dash?.robots || []).length === 0 ? (
            <p className="text-slate-500">
              {isHi
                ? 'अभी तक कोई रोबोट हार्टबीट प्राप्त नहीं हुआ। कोई पंजीकरण सबमिट करें या Main.xaml चलाएं।'
                : 'No robot heartbeats received yet. Trigger a registration or run Main.xaml.'}
            </p>
          ) : (
            dash.robots.map((r) => (
              <div key={r.robot_id} className="flex items-center justify-between p-2 rounded bg-slate-50 dark:bg-slate-800 border">
                <div>
                  <div className="font-mono font-bold">{r.robot_id}</div>
                  <div className="text-[10px] text-slate-500">{isHi ? 'अंतिम हार्टबीट:' : 'Last HB:'} {r.last_heartbeat_at || (isHi ? 'कभी नहीं' : 'Never')}</div>
                </div>
                <StatusPill value={r.effective_status} />
              </div>
            ))
          )}
        </div>
      </div>

      {reconcile && (
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 text-xs space-y-2">
          <div className="flex justify-between font-bold">
            <span>{isHi ? 'डेटा मिलान परिणाम (DB बनाम registrations.xlsx)' : 'Reconciliation Result (DB vs registrations.xlsx)'}</span>
            <StatusPill value={reconcile.is_clean ? 'COMPLETED' : 'FAILED'} />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div><strong>{isHi ? 'Excel पंक्तियाँ:' : 'Excel Rows:'}</strong> {reconcile.total_excel_rows}</div>
            <div><strong>{isHi ? 'DB रिकॉर्ड:' : 'DB Records:'}</strong> {reconcile.total_db_registrations}</div>
            <div><strong>{isHi ? 'Excel में अनुपस्थित:' : 'Missing in Excel:'}</strong> {reconcile.missing_in_excel.length}</div>
            <div><strong>{isHi ? 'डेटा विरोधाभास:' : 'Field Conflicts:'}</strong> {reconcile.field_conflicts.length}</div>
          </div>
        </div>
      )}

      {/* Jobs Table + Drawer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-xl border overflow-hidden">
          <div className="px-4 py-3 border-b flex items-center justify-between">
            <span className="text-xs font-bold">{isHi ? 'स्वचालन जॉब कतार' : 'Automation Job Queue'}</span>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-2 py-1 border rounded text-xs">
              <option value="">{isHi ? 'सभी' : 'All'}</option>
              <option value="COMPLETED">{isHi ? 'पूर्ण' : 'Completed'}</option>
              <option value="FAILED">{isHi ? 'असफल' : 'Failed'}</option>
              <option value="RUNNING">{isHi ? 'चालू' : 'Running'}</option>
              <option value="QUEUED">{isHi ? 'कतार में' : 'Queued'}</option>
            </select>
          </div>
          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800 border-b text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="p-2.5">{isHi ? 'जॉब UID' : 'Job UID'}</th>
                  <th className="p-2.5">{isHi ? 'वर्कफ़्लो' : 'Workflow'}</th>
                  <th className="p-2.5">{isHi ? 'स्थिति' : 'Status'}</th>
                  <th className="p-2.5">{isHi ? 'प्रयास' : 'Retries'}</th>
                  <th className="p-2.5 text-right">{isHi ? 'कार्रवाई' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(dash?.jobs || []).map((j) => (
                  <tr key={j.job_uid} onClick={() => inspectJob(j.job_uid)} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer">
                    <td className="p-2.5 font-mono font-bold">
                      {j.job_uid} {j.is_simulation && <span className="text-[9px] px-1 bg-amber-100 text-amber-800 rounded">{isHi ? 'टेस्ट फिक्स्चर' : 'TEST FIXTURE'}</span>}
                    </td>
                    <td className="p-2.5">{j.job_type}</td>
                    <td className="p-2.5"><StatusPill value={j.status} /></td>
                    <td className="p-2.5">{j.retry_count}/{j.max_retries}</td>
                    <td className="p-2.5 text-right">
                      {j.status === 'FAILED' && (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); retryJob(j.job_uid); }}
                          className="px-2 py-1 rounded bg-emerald-700 text-white text-[10px] font-bold cursor-pointer"
                        >
                          {isHi ? 'पुनः प्रयास' : 'Retry'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-xl border p-4 space-y-3 text-xs">
          <h2 className="font-bold text-sm border-b pb-2">{isHi ? 'जॉब निरीक्षक व निष्पादन लॉग' : 'Job Inspector & Execution Logs'}</h2>
          {selectedJob ? (
            <div className="space-y-2">
              <div><strong>UID:</strong> <span className="font-mono">{selectedJob.job_uid}</span> ({selectedJob.job_type})</div>
              <div><strong>{isHi ? 'स्थिति:' : 'Status:'}</strong> <StatusPill value={selectedJob.status} /> • <strong>{isHi ? 'रोबोट:' : 'Robot:'}</strong> {selectedJob.claimed_by_robot_id || (isHi ? 'नियत नहीं' : 'Unassigned')}</div>
              {selectedJob.safe_error_description && (
                <div className="p-2 rounded bg-rose-50 border border-rose-200 text-rose-800">
                  <strong>{selectedJob.error_code}:</strong> {selectedJob.safe_error_description}
                </div>
              )}
              <div className="font-bold pt-1">{isHi ? 'निष्पादन समयरेखा:' : 'Structured Execution Timeline:'}</div>
              <div className="max-h-60 overflow-y-auto space-y-1.5 bg-slate-950 text-slate-100 p-3 rounded-lg font-mono text-[11px]">
                {(selectedJob.logs || []).map((l, i) => (
                  <div key={i}>
                    <span className="text-emerald-400">[{l.level}]</span> [{l.workflow_name}] {l.message}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-slate-500">
              {isHi
                ? 'लाइव निष्पादन लॉग व पेलोड देखने के लिए किसी भी स्वचालन जॉब पंक्ति पर क्लिक करें।'
                : 'Click any automation job row to inspect its live execution logs and payload.'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 2. Health Camps Admin CRUD
// ============================================================================

export function CampsAdminPage() {
  const { language } = useAuth();
  const isHi = language === 'hi';
  const [camps, setCamps] = useState([]);
  const [form, setForm] = useState({
    name: '',
    location: '',
    city: '',
    camp_date: new Date().toISOString().slice(0, 10),
    start_time: '09:00',
    end_time: '17:00',
    capacity: 200,
    description: '',
    status: 'REGISTRATION_OPEN',
  });

  const load = () => apiFetch('/api/v1/camps?page_size=50').then((r) => setCamps(r.items || [])).catch(() => {});
  useEffect(() => { load(); }, []);

  const createCamp = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/v1/camps', { method: 'POST', body: JSON.stringify({ ...form, capacity: Number(form.capacity) }) });
      setForm({
        name: '',
        location: '',
        city: '',
        camp_date: new Date().toISOString().slice(0, 10),
        start_time: '09:00',
        end_time: '17:00',
        capacity: 200,
        description: '',
        status: 'REGISTRATION_OPEN',
      });
      load();
    } catch (err) {
      alert(err.message);
    }
  };

  const setStatus = async (id, status) => {
    await apiFetch(`/api/v1/camps/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }).catch(() => {});
    load();
  };

  const CAMP_STATUS_ACTIONS = ['UPCOMING', 'REGISTRATION_OPEN', 'REGISTRATION_CLOSED'];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[#0B1F33] dark:text-white tracking-tight">
          {isHi ? 'स्वास्थ्य शिविर प्रबंधन' : 'Health Camp Management'}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          {isHi
            ? 'आगामी, पंजीकरण खुला या पंजीकरण बंद चुनें। शिविर के समय पर स्थिति स्वतः "जारी है" और समाप्ति पर "पूर्ण" हो जाती है।'
            : 'Select Upcoming, Registration Open, or Registration Closed. Camps switch automatically to In Progress during camp hours and Completed once the end time passes.'}
        </p>
      </div>

      <form
        onSubmit={createCamp}
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs items-end"
      >
        <div>
          <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">{isHi ? 'शिविर का नाम *' : 'Camp Name *'}</label>
          <input required placeholder={isHi ? 'जैसे लखनऊ नेत्र जांच शिविर' : 'e.g. Lucknow Eye Screening'} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-2 border rounded-xl" />
        </div>
        <div>
          <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">{isHi ? 'स्थान / स्थल *' : 'Location / Venue *'}</label>
          <input required placeholder={isHi ? 'सामुदायिक भवन / PHC' : 'Community Hall / PHC'} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} className="w-full px-3 py-2 border rounded-xl" />
        </div>
        <div>
          <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">{isHi ? 'शहर' : 'City'}</label>
          <input placeholder={isHi ? 'शहर' : 'City'} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="w-full px-3 py-2 border rounded-xl" />
        </div>
        <div>
          <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">{isHi ? 'प्रारंभिक स्थिति' : 'Initial Status'}</label>
          <select
            aria-label="Initial Camp Status"
            value={form.status}
            onChange={(e) => setForm({ ...form, status: e.target.value })}
            className="w-full px-3 py-2 border rounded-xl"
          >
            <option value="UPCOMING">{isHi ? 'आगामी' : 'Upcoming'}</option>
            <option value="REGISTRATION_OPEN">{isHi ? 'पंजीकरण खुला' : 'Registration Open'}</option>
            <option value="REGISTRATION_CLOSED">{isHi ? 'पंजीकरण बंद' : 'Registration Closed'}</option>
          </select>
        </div>
        <div>
          <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">{isHi ? 'शिविर तिथि *' : 'Camp Date *'}</label>
          <input required type="date" value={form.camp_date} onChange={(e) => setForm({ ...form, camp_date: e.target.value })} className="w-full px-3 py-2 border rounded-xl" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">{isHi ? 'प्रारंभ समय *' : 'Start Time *'}</label>
            <input required type="time" aria-label="Camp Start Time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} className="w-full px-2.5 py-2 border rounded-xl" />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">{isHi ? 'समाप्ति समय *' : 'End Time *'}</label>
            <input required type="time" aria-label="Camp End Time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} className="w-full px-2.5 py-2 border rounded-xl" />
          </div>
        </div>
        <div>
          <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">{isHi ? 'क्षमता *' : 'Capacity *'}</label>
          <input required type="number" min={10} value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} className="w-full px-3 py-2 border rounded-xl" />
        </div>
        <div className="flex justify-end">
          <button type="submit" className="w-full px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer">
            {isHi ? 'स्वास्थ्य शिविर बनाएं' : 'Create Health Camp'}
          </button>
        </div>
      </form>

      <div className="space-y-3">
        {camps.map((c) => (
          <div
            key={c.id}
            className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] flex flex-wrap items-center justify-between gap-3 text-xs"
          >
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-sm text-[#0B1F33] dark:text-white">{c.name}</span>
                <StatusPill status={c.status} />
              </div>
              <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                {c.location} • {c.camp_date} ({c.start_time}–{c.end_time}) • {c.registrations_count}/{c.capacity} {isHi ? 'पंजीकृत' : 'registered'}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {CAMP_STATUS_ACTIONS.map((st) => {
                const isCurrent = c.status === st;
                return (
                  <button
                    key={st}
                    type="button"
                    disabled={isCurrent}
                    onClick={() => setStatus(c.id, st)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                      isCurrent
                        ? 'bg-[#0B1F33] text-white border-[#0B1F33] cursor-default'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer'
                    }`}
                  >
                    {formatStatusLabel(st, language)}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================================
// 4. Analytics, Report Exports & AI Camp Copilot
// ============================================================================

export function AnalyticsAndCopilotPage() {
  const { language } = useAuth();
  const isHi = language === 'hi';
  const [analytics, setAnalytics] = useState(null);

  const loadAnalytics = () => {
    apiFetch('/api/v1/analytics/overview').then(setAnalytics).catch(() => {});
  };

  useEffect(() => { loadAnalytics(); }, []);

  const s = analytics?.summary || {};
  const totalRegs = s.total_registrations || 0;
  const checkInPct = totalRegs > 0 ? Math.round(((s.total_checked_in || 0) / totalRegs) * 1000) / 10 : 0;
  const rpaTotal = s.rpa_total_jobs || 0;
  const rpaSuccessPct = rpaTotal > 0 ? Math.round(((s.rpa_completed_jobs || 0) / rpaTotal) * 1000) / 10 : 100;
  const svcList = [...(analytics?.service_distribution || [])].sort((a, b) => b.count - a.count);
  const totalAge = (analytics?.age_distribution || []).reduce((acc, a) => acc + (a.count || 0), 0);
  const svcBarColors = ['bg-emerald-600', 'bg-[#0B1F33]', 'bg-sky-600', 'bg-teal-500', 'bg-indigo-500'];
  const defaultSummary = isHi
    ? `आज (${s.date || 'सक्रिय'}), ${s.total_camps ?? 0} शिविरों में कुल ${totalRegs} प्रतिभागी पंजीकृत हैं, ${s.total_checked_in ?? 0} चेक-इन (${checkInPct}%) हुए हैं और ${rpaTotal} में से ${s.rpa_completed_jobs ?? 0} UiPath जॉब पूर्ण हैं।`
    : `Today (${s.date || 'active'}), ${totalRegs} participant(s) are registered across ${s.total_camps ?? 0} camp(s) with ${s.total_checked_in ?? 0} check-ins (${checkInPct}%) and ${s.rpa_completed_jobs ?? 0}/${rpaTotal} UiPath jobs completed.`;

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-[#0B1F33] dark:text-white tracking-tight">
              {isHi ? 'संचालन एवं एनालिटिक्स अवलोकन' : 'Operations & Analytics Overview'}
            </h1>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> {isHi ? 'लाइव' : 'Live'} • {s.date || (isHi ? 'आज' : 'Today')}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {isHi
              ? 'रियल-टाइम पंजीकरण आंकड़े, शिविर उपस्थिति, दवा पालन दर और UiPath RPA निष्पादन।'
              : 'Real-time registration telemetry, camp attendance, medication adherence, and UiPath RPA execution.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => downloadProtectedFile('/api/v1/reports/camp.xlsx', 'CampPulse_Report.xlsx')} className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-sm">
            <Download className="w-3.5 h-3.5" /> {isHi ? 'Excel निर्यात' : 'Export Excel'}
          </button>
          <button type="button" onClick={() => downloadProtectedFile('/api/v1/reports/camp.pdf', 'CampPulse_Summary.pdf')} className="px-3.5 py-2 rounded-xl bg-[#0B1F33] hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-sm">
            <FileText className="w-3.5 h-3.5" /> {isHi ? 'PDF सारांश' : 'PDF Summary'}
          </button>
          <button type="button" onClick={() => downloadProtectedFile('/api/v1/reports/registrations.csv', 'CampPulse_Registrations.csv')} className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{isHi ? 'कुल पंजीकरण' : 'Total Registrations'}</span>
            <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200/60 dark:border-sky-800 flex items-center justify-center text-sky-700 dark:text-sky-300">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="text-3xl font-bold text-[#0B1F33] dark:text-white tabular-nums">{totalRegs}</div>
            <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium mt-1">
              {isHi
                ? `${s.total_camps ?? 0} शिविरों में आज ${s.today_registrations ?? 0} पंजीकरण`
                : `${s.today_registrations ?? 0} today across ${s.total_camps ?? 0} camp(s)`}
            </p>
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{isHi ? 'चेक-इन उपस्थिति' : 'Checked-In Attendance'}</span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/60 dark:border-emerald-800 flex items-center justify-center text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="text-3xl font-bold text-[#0B1F33] dark:text-white tabular-nums">{s.total_checked_in ?? 0}</div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {isHi
                ? `${checkInPct}% चेक-इन दर • ${s.waiting_queue_count ?? 0} कतार में`
                : `${checkInPct}% check-in rate • ${s.waiting_queue_count ?? 0} in live queue`}
            </p>
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{isHi ? 'दवा पालन दर' : 'Medication Adherence'}</span>
            <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/60 dark:border-teal-800 flex items-center justify-center text-teal-700 dark:text-teal-300">
              <Pill className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="text-3xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">{analytics?.global_adherence_pct ?? 100}%</div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {isHi
                ? `${analytics?.prescription_stats?.total ?? 0} में से ${analytics?.prescription_stats?.verified ?? 0} सक्रिय पर्चे`
                : `${analytics?.prescription_stats?.verified ?? 0} of ${analytics?.prescription_stats?.total ?? 0} active prescriptions`}
            </p>
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{isHi ? 'UiPath RPA पूर्ण जॉब्स' : 'UiPath RPA Jobs Completed'}</span>
            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/60 dark:border-indigo-800 flex items-center justify-center text-indigo-700 dark:text-indigo-300">
              <Bot className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="text-3xl font-bold text-[#0B1F33] dark:text-white tabular-nums">
              {s.rpa_completed_jobs ?? 0} <span className="text-base font-normal text-slate-400">/ {rpaTotal}</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {isHi
                ? `${rpaSuccessPct}% सफलता दर • ${s.rpa_failed_jobs ?? 0} असफल`
                : `${rpaSuccessPct}% success rate • ${s.rpa_failed_jobs ?? 0} failed`}
            </p>
          </div>
        </div>
      </div>

      {/* Middle Bento Row: Department Service Breakdown + Camp & Age Demographics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#0B1F33] dark:text-white">{isHi ? 'विभागवार सेवा विवरण' : 'Department Service Breakdown'}</h2>
              <span className="text-xs font-semibold text-slate-500 tabular-nums">{totalRegs} {isHi ? 'कुल' : 'Total'}</span>
            </div>

            {svcList.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">{isHi ? 'अभी कोई पंजीकरण दर्ज नहीं है।' : 'No registrations recorded yet.'}</p>
            ) : (
              <div className="space-y-3.5">
                {svcList.map((row, idx) => {
                  const pct = totalRegs > 0 ? Math.round((row.count / totalRegs) * 1000) / 10 : 0;
                  return (
                    <div key={row.name} className="space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-slate-700 dark:text-slate-300">{row.name}</span>
                        <span className="tabular-nums font-bold text-[#0B1F33] dark:text-white">
                          {row.count} <span className="font-normal text-slate-400">({pct}%)</span>
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div className={`h-full rounded-full ${svcBarColors[idx % svcBarColors.length]}`} style={{ width: `${Math.max(4, pct)}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500">
            <span>{isHi ? 'सर्वाधिक मांग:' : 'Highest demand:'} <strong className="text-slate-700 dark:text-slate-200">{svcList[0]?.name || (isHi ? 'अभी कोई नहीं' : 'None yet')}</strong></span>
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">{isHi ? 'लाइव अपडेट' : 'Updated live'}</span>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#0B1F33] dark:text-white">{isHi ? 'शिविर उपस्थिति व आयु वर्ग' : 'Camp Attendance & Age Demographics'}</h2>
              <span className="text-xs text-slate-500">{(s.camp_breakdown || []).length} {isHi ? 'स्वास्थ्य शिविर' : 'Health Camps'}</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <th className="py-2 pr-3">{isHi ? 'स्वास्थ्य शिविर' : 'Health Camp'}</th>
                    <th className="py-2 px-3">{isHi ? 'स्थिति' : 'Status'}</th>
                    <th className="py-2 px-3 text-right">{isHi ? 'पंजीकृत' : 'Registered'}</th>
                    <th className="py-2 pl-3 text-right">{isHi ? 'चेक-इन' : 'Checked In'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(s.camp_breakdown || []).map((c) => (
                    <tr key={c.camp}>
                      <td className="py-2.5 pr-3 font-medium text-slate-800 dark:text-slate-200">{c.camp}</td>
                      <td className="py-2.5 px-3"><StatusPill status={c.status} /></td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-slate-700 dark:text-slate-300">{c.registrations}</td>
                      <td className="py-2.5 pl-3 text-right tabular-nums font-bold text-emerald-700 dark:text-emerald-400">{c.checked_in}</td>
                    </tr>
                  ))}
                  {(s.camp_breakdown || []).length === 0 && (
                    <tr><td colSpan={4} className="py-4 text-center text-slate-400">{isHi ? 'अभी कोई स्वास्थ्य शिविर नहीं है।' : 'No health camps configured yet.'}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Age Group Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2">
            {(analytics?.age_distribution || []).map((ag) => {
              const pct = totalAge > 0 ? Math.round((ag.count / totalAge) * 1000) / 10 : 0;
              return (
                <div key={ag.group} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{ag.group} {isHi ? 'वर्ष' : 'yrs'}</div>
                  <div className="text-lg font-bold text-[#0B1F33] dark:text-white tabular-nums mt-0.5">{pct}%</div>
                  <div className="text-[10px] text-slate-400 tabular-nums">{ag.count} {isHi ? 'प्रतिभागी' : 'participant(s)'}</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom Bento Row: System & Camp Status + Live Operational Summary */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0B1F33] dark:text-white">{isHi ? 'सिस्टम एवं शिविर स्थिति' : 'System & Camp Status'}</h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{defaultSummary}</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              {isHi ? '3 सक्रिय' : '3 Active'}
            </span>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('camppulse:open-assistant'))}
              className="px-3.5 py-1.5 rounded-xl bg-[#0B1F33] hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
              <span>{isHi ? 'AI शिविर कोपायलट खोलें' : 'Ask AI Camp Copilot'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-2">
            <div>
              <div className="font-bold text-slate-900 dark:text-white">{isHi ? 'परामर्श एवं कतार प्रबंधन' : 'Clinical Consultations & Queue'}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {isHi
                  ? `${s.completed_consultations ?? 0} पूर्ण • ${s.waiting_queue_count ?? 0} प्रतीक्षारत`
                  : `${s.completed_consultations ?? 0} completed • ${s.waiting_queue_count ?? 0} waiting`}
              </div>
            </div>
            <StatusPill status="ONLINE" />
          </div>

          <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900 flex items-center justify-between gap-2">
            <div>
              <div className="font-bold text-emerald-950 dark:text-emerald-200">{isHi ? 'UiPath Excel सिंक' : 'UiPath Excel Sync'}</div>
              <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
                {isHi
                  ? `${s.registrations_needing_review ?? 0} समीक्षा लंबित • ${rpaSuccessPct}% जॉब पूर्ण`
                  : `${s.registrations_needing_review ?? 0} pending review • ${rpaSuccessPct}% job completion`}
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-white dark:bg-emerald-900 border border-emerald-200 text-emerald-700 dark:text-emerald-200 text-[10px] font-bold">
              {isHi ? 'स्वस्थ' : 'Healthy'}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-sky-50/60 dark:bg-sky-950/30 border border-sky-200/80 dark:border-sky-900 flex items-center justify-between gap-2">
            <div>
              <div className="font-bold text-sky-950 dark:text-sky-200">{isHi ? 'पर्चा विश्लेषण प्रणाली' : 'Prescription Intelligence'}</div>
              <div className="text-[11px] text-sky-700 dark:text-sky-300">
                {isHi
                  ? `${analytics?.prescription_stats?.total ?? 0} पर्चे प्रबंधित`
                  : `${analytics?.prescription_stats?.total ?? 0} prescription(s) managed cleanly`}
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-white dark:bg-sky-900 border border-sky-200 text-sky-700 dark:text-sky-200 text-[10px] font-bold">
              {isHi ? 'सक्रिय' : 'Active'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 5. Users, Roles, Audit Logs & Provider Readiness
// ============================================================================

export function UsersAndAuditPage() {
  const { user, language } = useAuth();
  const isHi = language === 'hi';
  const [users, setUsers] = useState([]);
  const [audits, setAudits] = useState([]);
  const [providers, setProviders] = useState(null);
  const [camps, setCamps] = useState([]);
  const [docForm, setDocForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    password: '',
    specialty: 'General Medicine',
    camp_id: '',
  });
  const [docSaving, setDocSaving] = useState(false);
  const [docMsg, setDocMsg] = useState('');
  const [docErr, setDocErr] = useState('');
  const [editingSpecId, setEditingSpecId] = useState(null);
  const [editingSpecVal, setEditingSpecVal] = useState('');
  const [specSaving, setSpecSaving] = useState(false);
  const [smtpForm, setSmtpForm] = useState({
    enabled: true,
    host: '',
    port: 587,
    security: 'STARTTLS',
    username: '',
    password: '',
    from_email: '',
    from_name: 'CampPulse AI',
    has_password: false,
    configured: false,
    source: 'UNCONFIGURED',
  });
  const [smtpSaving, setSmtpSaving] = useState(false);
  const [smtpMsg, setSmtpMsg] = useState('');
  const [smtpErr, setSmtpErr] = useState('');
  const [testEmail, setTestEmail] = useState('');
  const [testingEmail, setTestingEmail] = useState(false);

  const SPECIALTY_PRESETS = [
    'General Medicine',
    'Cardiology / Blood Pressure',
    'Ophthalmology / Eye Care',
    'Diabetology / Diabetes Care',
    'Dentistry / Dental Care',
    'Pediatrics',
    'Orthopedics',
  ];

  const load = () => {
    apiFetch('/api/v1/users').then((res) => setUsers(Array.isArray(res) ? res : [])).catch(() => {});
    apiFetch('/api/v1/audit?limit=40').then((res) => setAudits(Array.isArray(res) ? res : [])).catch(() => {});
    apiFetch('/api/v1/settings/providers').then(setProviders).catch(() => {});
    apiFetch('/api/v1/camps?page_size=100')
      .then((res) => setCamps(Array.isArray(res?.items) ? res.items : Array.isArray(res) ? res : []))
      .catch(() => {});
    apiFetch('/api/v1/settings/smtp')
      .then((cfg) => {
        if (cfg && typeof cfg === 'object') {
          setSmtpForm((prev) => ({
            ...prev,
            enabled: Boolean(cfg.enabled),
            host: cfg.host || '',
            port: Number(cfg.port || 587),
            security: cfg.security || 'STARTTLS',
            username: cfg.username || '',
            password: '',
            from_email: cfg.from_email || '',
            from_name: cfg.from_name || 'CampPulse AI',
            has_password: Boolean(cfg.has_password),
            configured: Boolean(cfg.configured),
            source: cfg.source || 'UNCONFIGURED',
          }));
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    load();
    if (user?.email && !testEmail) setTestEmail(user.email);
  }, []);

  const saveSmtpSettings = async (e) => {
    e.preventDefault();
    setSmtpSaving(true);
    setSmtpMsg('');
    setSmtpErr('');
    try {
      const saved = await apiFetch('/api/v1/settings/smtp', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: Boolean(smtpForm.enabled),
          host: smtpForm.host.trim(),
          port: Number(smtpForm.port || 587),
          security: smtpForm.security,
          username: smtpForm.username.trim(),
          password: smtpForm.password || undefined,
          from_email: smtpForm.from_email.trim(),
          from_name: smtpForm.from_name.trim() || 'CampPulse AI',
        }),
      });
      setSmtpForm((prev) => ({
        ...prev,
        password: '',
        has_password: Boolean(saved?.has_password),
        configured: Boolean(saved?.configured),
        source: saved?.source || 'ADMIN_SETTINGS',
      }));
      setSmtpMsg(
        isHi
          ? 'SMTP ईमेल सेटिंग्स सहेजी गईं। पंजीकरण, कतार कॉल, डिजिटल पर्चा व दवा रिमाइंडर ईमेल के लिए तैयार हैं।'
          : 'SMTP settings saved cleanly. Emails are now active for registration passes, queue calls, digital Rx, and dose reminders.'
      );
      apiFetch('/api/v1/settings/providers').then(setProviders).catch(() => {});
    } catch (err) {
      setSmtpErr(err.message);
    } finally {
      setSmtpSaving(false);
    }
  };

  const handleSendTestEmail = async () => {
    const target = (testEmail || '').trim();
    if (!target) return;
    setTestingEmail(true);
    setSmtpMsg('');
    setSmtpErr('');
    try {
      const res = await apiFetch('/api/v1/settings/smtp/test', {
        method: 'POST',
        body: JSON.stringify({ recipient_email: target }),
      });
      setSmtpMsg(
        isHi
          ? `टेस्ट ईमेल ${res.recipient} पर भेजा गया (${res.detail})।`
          : `Test email dispatched to ${res.recipient} (${res.detail}).`
      );
    } catch (err) {
      setSmtpErr(err.message);
    } finally {
      setTestingEmail(false);
    }
  };

  const handleCreateDoctor = async (e) => {
    e.preventDefault();
    setDocSaving(true);
    setDocMsg('');
    setDocErr('');
    try {
      const created = await apiFetch('/api/v1/users/doctors', {
        method: 'POST',
        body: JSON.stringify({
          full_name: docForm.full_name.trim(),
          email: docForm.email.trim(),
          phone: docForm.phone.trim() || null,
          password: docForm.password,
          specialty: docForm.specialty.trim() || 'General Medicine',
          camp_id: docForm.camp_id ? Number(docForm.camp_id) : null,
        }),
      });
      setDocMsg(
        isHi
          ? `विशेषज्ञ डॉक्टर खाता बनाया गया: ${created.full_name} (${created.specialty}) — अब चेक-इन पर इस विशेषज्ञ को मरीज़ सौंपे जा सकते हैं।`
          : `Created specialist doctor account ${created.full_name} (${created.specialty}) — ready for illness-matched patient check-in.`
      );
      setDocForm({
        full_name: '',
        email: '',
        phone: '',
        password: '',
        specialty: 'General Medicine',
        camp_id: '',
      });
      load();
    } catch (err) {
      setDocErr(err.message);
    } finally {
      setDocSaving(false);
    }
  };

  const handleSaveSpecialty = async (userId) => {
    if (!editingSpecVal.trim()) return;
    setSpecSaving(true);
    setDocErr('');
    try {
      await apiFetch(`/api/v1/users/${userId}/specialty`, {
        method: 'PATCH',
        body: JSON.stringify({ specialty: editingSpecVal.trim() }),
      });
      setEditingSpecId(null);
      setEditingSpecVal('');
      load();
    } catch (err) {
      setDocErr(err.message);
    } finally {
      setSpecSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-[#0B1F33] dark:text-white tracking-tight">
        {isHi ? 'उपयोगकर्ता, भूमिकाएँ, ऑडिट लॉग व SMTP ईमेल सेटिंग्स' : 'Users, Roles, Audit Logs & SMTP Settings'}
      </h1>

      {providers && (
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs shadow-[0_1px_3px_0_rgba(11,31,51,0.04)]">
          <div><strong>Groq AI:</strong> {providers.groq_llm_configured ? (isHi ? 'कॉन्फ़िगर' : 'Configured') : (isHi ? 'फ़ॉलबैक' : 'Fallback')}</div>
          <div><strong>Gemini Vision:</strong> {providers.gemini_vision_configured ? (isHi ? 'कॉन्फ़िगर' : 'Configured') : (isHi ? 'स्थानीय मोड' : 'Local Adapter Mode')}</div>
          <div><strong>SMTP Email:</strong> {providers.smtp_email_configured ? (isHi ? 'कॉन्फ़िगर' : 'Configured') : (isHi ? 'स्थानीय टेस्ट मोड' : 'Local Test Adapter')}</div>
          <div><strong>UiRobot.exe:</strong> {providers.uipath?.uipath_robot_available ? (isHi ? 'तैयार (v27.0.208)' : 'Ready (v27.0.208)') : (isHi ? 'अनुपलब्ध' : 'Missing')}</div>
        </div>
      )}

      {/* SMTP Configuration & Transactional Email Testing Card */}
      <form
        onSubmit={saveSmtpSettings}
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-5 space-y-4 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
              <Mail className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#0B1F33] dark:text-white">
                {isHi ? 'SMTP ईमेल सर्वर कॉन्फ़िगरेशन' : 'SMTP Email Server Configuration'}
              </h2>
              <p className="text-[11px] text-slate-500">
                {isHi
                  ? 'स्वास्थ्य पास पुष्टि, कतार कॉल अलर्ट, डिजिटल पर्चा, दवा रिमाइंडर और पासवर्ड सहायता ईमेल के लिए।'
                  : 'Used for Health Pass confirmations, queue call alerts, digital prescriptions, medication reminders, and password reset emails.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                smtpForm.configured
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                  : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
              }`}
            >
              {smtpForm.configured
                ? (isHi ? 'SMTP सक्रिय' : 'SMTP Active')
                : (isHi ? 'अकॉन्फ़िगर्ड (स्थानीय मोड)' : 'Not Configured (Local Mode)')}
            </span>
            <label className="flex items-center gap-1.5 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={smtpForm.enabled}
                onChange={(e) => setSmtpForm((f) => ({ ...f, enabled: e.target.checked }))}
              />
              <span>{isHi ? 'ईमेल सक्षम करें' : 'Enable Emails'}</span>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              {isHi ? 'SMTP होस्ट' : 'SMTP Host'}
            </label>
            <input
              placeholder="smtp.gmail.com"
              value={smtpForm.host}
              onChange={(e) => setSmtpForm((f) => ({ ...f, host: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              {isHi ? 'पोर्ट' : 'Port'}
            </label>
            <input
              type="number"
              min={1}
              max={65535}
              value={smtpForm.port}
              onChange={(e) => setSmtpForm((f) => ({ ...f, port: Number(e.target.value) }))}
              className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              {isHi ? 'सुरक्षा (TLS / SSL)' : 'Security Mode'}
            </label>
            <select
              value={smtpForm.security}
              onChange={(e) => {
                const sec = e.target.value;
                setSmtpForm((f) => ({
                  ...f,
                  security: sec,
                  port: sec === 'SSL' ? 465 : sec === 'STARTTLS' ? 587 : f.port,
                }));
              }}
              className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
            >
              <option value="STARTTLS">STARTTLS (Port 587)</option>
              <option value="SSL">SSL / TLS (Port 465)</option>
              <option value="NONE">None (Local Relay 1025)</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              {isHi ? 'प्रेषक नाम' : 'Sender Display Name'}
            </label>
            <input
              placeholder="CampPulse AI"
              value={smtpForm.from_name}
              onChange={(e) => setSmtpForm((f) => ({ ...f, from_name: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              {isHi ? 'SMTP यूज़रनेम / ईमेल' : 'SMTP Username / Email'}
            </label>
            <input
              placeholder="your-account@gmail.com"
              value={smtpForm.username}
              onChange={(e) => setSmtpForm((f) => ({ ...f, username: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              {isHi ? 'SMTP पासवर्ड / ऐप पासवर्ड' : 'SMTP Password / App Password'}
            </label>
            <input
              type="password"
              placeholder={smtpForm.has_password ? '•••••••• (Saved — leave blank to keep)' : 'Enter app password'}
              value={smtpForm.password}
              onChange={(e) => setSmtpForm((f) => ({ ...f, password: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              {isHi ? 'प्रेषक ईमेल (From Email)' : 'Sender Email (From Address)'}
            </label>
            <input
              placeholder="noreply@camppulse.org (defaults to SMTP username)"
              value={smtpForm.from_email}
              onChange={(e) => setSmtpForm((f) => ({ ...f, from_email: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
            />
          </div>
        </div>

        {(smtpMsg || smtpErr) && (
          <div
            className={`p-3 rounded-xl border text-xs font-medium ${
              smtpErr
                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
            }`}
          >
            {smtpErr || smtpMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800">
          <div className="text-[11px] text-slate-500">
            {isHi
              ? 'टिप: Gmail के लिए smtp.gmail.com (Port 587, STARTTLS) और 16-अंकों का Google App Password उपयोग करें।'
              : 'Tip: For Gmail use smtp.gmail.com (Port 587, STARTTLS) with a 16-character Google App Password.'}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="email"
              placeholder={isHi ? 'टेस्ट ईमेल प्राप्तकर्ता...' : 'Test recipient email...'}
              value={testEmail}
              onChange={(e) => setTestEmail(e.target.value)}
              className="px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950 text-xs w-56"
            />
            <button
              type="button"
              onClick={handleSendTestEmail}
              disabled={testingEmail || !testEmail.trim()}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 disabled:opacity-50 font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5 text-emerald-700" />
              <span>{testingEmail ? (isHi ? 'भेजा जा रहा है...' : 'Sending...') : (isHi ? 'टेस्ट ईमेल भेजें' : 'Send Test Email')}</span>
            </button>
            <button
              type="submit"
              disabled={smtpSaving}
              className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold cursor-pointer"
            >
              {smtpSaving ? (isHi ? 'सहेजा जा रहा है...' : 'Saving...') : (isHi ? 'SMTP सेटिंग्स सहेजें' : 'Save SMTP Settings')}
            </button>
          </div>
        </div>
      </form>

      {/* Create Specialist Doctor Account Card */}
      <form
        onSubmit={handleCreateDoctor}
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-5 space-y-4 text-xs"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800 flex items-center justify-center text-emerald-700 shrink-0">
              <Stethoscope className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-bold text-sm text-[#0B1F33] dark:text-white">
                {isHi ? 'विशेषज्ञ डॉक्टर खाता बनाएँ' : 'Create Specialist Doctor Account'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isHi
                  ? 'डॉक्टर की चिकित्सा विशेषज्ञता चुनें ताकि मरीज़ की बीमारी के अनुसार सही डॉक्टर के पास चेक-इन हो सके।'
                  : 'Create a Doctor login with a medical specialty so check-in routes patients directly to the matching specialist.'}
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-semibold text-[11px]">
            {isHi
              ? `${users.filter((u) => u.role === 'DOCTOR').length} डॉक्टर सक्रिय`
              : `${users.filter((u) => u.role === 'DOCTOR').length} Active Doctor(s)`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-slate-500 mr-1">
            {isHi ? 'प्रमुख विशेषज्ञताएँ:' : 'Quick Specialties:'}
          </span>
          {SPECIALTY_PRESETS.map((spec) => (
            <button
              key={spec}
              type="button"
              onClick={() => setDocForm((f) => ({ ...f, specialty: spec }))}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                docForm.specialty === spec
                  ? 'bg-emerald-700 border-emerald-700 text-white'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-500'
              }`}
            >
              {spec}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              {isHi ? 'डॉक्टर का पूरा नाम *' : 'Doctor Full Name *'}
            </label>
            <input
              required
              placeholder="Dr. Priya Sharma"
              value={docForm.full_name}
              onChange={(e) => setDocForm((f) => ({ ...f, full_name: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              {isHi ? 'चिकित्सा विशेषज्ञता *' : 'Medical Specialty *'}
            </label>
            <input
              required
              placeholder="e.g. Ophthalmology / Eye Care"
              value={docForm.specialty}
              onChange={(e) => setDocForm((f) => ({ ...f, specialty: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              {isHi ? 'ईमेल लॉगिन *' : 'Login Email *'}
            </label>
            <input
              required
              type="email"
              placeholder="doctor@camppulse.org"
              value={docForm.email}
              onChange={(e) => setDocForm((f) => ({ ...f, email: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              {isHi ? 'मोबाइल नंबर' : 'Mobile Number'}
            </label>
            <input
              placeholder="9811223344"
              value={docForm.phone}
              onChange={(e) => setDocForm((f) => ({ ...f, phone: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              {isHi ? 'अस्थायी पासवर्ड (कम से कम 6 अक्षर) *' : 'Account Password (min 6 chars) *'}
            </label>
            <input
              required
              type="password"
              minLength={6}
              placeholder="Set doctor login password"
              value={docForm.password}
              onChange={(e) => setDocForm((f) => ({ ...f, password: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              {isHi ? 'शिविर से संबद्ध करें (वैकल्पिक)' : 'Assign to Health Camp (Optional)'}
            </label>
            <select
              aria-label="Assign to Health Camp"
              value={docForm.camp_id}
              onChange={(e) => setDocForm((f) => ({ ...f, camp_id: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
            >
              <option value="">{isHi ? 'सभी शिविरों के लिए उपलब्ध' : 'Available Across All Camps'}</option>
              {camps.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.camp_date})
                </option>
              ))}
            </select>
          </div>
        </div>

        {(docMsg || docErr) && (
          <div
            className={`p-3 rounded-xl border text-xs font-medium ${
              docErr
                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
            }`}
          >
            {docErr || docMsg}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={docSaving}
            className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>{docSaving ? (isHi ? 'बनाया जा रहा है...' : 'Creating Doctor...') : (isHi ? 'डॉक्टर खाता बनाएँ' : 'Create Doctor Account')}</span>
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-2 text-xs">
          <h2 className="font-bold text-sm">{isHi ? `प्लेटफ़ॉर्म उपयोगकर्ता (${users.length})` : `Platform Users (${users.length})`}</h2>
          {users.map((u) => (
            <div key={u.id} className="p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-2">
              <div className="flex justify-between items-center gap-2">
                <div className="min-w-0">
                  <div className="font-bold flex flex-wrap items-center gap-1.5">
                    <span>{u.full_name}</span>
                    {u.role === 'DOCTOR' && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
                        {u.specialty || 'General Medicine'}
                      </span>
                    )}
                  </div>
                  <div className="text-slate-500 truncate">{u.email}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {u.role === 'DOCTOR' && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSpecId(editingSpecId === u.id ? null : u.id);
                        setEditingSpecVal(u.specialty || 'General Medicine');
                      }}
                      className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:border-emerald-600 cursor-pointer"
                    >
                      {isHi ? 'विशेषज्ञता बदलें' : 'Edit Specialty'}
                    </button>
                  )}
                  <StatusPill value={u.role} />
                </div>
              </div>
              {u.role === 'DOCTOR' && editingSpecId === u.id && (
                <div className="flex items-center gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <input
                    value={editingSpecVal}
                    onChange={(e) => setEditingSpecVal(e.target.value)}
                    placeholder="Specialty"
                    className="flex-1 px-2.5 py-1 border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-950 text-[11px]"
                  />
                  <button
                    type="button"
                    disabled={specSaving}
                    onClick={() => handleSaveSpecialty(u.id)}
                    className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    {specSaving ? '...' : (isHi ? 'सहेजें' : 'Save')}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-2 text-xs">
          <h2 className="font-bold text-sm">{isHi ? 'सुरक्षा ऑडिट लॉग (नवीनतम 40)' : 'Security Audit Trail (Latest 40)'}</h2>
          <div className="max-h-96 overflow-y-auto space-y-1.5">
            {audits.map((a) => (
              <div key={a.id} className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 text-[11px]">
                <span className="font-mono font-bold text-emerald-700">{a.action}</span> • {a.entity_type} ({a.entity_id || '--'}) • {a.actor_role}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
