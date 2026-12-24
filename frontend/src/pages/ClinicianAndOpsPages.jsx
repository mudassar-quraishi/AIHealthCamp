import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import jsQR from 'jsqr';
import {
  Activity, Camera, CheckCircle2, ClipboardList, Clock, Download, FileText, History,
  Minus, Pill, Plus, QrCode, RotateCw, Search, ShieldAlert, ShieldCheck, Stethoscope,
  Trash2, Upload, UserCheck, Users, X, XCircle
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch, downloadProtectedFile } from '../services/api';
import Badge from '../components/StatusBadge';

// ============================================================================
// 1. Side-by-Side Prescription Verification Workspace (Clinician / Pharmacist)
// ============================================================================

export function VerificationWorkspacePage() {
  const [rxs, setRxs] = useState([]);
  const [selectedRx, setSelectedRx] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [medRows, setMedRows] = useState([]);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = () => {
    apiFetch('/api/v1/prescriptions')
      .then((list) => {
        setRxs(list);
        if (!selectedRx && list.length > 0) {
          const target = list.find((r) => r.status === 'VERIFICATION_REQUIRED') || list[0];
          selectRx(target);
        }
      })
      .catch(() => {});
  };

  useEffect(() => { load(); }, []);

  const selectRx = (rx) => {
    setSelectedRx(rx);
    setZoom(1);
    setRotation(rx?.document?.rotation_degrees || 0);
    setNotes(rx?.verification_notes || '');
    setMedRows(
      (rx?.medicines || []).length > 0
        ? rx.medicines.map((m) => ({
            medicine_name: m.medicine_name || '',
            generic_name: m.generic_name || '',
            strength: m.strength || '',
            dosage: m.dosage || '1 Tablet',
            route: m.route || 'Oral',
            frequency: m.frequency || '',
            frequency_abbreviation: m.frequency_abbreviation || '',
            duration_days: m.duration_days || 5,
            duration_text: m.duration_text || '',
            meal_instruction: m.meal_instruction || 'AFTER_MEAL',
            special_instructions: m.special_instructions || '',
            uncertainty_reason: m.uncertainty_reason || '',
          }))
        : [
            {
              medicine_name: '',
              generic_name: '',
              strength: '',
              dosage: '1 Tablet',
              route: 'Oral',
              frequency: 'Once daily',
              frequency_abbreviation: 'OD',
              duration_days: 5,
              duration_text: '5 days',
              meal_instruction: 'AFTER_MEAL',
              special_instructions: '',
              uncertainty_reason: 'Manual transcription required',
            },
          ]
    );
  };

  const rotateSave = async () => {
    const next = (rotation + 90) % 360;
    setRotation(next);
    if (selectedRx?.document) {
      await apiFetch(`/api/v1/prescriptions/${selectedRx.id}/rotate`, {
        method: 'PATCH',
        body: JSON.stringify({ rotation_degrees: next }),
      }).catch(() => {});
    }
  };

  const submitVerify = async (action) => {
    if (!selectedRx) return;
    setBusy(true);
    setMsg('');
    try {
      const updated = await apiFetch(`/api/v1/prescriptions/${selectedRx.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          verification_notes: notes,
          medicines: action === 'APPROVE' ? medRows : [],
        }),
      });
      setMsg(`Prescription ${updated.prescription_uid} updated to ${updated.status} (Revision v${updated.version}).`);
      selectRx(updated);
      load();
    } catch (err) {
      setMsg(`Error: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">Doctor Prescription Verification Gate</h1>
          <p className="text-xs text-slate-500">Mandatory doctor verification before medicine explanations or medication schedules activate.</p>
        </div>
        <select
          value={selectedRx?.id || ''}
          onChange={(e) => {
            const found = rxs.find((r) => String(r.id) === e.target.value);
            if (found) selectRx(found);
          }}
          className="px-3 py-1.5 border rounded-lg text-xs bg-white dark:bg-slate-900"
        >
          {rxs.map((r) => (
            <option key={r.id} value={r.id}>
              {r.prescription_uid} — {r.status} ({r.doctor_name || 'Uploaded'})
            </option>
          ))}
        </select>
      </div>

      {msg && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold">{msg}</div>}

      {selectedRx ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Panel: Original Document Viewer */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between border-b pb-2">
              <span className="text-xs font-bold">Original Document ({selectedRx.document?.original_filename || 'Digital Rx'})</span>
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} className="p-1 rounded border cursor-pointer" title="Zoom Out"><Minus className="w-3.5 h-3.5" /></button>
                <span className="text-[11px] font-mono px-1">{Math.round(zoom * 100)}%</span>
                <button type="button" onClick={() => setZoom((z) => Math.min(2.5, z + 0.25))} className="p-1 rounded border cursor-pointer" title="Zoom In"><Plus className="w-3.5 h-3.5" /></button>
                <button type="button" onClick={rotateSave} className="p-1 rounded border cursor-pointer ml-1" title="Rotate 90 deg"><RotateCw className="w-3.5 h-3.5" /></button>
              </div>
            </div>

            <div className="flex-1 min-h-[380px] bg-slate-100 dark:bg-slate-950 rounded-lg overflow-auto flex items-center justify-center p-3">
              {selectedRx.document ? (
                selectedRx.document.mime_type === 'application/pdf' ? (
                  <iframe src={selectedRx.document.signed_url} title="Prescription PDF" className="w-full h-[380px] rounded border" />
                ) : (
                  <img
                    src={selectedRx.document.signed_url}
                    alt="Uploaded Prescription"
                    style={{ transform: `scale(${zoom}) rotate(${rotation}deg)`, transition: 'transform 150ms' }}
                    className="max-w-full max-h-[360px] object-contain rounded shadow"
                  />
                )
              ) : (
                <div className="text-xs text-slate-500 text-center space-y-1">
                  <FileText className="w-8 h-8 mx-auto text-slate-400" />
                  <p>Clinician-Authored Digital Prescription ({selectedRx.prescription_uid})</p>
                </div>
              )}
            </div>

            {selectedRx.extraction && (
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 text-[11px] space-y-1">
                <div><strong>Extraction Provider:</strong> {selectedRx.extraction.provider_used}</div>
                {selectedRx.extraction.uncertainty_flags?.length > 0 && (
                  <div className="text-amber-700 font-medium">Flags: {selectedRx.extraction.uncertainty_flags.join(' • ')}</div>
                )}
              </div>
            )}
          </div>

          {/* Right Panel: Structured Extraction Verification & Correction */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold">{selectedRx.prescription_uid}</span>
                <Badge status={selectedRx.status} />
              </div>
              <button
                type="button"
                onClick={() =>
                  setMedRows((prev) => [
                    ...prev,
                    { medicine_name: '', generic_name: '', strength: '', dosage: '1 Tablet', route: 'Oral', frequency: 'Once daily', frequency_abbreviation: 'OD', duration_days: 5, duration_text: '5 days', meal_instruction: 'AFTER_MEAL', special_instructions: '' },
                  ])
                }
                className="px-2.5 py-1 rounded-lg border text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Medicine Row
              </button>
            </div>

            <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
              {medRows.map((m, idx) => (
                <div key={idx} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                  {m.uncertainty_reason && (
                    <div className="p-2 rounded bg-amber-50 border border-amber-300 text-amber-900 text-[11px] flex items-center gap-1.5">
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                      <span>{m.uncertainty_reason}</span>
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      placeholder="Medicine Name *"
                      value={m.medicine_name}
                      onChange={(e) => {
                        const copy = [...medRows];
                        copy[idx].medicine_name = e.target.value;
                        setMedRows(copy);
                      }}
                      className="px-2.5 py-1.5 border rounded bg-white dark:bg-slate-900 font-semibold"
                    />
                    <input
                      placeholder="Strength (e.g. 5 mg)"
                      value={m.strength}
                      onChange={(e) => {
                        const copy = [...medRows];
                        copy[idx].strength = e.target.value;
                        setMedRows(copy);
                      }}
                      className="px-2.5 py-1.5 border rounded bg-white dark:bg-slate-900"
                    />
                    <input
                      placeholder="Dosage (e.g. 1 Tablet)"
                      value={m.dosage}
                      onChange={(e) => {
                        const copy = [...medRows];
                        copy[idx].dosage = e.target.value;
                        setMedRows(copy);
                      }}
                      className="px-2.5 py-1.5 border rounded bg-white dark:bg-slate-900"
                    />
                    <input
                      placeholder="Frequency (e.g. Twice daily)"
                      value={m.frequency}
                      onChange={(e) => {
                        const copy = [...medRows];
                        copy[idx].frequency = e.target.value;
                        setMedRows(copy);
                      }}
                      className="px-2.5 py-1.5 border rounded bg-white dark:bg-slate-900"
                    />
                    <select
                      value={m.frequency_abbreviation}
                      onChange={(e) => {
                        const copy = [...medRows];
                        copy[idx].frequency_abbreviation = e.target.value;
                        setMedRows(copy);
                      }}
                      className="px-2.5 py-1.5 border rounded bg-white dark:bg-slate-900"
                    >
                      <option value="">Abbrev (Optional)</option>
                      <option value="OD">OD (Once daily)</option>
                      <option value="BD">BD (Twice daily)</option>
                      <option value="TDS">TDS (3x daily)</option>
                      <option value="QID">QID (4x daily)</option>
                      <option value="HS">HS (Bedtime)</option>
                      <option value="SOS">SOS (As needed / PRN)</option>
                    </select>
                    <select
                      value={m.meal_instruction}
                      onChange={(e) => {
                        const copy = [...medRows];
                        copy[idx].meal_instruction = e.target.value;
                        setMedRows(copy);
                      }}
                      className="px-2.5 py-1.5 border rounded bg-white dark:bg-slate-900"
                    >
                      <option value="BEFORE_MEAL">Before Meal</option>
                      <option value="AFTER_MEAL">After Meal</option>
                      <option value="WITH_MEAL">With Meal</option>
                      <option value="BEDTIME">Bedtime</option>
                      <option value="ANY">Anytime</option>
                    </select>
                  </div>
                </div>
              ))}
            </div>

            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Reviewer clinical notes / verification comments..."
              className="w-full px-3 py-2 border rounded-lg text-xs"
            />

            <div className="flex flex-wrap justify-between items-center gap-3 pt-2 border-t">
              <div className="text-[11px] text-slate-400">
                Revisions recorded: {(selectedRx.revisions || []).length}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => submitVerify('REJECT')}
                  className="px-4 py-2 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <XCircle className="w-4 h-4" /> Reject / Request Re-upload
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => submitVerify('APPROVE')}
                  className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" /> Verify & Approve Rx
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="p-8 rounded-xl bg-white border text-center text-xs text-slate-500">No prescriptions available in queue.</div>
      )}
    </div>
  );
}

// ============================================================================
// 2. Staff QR Check-In & Live Department Queue + Public Display
// ============================================================================

export function StaffCheckInQueuePage() {
  const { user, language } = useAuth();
  const isHi = language === 'hi';
  const navigate = useNavigate();
  const [scanInput, setScanInput] = useState('');
  const [scanMsg, setScanMsg] = useState('');
  const [scanOk, setScanOk] = useState(null);
  const [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState([]);
  const [regs, setRegs] = useState([]);
  const [camps, setCamps] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [selectedCampId, setSelectedCampId] = useState('');
  const [rosterFilter, setRosterFilter] = useState('ALL');
  const [rosterSearch, setRosterSearch] = useState('');
  const [doctorSelections, setDoctorSelections] = useState({});
  const [cameraActive, setCameraActive] = useState(false);

  const fileInputRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const scanTimerRef = useRef(null);
  const scanningLockRef = useRef(false);

  const refresh = useCallback(() => {
    apiFetch('/api/v1/queue').then((d) => setQueue(Array.isArray(d) ? d : [])).catch(() => {});
    apiFetch('/api/v1/registrations').then((d) => setRegs(Array.isArray(d) ? d : [])).catch(() => {});
    apiFetch('/api/v1/camps?page_size=100')
      .then((d) => setCamps(Array.isArray(d?.items) ? d.items : Array.isArray(d) ? d : []))
      .catch(() => {});
    apiFetch('/api/v1/doctors').then((d) => setDoctors(Array.isArray(d) ? d : [])).catch(() => {});
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const stopCamera = useCallback(() => {
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const submitCheckInValue = useCallback(async (rawVal, options = {}) => {
    const val = (rawVal || '').trim();
    if (!val || scanningLockRef.current) return;
    scanningLockRef.current = true;
    setBusy(true);
    setScanMsg('');
    setScanOk(null);
    try {
      const payload = val.startsWith('CP2.') ? { qr_token: val } : { registration_code: val };
      if (options.camp_id) payload.camp_id = Number(options.camp_id);
      if (options.doctor_id) payload.doctor_id = Number(options.doctor_id);
      const res = await apiFetch('/api/v1/check-ins/scan', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setScanOk(true);
      const docTag = res.assigned_doctor_name
        ? ` • ${res.assigned_doctor_name}${res.assigned_doctor_specialty ? ` (${res.assigned_doctor_specialty})` : ''}`
        : '';
      setScanMsg(
        `Checked in ${res.patient_name} (${res.registration_code}) → Assigned Token ${res.token_number} (${res.department})${docTag}`
      );
      setScanInput('');
      refresh();
    } catch (err) {
      setScanOk(false);
      setScanMsg(`Check-in blocked: ${err.message}`);
    } finally {
      setBusy(false);
      scanningLockRef.current = false;
    }
  }, [refresh, selectedCampId]);

  const handleScan = async (e) => {
    e.preventDefault();
    await submitCheckInValue(scanInput);
  };

  const decodeImageClientSide = (file) =>
    new Promise((resolve) => {
      try {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result !== 'string') return resolve(null);
          const img = new Image();
          img.onload = () => {
            try {
              const canvas = document.createElement('canvas');
              canvas.width = img.naturalWidth || img.width;
              canvas.height = img.naturalHeight || img.height;
              const ctx = canvas.getContext('2d');
              if (!ctx || !canvas.width || !canvas.height) return resolve(null);
              ctx.drawImage(img, 0, 0);
              const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const code = jsQR(imageData.data, canvas.width, canvas.height);
              resolve(code?.data || null);
            } catch {
              resolve(null);
            }
          };
          img.onerror = () => resolve(null);
          img.src = reader.result;
        };
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      } catch {
        resolve(null);
      }
    });

  const handleQrFileUpload = async (file) => {
    if (!file) return;
    setScanMsg('');
    setScanOk(null);
    setBusy(true);

    try {
      // Try client-side QR image decode first when an image is uploaded
      if (file.type?.startsWith('image/')) {
        const clientDecoded = await decodeImageClientSide(file);
        if (clientDecoded) {
          setScanInput(clientDecoded);
          setBusy(false);
          await submitCheckInValue(clientDecoded);
          return;
        }
      }

      // PDF Health Passes & image server fallback go through OpenCV + PDF decoder
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch('/api/v1/check-ins/scan-upload', {
        method: 'POST',
        body: fd,
      });
      setScanOk(true);
      setScanMsg(`Checked in ${res.patient_name} (${res.registration_code}) → Assigned Token ${res.token_number} (${res.department})`);
      setScanInput('');
      refresh();
    } catch (err) {
      setScanOk(false);
      setScanMsg(`QR check-in failed: ${err.message}`);
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const startCamera = async () => {
    setScanMsg('');
    setScanOk(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setScanOk(false);
      setScanMsg('Camera access is not supported in this browser. Use Upload QR / Pass or enter the Registration ID.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
      });
      streamRef.current = stream;
      setCameraActive(true);

      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);

      const offscreen = document.createElement('canvas');
      const detector =
        typeof window !== 'undefined' && 'BarcodeDetector' in window
          ? new window.BarcodeDetector({ formats: ['qr_code'] })
          : null;

      scanTimerRef.current = setInterval(async () => {
        const video = videoRef.current;
        if (!video || video.readyState < 2 || !video.videoWidth || scanningLockRef.current) return;

        offscreen.width = video.videoWidth;
        offscreen.height = video.videoHeight;
        const ctx = offscreen.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, offscreen.width, offscreen.height);

        let decodedVal = null;
        if (detector) {
          try {
            const codes = await detector.detect(offscreen);
            if (codes?.[0]?.rawValue) decodedVal = codes[0].rawValue;
          } catch {
            // Fall through to jsQR
          }
        }

        if (!decodedVal) {
          try {
            const imgData = ctx.getImageData(0, 0, offscreen.width, offscreen.height);
            const code = jsQR(imgData.data, offscreen.width, offscreen.height);
            if (code?.data) decodedVal = code.data;
          } catch {
            // ignore single-frame error
          }
        }

        if (decodedVal) {
          stopCamera();
          setScanInput(decodedVal);
          submitCheckInValue(decodedVal);
        }
      }, 220);
    } catch {
      stopCamera();
      setScanOk(false);
      setScanMsg('Camera permission denied or no webcam found. Use Upload QR / Pass or enter the Registration ID.');
    }
  };

  const updateTokenStatus = async (tokenObj, status) => {
    setScanMsg('');
    setScanOk(null);
    try {
      const res = await apiFetch(`/api/v1/queue/${tokenObj.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setScanOk(true);
      if (status === 'IN_CONSULTATION' && user?.role === 'DOCTOR') {
        navigate(`/portal/doctor?tokenId=${tokenObj.id}`);
        return;
      }
      if (status === 'CALLED') {
        setScanMsg(
          res.notification_sent
            ? isHi
              ? `${tokenObj.patient_name} (${tokenObj.token_number}) को बुलाया गया — मरीज़ के पोर्टल पर लाइव सूचना भेज दी गई है।`
              : `Called ${tokenObj.patient_name} (${tokenObj.token_number}) — Live alert notification sent to patient portal.`
            : isHi
            ? `${tokenObj.patient_name} (${tokenObj.token_number}) की स्थिति "बुलाया गया" अपडेट हुई (इस पास से कोई मरीज़ लॉगिन खाता लिंक नहीं है)।`
            : `Called ${tokenObj.patient_name} (${tokenObj.token_number}) — Status updated (no linked patient login account on pass).`
        );
      } else {
        setScanMsg(
          isHi
            ? `टोकन ${tokenObj.token_number} की स्थिति अपडेट की गई: ${status}`
            : `Updated token ${tokenObj.token_number} (${tokenObj.patient_name}) status to ${status}.`
        );
      }
      refresh();
    } catch (err) {
      setScanOk(false);
      setScanMsg(err.message);
    }
  };

  const reassignQueueDoctor = async (tokenObj, newDoctorId) => {
    setScanMsg('');
    setScanOk(null);
    try {
      const res = await apiFetch(`/api/v1/queue/${tokenObj.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ assigned_doctor_id: Number(newDoctorId) }),
      });
      setScanOk(true);
      setScanMsg(
        isHi
          ? `टोकन ${tokenObj.token_number} (${tokenObj.patient_name}) को ${res.assigned_doctor_name || 'चयनित डॉक्टर'} को सौंपा गया।`
          : `Assigned token ${tokenObj.token_number} (${tokenObj.patient_name}) to ${res.assigned_doctor_name || 'selected specialist'}${res.assigned_doctor_specialty ? ` (${res.assigned_doctor_specialty})` : ''}.`
      );
      refresh();
    } catch (err) {
      setScanOk(false);
      setScanMsg(err.message);
    }
  };

  const selectedCamp = camps.find((c) => String(c.id) === String(selectedCampId)) || null;
  const campRegs = selectedCampId
    ? regs.filter((r) => String(r.camp_id) === String(selectedCampId))
    : regs;
  const filteredRegs = campRegs.filter((r) => {
    if (rosterFilter === 'PENDING' && r.status !== 'REGISTERED') return false;
    if (rosterFilter === 'CHECKED_IN' && !['CHECKED_IN', 'WAITING', 'CALLED', 'IN_CONSULTATION'].includes(r.queue_status || r.status)) {
      return false;
    }
    if (rosterFilter === 'COMPLETED' && !['COMPLETED', 'CONSULTATION_COMPLETED'].includes(r.queue_status || r.status)) {
      return false;
    }
    if (rosterSearch.trim()) {
      const q = rosterSearch.trim().toLowerCase();
      const hay = `${r.registration_code || ''} ${r.request_id || ''} ${r.full_name || ''} ${r.mobile_number || ''} ${r.health_service || ''} ${r.symptoms || ''} ${r.camp_name || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const visibleQueue = selectedCampId
    ? queue.filter((t) => !t.camp_id || String(t.camp_id) === String(selectedCampId))
    : queue;

  const resolveRecommendedDoctorId = (reg) => {
    const key = reg.registration_code || reg.request_id || String(reg.id);
    if (doctorSelections[key]) return doctorSelections[key];
    if (reg.recommended_doctor?.id) return String(reg.recommended_doctor.id);
    const campDocs = doctors.filter(
      (d) => !Array.isArray(d.assigned_camp_ids) || d.assigned_camp_ids.length === 0 || d.assigned_camp_ids.includes(reg.camp_id)
    );
    const pool = campDocs.length ? campDocs : doctors;
    return pool[0] ? String(pool[0].id) : '';
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[#0B1F33] dark:text-white tracking-tight">
          {isHi ? 'शिविर रोगी चेक-इन, विशेषज्ञ रूटिंग व लाइव कतार' : 'Camp Check-In Roster, Specialist Routing & Live Queue'}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          {isHi
            ? 'स्वास्थ्य शिविर चुनें, सभी पंजीकृत रोगियों की सूची देखें और बीमारी के अनुसार विशेषज्ञ डॉक्टर के पास सीधे चेक-इन करें।'
            : 'Select a health camp to view every registered patient, verify illness details, and check patients in directly to their matching specialist doctor.'}
        </p>
      </div>

      {/* Complete List of All Health Camps */}
      {camps.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0B1F33] dark:text-white">
              {isHi ? `सभी स्वास्थ्य शिविर (${camps.length})` : `All Health Camps (${camps.length})`}
            </h2>
            <span className="text-[11px] text-slate-500">
              {isHi ? 'रोगियों की सूची फ़िल्टर करने के लिए शिविर चुनें' : 'Click a camp to view its complete patient roster & queue'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => setSelectedCampId('')}
              className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                selectedCampId === ''
                  ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40 ring-1 ring-emerald-500/30'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-xs text-[#0B1F33] dark:text-white">
                  {isHi ? 'सभी शिविर' : 'All Health Camps'}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-bold">
                  {camps.length}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                {regs.length} {isHi ? 'कुल पंजीकृत' : 'Total Registered'} • {regs.filter((r) => r.status === 'REGISTERED').length} {isHi ? 'प्रतीक्षारत' : 'Awaiting Check-In'}
              </div>
            </button>

            {camps.map((c) => {
              const cRegs = regs.filter((r) => String(r.camp_id) === String(c.id));
              const cPending = cRegs.filter((r) => r.status === 'REGISTERED').length;
              const cChecked = cRegs.length - cPending;
              const isActive = String(selectedCampId) === String(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCampId(String(c.id))}
                  className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                    isActive
                      ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40 ring-1 ring-emerald-500/30'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-bold text-xs text-[#0B1F33] dark:text-white line-clamp-1">{c.name}</span>
                    <Badge status={c.status} />
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 line-clamp-1">
                    {c.camp_date} • {c.location}
                  </div>
                  <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 mt-1.5">
                    {cRegs.length} {isHi ? 'पंजीकृत' : 'Registered'} • {cPending} {isHi ? 'बाकी' : 'Waiting'} • {cChecked} {isHi ? 'चेक-इन' : 'In'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Hidden File Input for QR Image / Pass PDF Upload */}
      <input
        ref={fileInputRef}
        type="file"
        aria-label="Upload QR image or Health Pass PDF"
        accept=".png,.jpg,.jpeg,.webp,.pdf,image/*,application/pdf"
        onChange={(e) => handleQrFileUpload(e.target.files?.[0])}
        className="sr-only"
      />

      {/* QR Scanner Input + Camera + File Upload Controls */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const f = e.dataTransfer?.files?.[0];
          if (f) handleQrFileUpload(f);
        }}
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold text-[#0B1F33] dark:text-white flex items-center gap-1.5">
            <QrCode className="w-4 h-4 text-emerald-700" />
            <span>{isHi ? 'QR पास चेक-इन (कैमरा, PDF/इमेज या पंजीकरण ID)' : 'QR Pass Check-In (Camera, PDF/Image or Registration ID)'}</span>
          </h2>
        </div>
        <form onSubmit={handleScan} className="flex flex-wrap gap-2.5 items-center">
          <QrCode className="w-5 h-5 text-emerald-700 shrink-0" />
          <input
            value={scanInput}
            onChange={(e) => setScanInput(e.target.value)}
            placeholder={
              isHi
                ? 'कैमरे से स्कैन करें, QR/PDF अपलोड करें या पंजीकरण ID लिखें (जैसे HC20260001)...'
                : 'Scan with camera, upload QR/PDF, or enter Registration ID (e.g. HC20260001)...'
            }
            className="flex-1 min-w-[220px] px-3.5 py-2 border rounded-xl text-xs"
          />
          <button
            type="button"
            onClick={cameraActive ? stopCamera : startCamera}
            className={`px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              cameraActive
                ? 'bg-rose-50 border-rose-200 text-rose-700'
                : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-[#0B1F33] dark:text-slate-200 hover:bg-slate-100'
            }`}
          >
            <Camera className="w-4 h-4" />
            <span>{cameraActive ? (isHi ? 'कैमरा बंद करें' : 'Close Camera') : (isHi ? 'कैमरा खोलें' : 'Open Camera')}</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 text-[#0B1F33] dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>{isHi ? 'QR / पास अपलोड करें' : 'Upload QR / Pass'}</span>
          </button>
          <button
            type="submit"
            disabled={busy || !scanInput.trim()}
            className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
          >
            {busy ? (isHi ? 'चेक-इन हो रहा है...' : 'Checking In...') : (isHi ? 'सत्यापित कर चेक-इन करें' : 'Verify & Check In')}
          </button>
        </form>

        {/* Live Camera QR Scanner Preview */}
        {cameraActive && (
          <div className="p-4 rounded-xl bg-[#0B1F33] text-white flex flex-col items-center gap-3">
            <div className="flex items-center justify-between w-full max-w-md text-xs">
              <span className="font-semibold text-emerald-300 flex items-center gap-1.5">
                <Camera className="w-4 h-4 animate-pulse" /> {isHi ? 'मरीज़ के QR हेल्थ पास की ओर कैमरा रखें' : "Point camera at patient's QR Health Pass"}
              </span>
              <button
                type="button"
                onClick={stopCamera}
                className="p-1 rounded hover:bg-white/10 text-slate-300 cursor-pointer"
                title={isHi ? 'कैमरा बंद करें' : 'Stop camera'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="relative w-full max-w-md aspect-video rounded-xl overflow-hidden bg-black border-2 border-emerald-400/50">
              <video ref={videoRef} playsInline muted autoPlay className="w-full h-full object-cover" />
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <div className="w-40 h-40 rounded-xl border-2 border-emerald-400 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Complete Registered Patients Roster for Selected Camp */}
      {(regs.length > 0 || camps.length > 0) && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] overflow-hidden">
          <div className="p-4 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#0B1F33] dark:text-white">
                {selectedCamp
                  ? `${isHi ? 'पंजीकृत रोगी सूची' : 'Registered Patients'} — ${selectedCamp.name}`
                  : isHi
                  ? `सभी शिविरों के पंजीकृत रोगी (${campRegs.length})`
                  : `All Registered Patients (${campRegs.length})`}
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {isHi
                  ? 'प्रत्येक रोगी की बीमारी के अनुसार उपयुक्त विशेषज्ञ डॉक्टर स्वचालित चुना जाता है (आप चेक-इन से पहले बदल भी सकते हैं)।'
                  : 'Illness & symptoms automatically pre-match a specialist doctor. Confirm or change the specialist before clicking Check In.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={rosterSearch}
                  onChange={(e) => setRosterSearch(e.target.value)}
                  placeholder={isHi ? 'रोगी, ID, बीमारी खोजें...' : 'Search patient, ID, illness...'}
                  className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs w-52"
                />
              </div>
              <div className="flex gap-1 text-[11px] font-semibold">
                {[
                  { id: 'ALL', label: isHi ? 'सभी' : 'All' },
                  { id: 'PENDING', label: isHi ? 'चेक-इन बाकी' : 'Awaiting' },
                  { id: 'CHECKED_IN', label: isHi ? 'चेक-इन पूर्ण' : 'Checked In' },
                  { id: 'COMPLETED', label: isHi ? 'पूर्ण' : 'Done' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRosterFilter(tab.id)}
                    className={`px-2.5 py-1.5 rounded-lg border cursor-pointer ${
                      rosterFilter === tab.id
                        ? 'bg-[#0B1F33] text-white border-[#0B1F33]'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredRegs.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              {isHi ? 'इस शिविर या फ़िल्टर में कोई पंजीकृत रोगी नहीं मिला।' : 'No registered patients match this camp or filter.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800 border-b text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="p-3">{isHi ? 'रोगी व ID' : 'Patient & ID'}</th>
                    <th className="p-3">{isHi ? 'बीमारी व लक्षण' : 'Illness / Service & Symptoms'}</th>
                    <th className="p-3">{isHi ? 'विशेषज्ञ डॉक्टर चुनें' : 'Specialist Doctor'}</th>
                    <th className="p-3">{isHi ? 'स्थिति / टोकन' : 'Status / Token'}</th>
                    <th className="p-3 text-right">{isHi ? 'कार्रवाई' : 'Check-In Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredRegs.map((r) => {
                    const rowKey = r.registration_code || r.request_id || String(r.id);
                    const chosenDocId = resolveRecommendedDoctorId(r);
                    const isAwaiting = r.status === 'REGISTERED';
                    return (
                      <tr key={rowKey} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="p-3 align-top">
                          <div className="font-bold text-[#0B1F33] dark:text-white">{r.full_name}</div>
                          <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                            {r.registration_code || r.request_id}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {r.age ?? '—'}y / {r.gender || '—'} • {r.mobile_number}
                          </div>
                          {!selectedCampId && r.camp_name && (
                            <div className="text-[10px] text-slate-400 mt-0.5">{r.camp_name}</div>
                          )}
                        </td>

                        <td className="p-3 align-top">
                          <span className="inline-block px-2 py-0.5 rounded-full bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200 text-[11px] font-semibold">
                            {r.health_service || 'General Checkup'}
                          </span>
                          {r.symptoms && (
                            <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 max-w-xs">
                              {r.symptoms}
                            </div>
                          )}
                        </td>

                        <td className="p-3 align-top">
                          {isAwaiting ? (
                            <div className="space-y-1">
                              <select
                                aria-label={`Specialist for ${r.full_name}`}
                                value={chosenDocId}
                                onChange={(e) => setDoctorSelections((prev) => ({ ...prev, [rowKey]: e.target.value }))}
                                className="w-full min-w-[210px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
                              >
                                {doctors.length === 0 && <option value="">No active doctor available</option>}
                                {doctors.map((d) => (
                                  <option key={d.id} value={String(d.id)}>
                                    {d.full_name} — {d.specialty}
                                    {r.recommended_doctor?.id === d.id ? ' (Recommended)' : ''}
                                  </option>
                                ))}
                              </select>
                              {r.recommended_doctor && (
                                <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-medium">
                                  {isHi ? 'सुझाव:' : 'Matched:'} {r.recommended_doctor.specialty}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div>
                              <div className="font-semibold text-[#0B1F33] dark:text-white">
                                {r.assigned_doctor_name || (isHi ? 'अनियुक्त' : 'Unassigned')}
                              </div>
                              {r.assigned_doctor_specialty && (
                                <div className="text-[10px] text-emerald-700 dark:text-emerald-400">
                                  {r.assigned_doctor_specialty}
                                </div>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="p-3 align-top space-y-1">
                          <Badge status={r.queue_status || r.status} />
                          {r.token_number && (
                            <div className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                              {r.token_number}
                            </div>
                          )}
                        </td>

                        <td className="p-3 text-right align-top whitespace-nowrap">
                          {isAwaiting ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                submitCheckInValue(r.registration_code || r.request_id, {
                                  camp_id: r.camp_id,
                                  doctor_id: chosenDocId || undefined,
                                })
                              }
                              className="px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-[11px] font-bold cursor-pointer"
                            >
                              {isHi ? 'डॉक्टर के पास चेक-इन करें' : 'Check In to Specialist'}
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400 font-medium">
                              {isHi ? 'चेक-इन हो चुका' : 'Checked In'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {scanMsg && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold ${
            scanOk
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {scanMsg}
        </div>
      )}

      {/* Queue Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 dark:bg-slate-800 border-b text-[11px] uppercase text-slate-500">
            <tr>
              <th className="p-3">{isHi ? 'टोकन' : 'Token'}</th>
              <th className="p-3">{isHi ? 'रोगी' : 'Patient'}</th>
              <th className="p-3">{isHi ? 'विभाग / बीमारी' : 'Department'}</th>
              <th className="p-3">{isHi ? 'विशेषज्ञ डॉक्टर' : 'Specialist Doctor'}</th>
              <th className="p-3">{isHi ? 'प्राथमिकता' : 'Priority'}</th>
              <th className="p-3">{isHi ? 'अनुमानित प्रतीक्षा' : 'Est. Wait'}</th>
              <th className="p-3">{isHi ? 'स्थिति' : 'Status'}</th>
              <th className="p-3 text-right">{isHi ? 'कार्रवाई' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {visibleQueue.map((t) => (
              <tr key={t.id}>
                <td className="p-3 font-mono font-bold text-emerald-700">{t.token_number}</td>
                <td className="p-3 font-semibold">{t.patient_name} <span className="text-slate-400 font-normal">({t.registration_code})</span></td>
                <td className="p-3">{t.department_name}</td>
                <td className="p-3">
                  {doctors.length > 0 && ['WAITING', 'CALLED', 'CHECKED_IN'].includes(t.status) ? (
                    <select
                      aria-label={`Assign doctor for ${t.token_number}`}
                      value={t.assigned_doctor_id ? String(t.assigned_doctor_id) : ''}
                      onChange={(e) => reassignQueueDoctor(t, e.target.value)}
                      className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px]"
                    >
                      <option value="" disabled>{isHi ? 'डॉक्टर चुनें...' : 'Select Doctor...'}</option>
                      {doctors.map((d) => (
                        <option key={d.id} value={String(d.id)}>
                          {d.full_name} ({d.specialty})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div>
                      <div className="font-medium text-[#0B1F33] dark:text-slate-200">
                        {t.assigned_doctor_name || (isHi ? 'अनियुक्त' : 'Unassigned')}
                      </div>
                      {t.assigned_doctor_specialty && (
                        <div className="text-[10px] text-emerald-700 dark:text-emerald-400">{t.assigned_doctor_specialty}</div>
                      )}
                    </div>
                  )}
                </td>
                <td className="p-3">{t.priority_level}</td>
                <td className="p-3">{t.estimated_wait_minutes} {isHi ? 'मिनट' : 'min'}</td>
                <td className="p-3"><Badge status={t.status} /></td>
                <td className="p-3 text-right space-x-1 whitespace-nowrap">
                  {t.status === 'WAITING' && (
                    <button type="button" onClick={() => updateTokenStatus(t, 'CALLED')} className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer">
                      {isHi ? 'बुलाएं' : 'Call'}
                    </button>
                  )}
                  {t.status === 'CALLED' && (
                    <button type="button" onClick={() => updateTokenStatus(t, 'CALLED')} className="px-2.5 py-1 rounded border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 text-[11px] font-semibold cursor-pointer">
                      {isHi ? 'पुनः सूचना भेजें' : 'Notify Again'}
                    </button>
                  )}
                  {(t.status === 'CALLED' || t.status === 'WAITING') && (
                    <button type="button" onClick={() => updateTokenStatus(t, 'IN_CONSULTATION')} className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold cursor-pointer">
                      {isHi ? 'परामर्श शुरू' : 'Start Consult'}
                    </button>
                  )}
                  {t.status === 'IN_CONSULTATION' && (
                    <>
                      {user?.role === 'DOCTOR' && (
                        <button type="button" onClick={() => navigate(`/portal/doctor?tokenId=${t.id}`)} className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold cursor-pointer">
                          {isHi ? 'पर्चा लिखें' : 'Write Rx'}
                        </button>
                      )}
                      <button type="button" onClick={() => updateTokenStatus(t, 'COMPLETED')} className="px-2.5 py-1 rounded bg-slate-700 hover:bg-slate-800 text-white text-[11px] font-semibold cursor-pointer">
                        {isHi ? 'पूर्ण करें' : 'Complete'}
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ============================================================================
// 3. Doctor Consultation & Digital Rx Builder + Pharmacy Portal
// ============================================================================

export function DoctorConsultationPage() {
  const { user, language } = useAuth();
  const isHi = language === 'hi';
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTokenId = Number(searchParams.get('tokenId') || 0);
  const [queue, setQueue] = useState([]);
  const [patients, setPatients] = useState([]);
  const [formulary, setFormulary] = useState([]);
  const [queueFilter, setQueueFilter] = useState('ALL');
  const [queueScope, setQueueScope] = useState('ALL');
  const [queueSearch, setQueueSearch] = useState('');
  const [selectedToken, setSelectedToken] = useState(null);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [patientHistory, setPatientHistory] = useState(null);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [notes, setNotes] = useState('');
  const [recommendedTests, setRecommendedTests] = useState('');
  const [bp, setBp] = useState('120/80');
  const [followUp, setFollowUp] = useState('');
  const [meds, setMeds] = useState([
    { medicine_name: 'Pan-40', strength: '40 mg', dosage: '1 Tablet', frequency: 'Once daily before breakfast', frequency_abbreviation: 'OD', duration_days: 5, meal_instruction: 'BEFORE_MEAL' },
  ]);
  const [savedRx, setSavedRx] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [callBanner, setCallBanner] = useState('');
  const userPickedRef = useRef(false);
  const selectedTokenIdRef = useRef(null);
  const appliedUrlTokenIdRef = useRef(0);

  useEffect(() => {
    selectedTokenIdRef.current = selectedToken?.id || null;
  }, [selectedToken]);

  const load = useCallback(() => {
    Promise.all([
      apiFetch('/api/v1/queue').catch(() => []),
      apiFetch('/api/v1/patients').catch(() => []),
    ]).then(([qData, pData]) => {
      const qList = Array.isArray(qData) ? qData : [];
      const pList = Array.isArray(pData) ? pData : [];
      setQueue(qList);
      setPatients(pList);

      if (requestedTokenId > 0 && appliedUrlTokenIdRef.current !== requestedTokenId) {
        const requestedMatch = qList.find((q) => q.id === requestedTokenId);
        if (requestedMatch) {
          appliedUrlTokenIdRef.current = requestedTokenId;
          userPickedRef.current = true;
          setSelectedToken(requestedMatch);
          setSelectedProfileId(String(requestedMatch.patient_profile_id || ''));
          setChiefComplaint(requestedMatch.symptoms || '');
          return;
        }
      }

      const priorityOrder = { IN_CONSULTATION: 0, CALLED: 1, WAITING: 2, CHECKED_IN: 3 };
      const activeTokens = qList
        .filter((q) => Object.prototype.hasOwnProperty.call(priorityOrder, q.status))
        .sort((a, b) => (priorityOrder[a.status] - priorityOrder[b.status]) || ((a.sequence_num || 0) - (b.sequence_num || 0)));

      if (selectedTokenIdRef.current) {
        const refreshed = qList.find((q) => q.id === selectedTokenIdRef.current);
        if (refreshed) {
          setSelectedToken(refreshed);
          setSelectedProfileId(String(refreshed.patient_profile_id || ''));
          return;
        }
      }

      if (!userPickedRef.current) {
        if (activeTokens[0]) {
          setSelectedToken(activeTokens[0]);
          setSelectedProfileId(String(activeTokens[0].patient_profile_id || ''));
          setChiefComplaint((prev) => prev || activeTokens[0].symptoms || '');
          return;
        }
        if (pList[0]) {
          setSelectedProfileId(String(pList[0].id));
        }
      }
    });
  }, [requestedTokenId]);

  useEffect(() => {
    load();
    apiFetch('/api/v1/medicines/lookup')
      .then((res) => setFormulary(Array.isArray(res?.medicines) ? res.medicines.slice(0, 8) : []))
      .catch(() => {});
    const timer = setInterval(load, 10000);
    return () => clearInterval(timer);
  }, [load]);

  const targetProfileId = selectedToken?.patient_profile_id || (selectedProfileId ? Number(selectedProfileId) : patients[0]?.id);
  const activePatientObj = patients.find((p) => String(p.id) === String(targetProfileId));

  useEffect(() => {
    if (!targetProfileId) {
      setPatientHistory(null);
      return;
    }
    setHistoryExpanded(false);
    apiFetch(`/api/v1/patients/${targetProfileId}`)
      .then((detail) => {
        if (detail && typeof detail === 'object') setPatientHistory(detail);
      })
      .catch(() => setPatientHistory(null));
  }, [targetProfileId]);

  const updateQueuePatientStatus = async (qToken, nextStatus) => {
    setCallBanner('');
    try {
      const res = await apiFetch(`/api/v1/queue/${qToken.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      if (nextStatus === 'IN_CONSULTATION') {
        userPickedRef.current = true;
        setSelectedToken({ ...qToken, status: 'IN_CONSULTATION' });
        setSelectedProfileId(String(qToken.patient_profile_id || ''));
        setChiefComplaint(qToken.symptoms || '');
        setCallBanner(
          isHi
            ? `${qToken.patient_name} (${qToken.token_number}) के लिए परामर्श सक्रिय किया गया।`
            : `Started consultation for ${qToken.patient_name} (${qToken.token_number}).`
        );
      } else {
        setCallBanner(
          res.notification_sent
            ? isHi
              ? `${qToken.patient_name} (${qToken.token_number}) को बुलाया गया — मरीज़ को सूचना भेज दी गई।`
              : `Called ${qToken.patient_name} (${qToken.token_number}) — Notification sent to patient portal.`
            : isHi
            ? `${qToken.patient_name} (${qToken.token_number}) की स्थिति अपडेट की गई।`
            : `Updated queue status for ${qToken.patient_name} (${qToken.token_number}).`
        );
      }
      load();
    } catch (err) {
      setCallBanner(err.message);
    }
  };

  const applyQuickMedicine = (item) => {
    const brand = item.brand_name || item.medicine_name || '';
    if (!brand) return;
    const isAntacid = /pan|omez|pantoprazole|omeprazole/i.test(`${brand} ${item.generic_name || ''}`);
    const row = {
      medicine_name: brand,
      strength: item.strength || '',
      dosage: '1 Tablet',
      frequency: isAntacid ? 'Once daily before breakfast' : 'Twice daily',
      frequency_abbreviation: isAntacid ? 'OD' : 'BD',
      duration_days: 5,
      meal_instruction: isAntacid ? 'BEFORE_MEAL' : 'AFTER_MEAL',
    };
    const emptyIdx = meds.findIndex((m) => !m.medicine_name.trim());
    if (emptyIdx >= 0) {
      const next = [...meds];
      next[emptyIdx] = row;
      setMeds(next);
    } else {
      setMeds([...meds, row]);
    }
  };

  const activeQueueOptions = queue.filter(
    (q) => ['IN_CONSULTATION', 'CALLED', 'WAITING', 'CHECKED_IN'].includes(q.status) || selectedToken?.id === q.id
  );
  const rxSelectValue = selectedToken
    ? `token:${selectedToken.id}`
    : (targetProfileId ? `profile:${targetProfileId}` : '');
  const prescribingDisplayName = selectedToken?.patient_name || activePatientObj?.full_name || (isHi ? 'मरीज़ चुनें' : 'Select Patient');

  const waitingCount = queue.filter((q) => ['WAITING', 'CALLED', 'CHECKED_IN'].includes(q.status)).length;
  const inConsultCount = queue.filter((q) => q.status === 'IN_CONSULTATION').length;
  const completedCount = queue.filter((q) => ['COMPLETED', 'CONSULTATION_COMPLETED', 'PHARMACY_PENDING'].includes(q.status)).length;

  const filteredQueue = queue.filter((q) => {
    if (queueScope === 'MINE' && Number(q.assigned_doctor_id) !== Number(user?.id)) return false;
    const isDone = ['COMPLETED', 'CONSULTATION_COMPLETED', 'PHARMACY_PENDING', 'CANCELLED'].includes(q.status);
    if (queueFilter === 'ACTIVE' && isDone) return false;
    if (queueFilter === 'COMPLETED' && !isDone) return false;
    if (queueSearch.trim()) {
      const needle = queueSearch.trim().toLowerCase();
      const hay = `${q.token_number || ''} ${q.patient_name || ''} ${q.department_name || ''} ${q.symptoms || ''} ${q.assigned_doctor_name || ''} ${q.assigned_doctor_specialty || ''}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });

  const pastConsultations = Array.isArray(patientHistory?.consultations) ? patientHistory.consultations : [];
  const knownAllergies = patientHistory?.allergies || activePatientObj?.allergies;
  const activeMobile = activePatientObj?.mobile_number;
  const activeDemographics = selectedToken
    ? `${selectedToken.age ?? activePatientObj?.age ?? '—'}y / ${selectedToken.gender ?? activePatientObj?.gender ?? '—'}`
    : `${activePatientObj?.age ?? '—'}y / ${activePatientObj?.gender ?? '—'}`;

  const submitConsult = async (e) => {
    e.preventDefault();
    if (!targetProfileId || submitting) return;
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/v1/consultations', {
        method: 'POST',
        body: JSON.stringify({
          camp_id: selectedToken?.camp_id || 1,
          registration_id: selectedToken?.registration_id || null,
          queue_token_id: selectedToken?.id || null,
          patient_profile_id: Number(targetProfileId),
          chief_complaint: chiefComplaint.trim() || selectedToken?.symptoms || 'Routine camp checkup',
          vitals: { bp },
          clinical_notes: notes,
          diagnosis,
          recommended_tests: recommendedTests.trim() || null,
          follow_up_date: followUp || null,
          medicines: meds.filter((m) => m.medicine_name.trim()),
        }),
      });
      setSavedRx(res);
      setChiefComplaint('');
      setDiagnosis('');
      setNotes('');
      setRecommendedTests('');
      setFollowUp('');
      selectedTokenIdRef.current = null;
      setSelectedToken(null);
      userPickedRef.current = false;
      if (searchParams.get('tokenId')) {
        setSearchParams({}, { replace: true });
      }
      load();
    } catch (err) {
      alert(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0B1F33] dark:text-white tracking-tight">
            {isHi ? 'डॉक्टर क्लिनिकल डेस्क व डिजिटल पर्चा' : 'Doctor Clinical Desk & Digital Prescription'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {isHi
              ? 'कतार में आए मरीज़ों को देखें, पिछली जांच जांचें और सीधे उनके पोर्टल पर डिजिटल पर्चा व रिमाइंडर भेजें।'
              : 'Manage assigned queue visits, review patient history, and publish digital prescriptions directly to patient portals.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center gap-1.5">
            <Stethoscope className="w-3.5 h-3.5" />
            <span>
              {user?.full_name || (isHi ? 'कैंप डॉक्टर' : 'Camp Physician')}
              {user?.specialty ? ` • ${user.specialty}` : ''}
            </span>
          </div>
          <Link
            to="/portal/queue"
            className="px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 text-[#0B1F33] dark:text-slate-100 text-xs font-semibold flex items-center gap-1.5"
          >
            <ClipboardList className="w-3.5 h-3.5 text-emerald-700" />
            <span>{isHi ? 'लाइव कतार खोलें' : 'Live Patient Queue'}</span>
          </Link>
        </div>
      </div>

      {/* 4-Card Clinical KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] flex items-center justify-between">
          <div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{isHi ? 'प्रतीक्षारत / बुलाए गए' : 'Waiting / Called'}</div>
            <div className="text-2xl font-bold text-[#0B1F33] dark:text-white tabular-nums mt-1">{waitingCount}</div>
          </div>
          <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200/70 dark:border-amber-800 flex items-center justify-center text-amber-700 dark:text-amber-300">
            <Clock className="w-4 h-4" />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] flex items-center justify-between">
          <div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{isHi ? 'परामर्श जारी' : 'In Consultation'}</div>
            <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1">{inConsultCount}</div>
          </div>
          <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-800 flex items-center justify-center text-emerald-700 dark:text-emerald-300">
            <Activity className="w-4 h-4" />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] flex items-center justify-between">
          <div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{isHi ? 'पूर्ण परामर्श' : 'Completed Visits'}</div>
            <div className="text-2xl font-bold text-[#0B1F33] dark:text-white tabular-nums mt-1">{completedCount}</div>
          </div>
          <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200/70 dark:border-sky-800 flex items-center justify-center text-sky-700 dark:text-sky-300">
            <UserCheck className="w-4 h-4" />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] flex items-center justify-between">
          <div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{isHi ? 'पंजीकृत प्रोफ़ाइल' : 'Registered Profiles'}</div>
            <div className="text-2xl font-bold text-[#0B1F33] dark:text-white tabular-nums mt-1">{patients.length}</div>
          </div>
          <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 flex items-center justify-center text-[#0B1F33] dark:text-slate-300">
            <Users className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Confirmation Banner after Publishing Digital Rx */}
      {savedRx && (
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span className="font-bold text-emerald-900 dark:text-emerald-200">
              {isHi
                ? `परामर्श सहेजा गया! डिजिटल पर्चा ${savedRx.prescription_uid} सीधे ${savedRx.patient_name} के मरीज़ पोर्टल पर दवा रिमाइंडर के साथ भेज दिया गया।`
                : `Consultation recorded! Digital Rx ${savedRx.prescription_uid} sent directly to ${savedRx.patient_name}'s Patient Portal with medication reminder schedule ready.`}
            </span>
          </div>
          {savedRx.prescription_id && (
            <button
              type="button"
              onClick={() => downloadProtectedFile(`/api/v1/prescriptions/${savedRx.prescription_id}/pdf`, `${savedRx.prescription_uid}.pdf`)}
              className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> {isHi ? 'पर्चा PDF डाउनलोड करें' : 'Download Rx PDF'}
            </button>
          )}
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Assigned Queue & Patients Panel */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#0B1F33] dark:text-white flex items-center gap-1.5">
              <Stethoscope className="w-4 h-4 text-emerald-600" /> {isHi ? 'नियत कतार व मरीज़' : 'Assigned Queue & Patients'}
            </h2>
            <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
              {filteredQueue.length}
            </span>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={queueSearch}
              onChange={(e) => setQueueSearch(e.target.value)}
              placeholder={isHi ? 'टोकन, नाम या विभाग खोजें...' : 'Filter by token, name, or dept...'}
              className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800 text-xs outline-none focus:border-emerald-600"
            />
          </div>

          <div className="flex gap-1.5 text-[11px] font-semibold">
            {[
              { id: 'ALL', label: isHi ? `सभी कतार (${queue.length})` : `All Camp Queue (${queue.length})` },
              {
                id: 'MINE',
                label: isHi
                  ? `मेरे मरीज़ (${queue.filter((q) => Number(q.assigned_doctor_id) === Number(user?.id)).length})`
                  : `My Assigned (${queue.filter((q) => Number(q.assigned_doctor_id) === Number(user?.id)).length})`,
              },
            ].map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => setQueueScope(sc.id)}
                className={`flex-1 py-1.5 px-2 rounded-lg border transition-colors cursor-pointer ${
                  queueScope === sc.id
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50'
                }`}
              >
                {sc.label}
              </button>
            ))}
          </div>

          <div className="flex gap-1.5 text-[11px] font-semibold">
            {[
              { id: 'ALL', label: isHi ? `सभी (${queue.length})` : `All (${queue.length})` },
              { id: 'ACTIVE', label: isHi ? `सक्रिय (${waitingCount + inConsultCount})` : `Active (${waitingCount + inConsultCount})` },
              { id: 'COMPLETED', label: isHi ? `पूर्ण (${completedCount})` : `Completed (${completedCount})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setQueueFilter(tab.id)}
                className={`flex-1 py-1.5 px-2 rounded-lg border transition-colors cursor-pointer ${
                  queueFilter === tab.id
                    ? 'bg-[#0B1F33] text-white border-[#0B1F33]'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {callBanner && (
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 text-[11px] font-semibold">
              {callBanner}
            </div>
          )}

          <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-0.5">
            {filteredQueue.length === 0 ? (
              <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-xs text-slate-500">
                {isHi ? 'इस फ़िल्टर में कोई कतार टोकन नहीं मिला।' : 'No queue tokens match this view right now.'}
              </div>
            ) : (
              filteredQueue.map((q) => {
                const isSelected = selectedToken?.id === q.id;
                return (
                  <div
                    key={q.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      userPickedRef.current = true;
                      setSelectedToken(q);
                      setSelectedProfileId(String(q.patient_profile_id || ''));
                      setChiefComplaint(q.symptoms || '');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        userPickedRef.current = true;
                        setSelectedToken(q);
                        setSelectedProfileId(String(q.patient_profile_id || ''));
                        setChiefComplaint(q.symptoms || '');
                      }
                    }}
                    className={`w-full text-left p-3 rounded-xl border transition-all text-xs cursor-pointer ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40 ring-1 ring-emerald-500/30'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex justify-between items-center gap-2">
                      <div className="font-bold text-[#0B1F33] dark:text-white truncate">
                        <span className="font-mono text-emerald-700 dark:text-emerald-400">{q.token_number}</span> — {q.patient_name}
                      </div>
                      <Badge status={q.status} />
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      {q.department_name} • {q.age ?? '—'}y / {q.gender ?? '—'}
                      {q.estimated_wait_minutes > 0 && ` • ~${q.estimated_wait_minutes} min`}
                    </div>
                    {q.assigned_doctor_name && (
                      <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold ${
                            Number(q.assigned_doctor_id) === Number(user?.id)
                              ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {Number(q.assigned_doctor_id) === Number(user?.id)
                            ? isHi
                              ? `आपके लिए नियत (${q.assigned_doctor_specialty || 'Specialist'})`
                              : `Assigned to You (${q.assigned_doctor_specialty || 'Specialist'})`
                            : `${q.assigned_doctor_name}${q.assigned_doctor_specialty ? ` • ${q.assigned_doctor_specialty}` : ''}`}
                        </span>
                      </div>
                    )}
                    {q.symptoms && (
                      <div className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-300 bg-slate-100/80 dark:bg-slate-800 px-2 py-1 rounded-md line-clamp-1">
                        {isHi ? 'लक्षण:' : 'Symptoms:'} {q.symptoms}
                      </div>
                    )}
                    {['WAITING', 'CALLED'].includes(q.status) && (
                      <div className="flex items-center gap-1.5 mt-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            updateQueuePatientStatus(q, 'CALLED');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-semibold cursor-pointer"
                        >
                          {q.status === 'CALLED' ? (isHi ? 'पुनः बुलाएं' : 'Notify Again') : (isHi ? 'बुलाएं' : 'Call')}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            updateQueuePatientStatus(q, 'IN_CONSULTATION');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-semibold cursor-pointer"
                        >
                          {isHi ? 'परामर्श शुरू' : 'Start Consult'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Consultation & Digital Rx Builder */}
        <form
          onSubmit={submitConsult}
          className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-5 space-y-5 text-xs"
        >
          {/* Patient Identity Banner + Dropdown */}
          <div className="p-4 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="font-bold text-base text-[#0B1F33] dark:text-white flex flex-wrap items-center gap-2">
                  <span>{isHi ? 'पर्चा प्राप्तकर्ता:' : 'Prescribing For:'} {prescribingDisplayName}</span>
                  {selectedToken && (
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[11px] font-mono font-semibold">
                      {selectedToken.token_number}
                    </span>
                  )}
                  {selectedToken && <Badge status={selectedToken.status} />}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>{activeDemographics}</span>
                  {activeMobile && <span>• {activeMobile}</span>}
                  {activePatientObj?.patient_uid && <span className="font-mono">• {activePatientObj.patient_uid}</span>}
                </div>
              </div>

              <div className="w-full md:w-auto md:min-w-[290px]">
                <select
                  aria-label={isHi ? 'पर्चा प्राप्तकर्ता मरीज़ चुनें' : 'Select patient for prescription'}
                  value={rxSelectValue}
                  onChange={(e) => {
                    const val = e.target.value;
                    userPickedRef.current = true;
                    if (val.startsWith('token:')) {
                      const tokId = Number(val.slice('token:'.length));
                      const tok = queue.find((item) => item.id === tokId) || null;
                      setSelectedToken(tok);
                      setSelectedProfileId(String(tok?.patient_profile_id || ''));
                      setChiefComplaint(tok?.symptoms || '');
                    } else if (val.startsWith('profile:')) {
                      setSelectedToken(null);
                      setSelectedProfileId(val.slice('profile:'.length));
                      setChiefComplaint('');
                    } else {
                      setSelectedToken(null);
                      setSelectedProfileId('');
                      setChiefComplaint('');
                    }
                  }}
                  className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium bg-white dark:bg-slate-900 text-[#0B1F33] dark:text-slate-100"
                >
                  {activeQueueOptions.length > 0 && (
                    <optgroup label={isHi ? 'सक्रिय कतार के मरीज़' : 'Live Queue Patients'}>
                      {activeQueueOptions.map((q) => (
                        <option key={`token-${q.id}`} value={`token:${q.id}`}>
                          {q.token_number} — {q.patient_name} ({q.status.replace(/_/g, ' ')})
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label={isHi ? 'सभी पंजीकृत मरीज़ प्रोफ़ाइल' : 'Registered Patient Profiles'}>
                    {patients.map((p) => (
                      <option key={`profile-${p.id}`} value={`profile:${p.id}`}>
                        {p.full_name} ({p.patient_uid}) — {p.mobile_number}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>
            </div>

            {/* Clinical Context Tags + Expandable Visit History */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700">
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                {selectedToken?.symptoms && (
                  <span className="px-2.5 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                    <strong>{isHi ? 'लक्षण:' : 'Reported:'}</strong> {selectedToken.symptoms}
                  </span>
                )}
                {knownAllergies && (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 flex items-center gap-1">
                    <ShieldAlert className="w-3 h-3" /> {knownAllergies}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setHistoryExpanded((v) => !v)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 text-[11px] font-semibold text-[#0B1F33] dark:text-slate-200 flex items-center gap-1 cursor-pointer"
              >
                <History className="w-3.5 h-3.5 text-emerald-700" />
                <span>{isHi ? `पिछली जांच (${pastConsultations.length})` : `Visit History (${pastConsultations.length})`}</span>
              </button>
            </div>

            {historyExpanded && (
              <div className="pt-2 space-y-1.5 border-t border-slate-200/70 dark:border-slate-700">
                {pastConsultations.length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    {isHi ? 'इस मरीज़ का कोई पिछला परामर्श रिकॉर्ड नहीं मिला।' : 'No prior consultation records found for this patient profile.'}
                  </p>
                ) : (
                  pastConsultations.slice(0, 3).map((c) => (
                    <div key={c.id} className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700 text-[11px] flex flex-wrap justify-between gap-2">
                      <div>
                        <span className="font-semibold text-[#0B1F33] dark:text-white">{c.diagnosis || 'Consultation'}</span>
                        {c.clinical_notes && <span className="text-slate-500"> — {c.clinical_notes}</span>}
                      </div>
                      <span className="text-slate-400 font-mono">{c.created_at ? c.created_at.slice(0, 10) : ''}</span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Clinical Assessment Fields with Explicit Labels */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {isHi ? 'डॉक्टर निदान *' : 'Doctor Diagnosis *'}
              </label>
              <input
                required
                placeholder={isHi ? 'डॉक्टर निदान *' : 'Doctor Diagnosis *'}
                value={diagnosis}
                onChange={(e) => setDiagnosis(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {isHi ? 'रक्तचाप / वाइटल्स (BP)' : 'Vitals — Blood Pressure (mmHg)'}
              </label>
              <input
                placeholder={isHi ? 'रक्तचाप (जैसे 122/78)' : 'Vitals (BP e.g. 122/78)'}
                value={bp}
                onChange={(e) => setBp(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {isHi ? 'मुख्य लक्षण / शिकायत' : 'Chief Complaint / Symptoms'}
              </label>
              <input
                placeholder={isHi ? 'जैसे: सिरदर्द, बुखार, एसिडिटी' : 'e.g. Acidity, mild fever since 2 days'}
                value={chiefComplaint}
                onChange={(e) => setChiefComplaint(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {isHi ? 'सुझाए गए टेस्ट (वैकल्पिक)' : 'Recommended Tests (Optional)'}
              </label>
              <input
                placeholder={isHi ? 'जैसे: CBC, फास्टिंग ब्लड शुगर' : 'e.g. Fasting Blood Sugar, CBC'}
                value={recommendedTests}
                onChange={(e) => setRecommendedTests(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {isHi ? 'चिकित्सकीय परीक्षण व देखभाल निर्देश' : 'Clinical Observations & Care Notes'}
              </label>
              <textarea
                placeholder={isHi ? 'चिकित्सकीय परीक्षण व देखभाल निर्देश' : 'Clinical Observations & Care Notes'}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
                rows={2}
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {isHi ? 'अगली जांच तिथि (वैकल्पिक)' : 'Follow-Up Date (Optional)'}
              </label>
              <input
                type="date"
                value={followUp}
                onChange={(e) => setFollowUp(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          {/* Digital Prescription Builder */}
          <div className="space-y-3 pt-4 border-t border-slate-200/80 dark:border-slate-800">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <div className="flex items-center gap-2">
                <Pill className="w-4 h-4 text-emerald-700" />
                <span className="font-bold text-sm text-[#0B1F33] dark:text-white">
                  {isHi ? 'निर्धारित दवाइयाँ (तुरंत मरीज़ पोर्टल पर प्रकाशित)' : 'Prescribed Medicines (Published Immediately to Patient Portal)'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMeds([...meds, { medicine_name: '', strength: '', dosage: '1 Tablet', frequency: 'Twice daily', frequency_abbreviation: 'BD', duration_days: 5, meal_instruction: 'AFTER_MEAL' }])}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-emerald-700" /> {isHi ? 'दवा जोड़ें' : 'Add Row'}
              </button>
            </div>

            {/* Quick Formulary Picker Chips */}
            {formulary.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-slate-500">{isHi ? 'त्वरित दवा चुनें:' : 'Quick Formulary:'}</span>
                {formulary.map((item) => (
                  <button
                    key={item.id || item.brand_name}
                    type="button"
                    onClick={() => applyQuickMedicine(item)}
                    className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 hover:text-emerald-800 border border-slate-200/80 dark:border-slate-700 text-[11px] font-medium transition-colors cursor-pointer"
                  >
                    + {item.brand_name} {item.strength || ''}
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-2.5">
              {meds.map((m, idx) => (
                <div key={idx} className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                    <div className="sm:col-span-5">
                      <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                        {isHi ? 'दवा का नाम' : 'Medicine Name'}
                      </label>
                      <input
                        placeholder={isHi ? 'दवा का नाम' : 'Medicine Name'}
                        value={m.medicine_name}
                        onChange={(e) => { const c = [...meds]; c[idx].medicine_name = e.target.value; setMeds(c); }}
                        className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                        {isHi ? 'ताकत' : 'Strength'}
                      </label>
                      <input
                        placeholder={isHi ? 'ताकत (40 mg)' : 'Strength'}
                        value={m.strength}
                        onChange={(e) => { const c = [...meds]; c[idx].strength = e.target.value; setMeds(c); }}
                        className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                        {isHi ? 'खुराक' : 'Dosage'}
                      </label>
                      <input
                        placeholder={isHi ? 'खुराक' : 'Dosage'}
                        value={m.dosage}
                        onChange={(e) => { const c = [...meds]; c[idx].dosage = e.target.value; setMeds(c); }}
                        className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div className="sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        aria-label={isHi ? `दवा पंक्ति ${idx + 1} हटाएं` : `Remove medicine row ${idx + 1}`}
                        disabled={meds.length === 1}
                        onClick={() => setMeds(meds.filter((_, i) => i !== idx))}
                        className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600 hover:border-rose-200 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <div className="sm:col-span-5">
                      <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                        {isHi ? 'दैनिक आवृत्ति' : 'Frequency'}
                      </label>
                      <select
                        value={m.frequency_abbreviation}
                        onChange={(e) => { const c = [...meds]; c[idx].frequency_abbreviation = e.target.value; c[idx].frequency = e.target.value; setMeds(c); }}
                        className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
                      >
                        <option value="OD">{isHi ? 'OD (दिन में 1 बार)' : 'OD (Once daily)'}</option>
                        <option value="BD">{isHi ? 'BD (दिन में 2 बार)' : 'BD (Twice daily)'}</option>
                        <option value="TDS">{isHi ? 'TDS (दिन में 3 बार)' : 'TDS (3 times daily)'}</option>
                        <option value="QID">{isHi ? 'QID (दिन में 4 बार)' : 'QID (4 times daily)'}</option>
                        <option value="HS">{isHi ? 'HS (सोते समय)' : 'HS (At bedtime)'}</option>
                        <option value="SOS">{isHi ? 'SOS (आवश्यकता पर)' : 'SOS (As needed)'}</option>
                      </select>
                    </div>
                    <div className="sm:col-span-4">
                      <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                        {isHi ? 'भोजन समय' : 'Meal Timing'}
                      </label>
                      <select
                        value={m.meal_instruction}
                        onChange={(e) => { const c = [...meds]; c[idx].meal_instruction = e.target.value; setMeds(c); }}
                        className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
                      >
                        <option value="AFTER_MEAL">{isHi ? 'भोजन के बाद' : 'After Meal'}</option>
                        <option value="BEFORE_MEAL">{isHi ? 'भोजन से पहले' : 'Before Meal'}</option>
                        <option value="AT_BEDTIME">{isHi ? 'सोते समय' : 'At Bedtime'}</option>
                        <option value="ANY">{isHi ? 'किसी भी समय' : 'Any Time'}</option>
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                        {isHi ? 'अवधि (दिन)' : 'Duration (Days)'}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={365}
                        placeholder={isHi ? 'दिन' : 'Days'}
                        value={m.duration_days}
                        onChange={(e) => { const c = [...meds]; c[idx].duration_days = Number(e.target.value); setMeds(c); }}
                        className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {isHi
                ? 'पर्चा सहेजने पर कतार स्थिति स्वतः "पूर्ण" हो जाती है।'
                : 'Saving publishes the digital Rx and marks the linked queue token Completed.'}
            </span>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold cursor-pointer"
            >
              {submitting
                ? (isHi ? 'सहेजा जा रहा है...' : 'Saving Consultation...')
                : (isHi ? 'परामर्श सहेजें व मरीज़ को पर्चा भेजें' : 'Save Consultation & Send Rx to Patient Portal')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
