import React, { useState, useEffect, useCallback, useRef } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  Calendar,
  Check,
  ClipboardList,
  MessageSquare,
  QrCode,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import ChatAndPassportStage from "../components/ChatAndPassportStage";
import ReviewStage from "../components/ReviewStage";
import RpaProgressStage from "../components/RpaProgressStage";
import ConfirmationStage from "../components/ConfirmationStage";
import { apiFetch, getStoredToken } from "../services/api";
import { useAuth } from "../context/AuthContext";

const INITIAL_REGISTRATION_DATA = {
  full_name: "",
  age: null,
  gender: "",
  mobile_number: "",
  address: "",
  health_service: "",
  symptoms: "",
  additional_details: "",
  camp_id: null,
};

function buildProfilePrefill(user, myRegs = []) {
  const primaryProfile = user?.patient_profiles?.[0] || null;
  const latestReg = Array.isArray(myRegs)
    ? myRegs.find((r) => r.status !== "CANCELLED") || myRegs[0]
    : null;

  return {
    full_name: user?.full_name || primaryProfile?.full_name || latestReg?.full_name || "",
    age: primaryProfile?.age ?? latestReg?.age ?? null,
    gender: primaryProfile?.gender || latestReg?.gender || "",
    mobile_number: primaryProfile?.mobile_number || user?.phone || latestReg?.mobile_number || "",
    address: primaryProfile?.address || latestReg?.address || "",
    health_service: "",
    symptoms: "",
    additional_details: primaryProfile?.allergies ? `Allergies/History: ${primaryProfile.allergies}` : "",
  };
}

function buildInitialBotMessage(prefill, camp, lang = "en") {
  const isHi = lang === "hi";
  const campName = camp?.name || (isHi ? "स्वास्थ्य शिविर" : "today's health camp");
  const knownParts = [];
  if (prefill?.age) knownParts.push(isHi ? `उम्र ${prefill.age}` : `Age ${prefill.age}`);
  if (prefill?.gender) knownParts.push(prefill.gender);
  if (prefill?.mobile_number) knownParts.push(prefill.mobile_number);
  if (prefill?.address) knownParts.push(prefill.address);

  const missingFirst = !prefill?.full_name
    ? "full_name"
    : !prefill?.age
    ? "age"
    : !prefill?.gender
    ? "gender"
    : !prefill?.mobile_number
    ? "mobile_number"
    : !prefill?.address
    ? "address"
    : "health_service";

  let text = "";
  let speech = "";

  if (isHi) {
    if (prefill?.full_name && knownParts.length > 0 && missingFirst === "health_service") {
      text = `नमस्ते ${prefill.full_name} जी! मैंने आपके प्रोफ़ाइल से आपकी जानकारी (${knownParts.join(", ")}) भर ली है। ${campName} के लिए आप कौन-सी स्वास्थ्य जांच करवाना चाहते हैं? इसके बाद मैं आपसे लक्षण व मेडिकल नोट्स पूछूंगा।`;
      speech = `Namaste ${prefill.full_name} ji! Maine aapki profile jankari bhar li hai. ${campName} ke liye aap kaun si swasthya jaanch karwana chahte hain?`;
    } else if (prefill?.full_name) {
      const nextQHi =
        missingFirst === "age"
          ? "अपनी उम्र बताएं।"
          : missingFirst === "gender"
          ? "अपना जेंडर बताएं (पुरुष/महिला/अन्य)।"
          : missingFirst === "mobile_number"
          ? "अपना 10 अंकों का मोबाइल नंबर बताएं।"
          : "अपना आवासीय पता / इलाका बताएं।";
      text = `नमस्ते ${prefill.full_name} जी! मैंने आपका नाम${knownParts.length ? ` (${knownParts.join(", ")})` : ""} प्रोफ़ाइल से ले लिया है। कृपया ${nextQHi}`;
      speech = `Namaste ${prefill.full_name} ji! Kripya ${nextQHi}`;
    } else {
      text =
        "नमस्ते! आज के स्वास्थ्य शिविर में आपका स्वागत है। मैं आपका रजिस्ट्रेशन पूरा करने में मदद करूंगा। शुरू करने के लिए कृपया अपना नाम बताएं।";
      speech =
        "Namaste! Aaj ke swasthya shivir mein aapka swagat hai. Main aapka registration pura karne mein madad karunga. Shuru karne ke liye kripya apna naam batayein.";
    }
  } else {
    if (prefill?.full_name && knownParts.length > 0 && missingFirst === "health_service") {
      text = `Welcome back, ${prefill.full_name}! I've extracted your profile details (${knownParts.join(", ")}) for ${campName}. Which health service would you like today? Next, I'll ask about any symptoms or notes for the doctor.`;
      speech = `Welcome back, ${prefill.full_name}! I've extracted your profile details for ${campName}. Which health service would you like today?`;
    } else if (prefill?.full_name) {
      const nextQEn =
        missingFirst === "age"
          ? "your age?"
          : missingFirst === "gender"
          ? "your gender (Male/Female/Other)?"
          : missingFirst === "mobile_number"
          ? "your 10-digit mobile number?"
          : "your residential address or locality?";
      text = `Welcome, ${prefill.full_name}! I've pulled ${knownParts.length ? `your ${knownParts.join(", ")} from your account` : "your name from your account"}. To continue registering for ${campName}, could you share ${nextQEn}`;
      speech = `Welcome, ${prefill.full_name}! To continue registering for ${campName}, could you share ${nextQEn}`;
    } else {
      text =
        "Hello and welcome to today's community health camp! I am here to help get you checked in. To get started, could you please tell me your name?";
      speech = text;
    }
  }

  return {
    sender: "bot",
    text,
    speech_text: speech,
    timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
  };
}

export default function ClassicRegistrationWrapper() {
  const { user, loading, language, setLanguage } = useAuth();
  const [searchParams] = useSearchParams();
  const paramCampId = searchParams.get("campId") ? Number(searchParams.get("campId")) : null;

  const [intakeMode, setIntakeMode] = useState("ai"); // "ai" | "manual"
  const [camps, setCamps] = useState([]);
  const [myRegistrations, setMyRegistrations] = useState([]);
  const [selectedCampId, setSelectedCampId] = useState(paramCampId);

  const STAGE_ORDER = ["CHAT", "REVIEW", "RPA_PROCESSING", "CONFIRMED"];
  const [currentStage, setCurrentStage] = useState("CHAT");
  const [maxStageIndex, setMaxStageIndex] = useState(0);

  const [messages, setMessages] = useState([buildInitialBotMessage({}, null, language)]);
  const [registrationData, setRegistrationData] = useState({
    ...INITIAL_REGISTRATION_DATA,
    camp_id: paramCampId,
  });
  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingCampReg, setDeletingCampReg] = useState(false);
  const [confirmDeleteReg, setConfirmDeleteReg] = useState(false);
  const [requestId, setRequestId] = useState(null);
  const [resultData, setResultData] = useState(null);
  const [errorMessage, setErrorMessage] = useState(null);
  const hasPrefilledOnceRef = useRef(false);

  const [manualForm, setManualForm] = useState({
    full_name: "",
    age: "",
    gender: "Male",
    mobile_number: "",
    address: "",
    health_service: "General Checkup",
    symptoms: "",
    additional_details: "",
    consent_accepted: true,
  });

  const refreshCampsAndRegistrations = useCallback(async () => {
    const [campRes, regsRes] = await Promise.all([
      apiFetch("/api/v1/camps?page_size=20").catch(() => ({ items: [] })),
      user ? apiFetch("/api/v1/registrations").catch(() => []) : Promise.resolve([]),
    ]);
    const allCamps = campRes?.items || [];
    const openCamps = allCamps.filter(
      (c) =>
        ["REGISTRATION_OPEN", "IN_PROGRESS"].includes(c.status) &&
        (c.registrations_count || 0) < (c.capacity || Number.MAX_SAFE_INTEGER)
    );
    const list = openCamps.length > 0 ? openCamps : allCamps;
    const activeRegs = Array.isArray(regsRes)
      ? regsRes.filter((r) => r.status !== "CANCELLED")
      : [];

    setCamps(list);
    setMyRegistrations(activeRegs);
    return { list, allCamps, openCamps, activeRegs };
  }, [user]);

  useEffect(() => {
    if (!user || user.role !== "PATIENT") return;
    let mounted = true;
    refreshCampsAndRegistrations().then(({ list, allCamps, openCamps, activeRegs }) => {
      if (!mounted) return;
      const registeredCampSet = new Set(activeRegs.map((r) => r.camp_id));

      let chosenCamp = null;
      if (list.length > 0) {
        const requestedOpen = openCamps.find((c) => c.id === paramCampId);
        if (requestedOpen) {
          chosenCamp = requestedOpen;
        } else {
          if (paramCampId && allCamps.some((c) => c.id === paramCampId)) {
            setErrorMessage("Registration is not open yet for the selected camp. Switched to an open camp.");
          }
          chosenCamp = list.find((c) => !registeredCampSet.has(c.id)) || list[0];
        }
        setSelectedCampId(chosenCamp.id);
      }

      const prefill = buildProfilePrefill(user, activeRegs);
      setManualForm((prev) => ({
        ...prev,
        full_name: prev.full_name || prefill.full_name,
        age: prev.age || (prefill.age ? String(prefill.age) : ""),
        gender: prefill.gender || prev.gender || "Male",
        mobile_number: prev.mobile_number || prefill.mobile_number,
        address: prev.address || prefill.address,
        additional_details: prev.additional_details || prefill.additional_details,
      }));

      if (!hasPrefilledOnceRef.current) {
        hasPrefilledOnceRef.current = true;
        const nextRegData = {
          ...INITIAL_REGISTRATION_DATA,
          ...prefill,
          camp_id: chosenCamp?.id || paramCampId || null,
        };
        setRegistrationData(nextRegData);
        setMessages((prev) =>
          prev.length <= 1 ? [buildInitialBotMessage(nextRegData, chosenCamp, language)] : prev
        );
      }
    });
    return () => {
      mounted = false;
    };
  }, [user, paramCampId, refreshCampsAndRegistrations]);

  const handleLanguageChange = (newLang) => {
    setLanguage(newLang);
    const chosenCamp = camps.find((c) => c.id === selectedCampId) || null;
    setMessages((prev) => {
      if (prev.length === 1 && prev[0].sender === "bot") {
        return [buildInitialBotMessage(registrationData, chosenCamp, newLang)];
      }
      return prev;
    });
  };

  useEffect(() => {
    const idx = STAGE_ORDER.indexOf(currentStage);
    if (idx > maxStageIndex) setMaxStageIndex(idx);
  }, [currentStage, maxStageIndex]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      if ("speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {}
      }
      if (window.__campPulseActiveAudio) {
        try {
          window.__campPulseActiveAudio.pause();
          window.__campPulseActiveAudio.currentTime = 0;
          window.__campPulseActiveAudio.src = "";
        } catch {}
        window.__campPulseActiveAudio = null;
      }
      document.querySelectorAll("audio").forEach((el) => {
        try {
          el.pause();
          el.currentTime = 0;
          el.src = "";
        } catch {}
      });
    }
  }, [currentStage, intakeMode]);

  const handleSendMessage = async (text, extraData = {}) => {
    if (!text.trim() || isLoading) return;
    const userMessage = {
      sender: "user",
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    setMessages((prev) => [...prev, userMessage]);
    setIsLoading(true);
    setErrorMessage(null);

    const currentRegistration = { ...registrationData, camp_id: selectedCampId, ...extraData };
    if (Object.keys(extraData).length > 0) setRegistrationData(currentRegistration);

    const historyPayload = messages.map((m) => ({
      role: m.sender === "bot" ? "assistant" : "user",
      content: m.text,
    }));

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_id: "session_web",
          message: text,
          conversation_history: historyPayload,
          registration_data: currentRegistration,
          language,
        }),
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.detail || `Server error (${response.status})`);
      }
      const data = await response.json();
      setMessages((prev) => [
        ...prev,
        {
          sender: "bot",
          text: data.reply,
          speech_text: data.speech_text || null,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
      if (data.detected_language && data.detected_language !== language) {
        setLanguage(data.detected_language);
      }
      if (data.registration_data) {
        setRegistrationData((prev) => ({
          ...prev,
          ...data.registration_data,
          camp_id: selectedCampId,
          health_service:
            data.registration_data.health_service || prev.health_service || extraData.health_service || "",
        }));
      }
    } catch (err) {
      setErrorMessage("Service Notice: " + err.message);
      setMessages((prev) => [
        ...prev,
        {
          sender: "bot",
          text: "I encountered a brief issue connecting to the intake engine. Please try again.",
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmSubmit = async () => {
    setIsSubmitting(true);
    setErrorMessage(null);
    const token = getStoredToken();
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;

    try {
      const response = await fetch("/api/registration/submit", {
        method: "POST",
        headers,
        body: JSON.stringify({
          session_id: "session_web",
          registration_data: { ...registrationData, camp_id: selectedCampId },
        }),
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.detail || "Submission failed");
      }
      const data = await response.json();
      setRequestId(data.request_id);
      setCurrentStage("RPA_PROCESSING");
      refreshCampsAndRegistrations().catch(() => {});
    } catch (err) {
      setErrorMessage("Submission failed: " + err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const res = await apiFetch("/api/v1/registrations", {
        method: "POST",
        body: JSON.stringify({
          ...manualForm,
          age: Number(manualForm.age),
          camp_id: selectedCampId,
          registration_source: "MANUAL_FORM",
        }),
      });
      setRegistrationData({
        ...manualForm,
        age: Number(manualForm.age),
        camp_id: selectedCampId,
      });
      setRequestId(res.request_id);
      setIntakeMode("ai");
      setCurrentStage("RPA_PROCESSING");
      refreshCampsAndRegistrations().catch(() => {});
    } catch (err) {
      setErrorMessage(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteCampRegistration = async (reqUid) => {
    setDeletingCampReg(true);
    setErrorMessage(null);
    try {
      await apiFetch(`/api/v1/registrations/${reqUid}`, { method: "DELETE" });
      setConfirmDeleteReg(false);
      await refreshCampsAndRegistrations();
    } catch (err) {
      setErrorMessage("Could not delete registration: " + err.message);
    } finally {
      setDeletingCampReg(false);
    }
  };

  const handleApplyProfileToChat = () => {
    if (!user) return;
    const prefill = buildProfilePrefill(user, myRegistrations);
    setRegistrationData((prev) => ({
      ...prev,
      full_name: prev.full_name || prefill.full_name,
      age: prev.age || prefill.age || null,
      gender: prev.gender || prefill.gender || "",
      mobile_number: prev.mobile_number || prefill.mobile_number || "",
      address: prev.address || prefill.address || "",
      additional_details: prev.additional_details || prefill.additional_details || "",
    }));
  };

  const handleClearField = (fieldKey) => {
    setRegistrationData((prev) => ({
      ...prev,
      [fieldKey]: fieldKey === "age" ? null : "",
    }));
  };

  const handleReset = () => {
    const prefill = buildProfilePrefill(user, myRegistrations);
    const chosenCamp = camps.find((c) => c.id === selectedCampId) || null;
    const nextRegData = {
      ...INITIAL_REGISTRATION_DATA,
      ...prefill,
      camp_id: selectedCampId,
    };
    setCurrentStage("CHAT");
    setMaxStageIndex(0);
    setRegistrationData(nextRegData);
    setMessages([buildInitialBotMessage(nextRegData, chosenCamp, language)]);
    setIsLoading(false);
    setIsSubmitting(false);
    setRequestId(null);
    setResultData(null);
    setErrorMessage(null);
    setConfirmDeleteReg(false);
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center text-sm font-medium text-slate-500">
        Verifying CampPulse AI session...
      </div>
    );
  }

  if (!user || user.role !== "PATIENT") {
    const nextTarget = paramCampId ? `/register?campId=${paramCampId}` : "/register";
    return <Navigate to={`/login?next=${encodeURIComponent(nextTarget)}&requirePatient=1`} replace />;
  }

  const isHi = language === "hi";
  const selectedCamp = camps.find((c) => c.id === selectedCampId) || null;
  const activeRegForSelectedCamp = myRegistrations.find((r) => r.camp_id === selectedCampId && r.status !== "CANCELLED") || null;
  const nextAvailableCamp = camps.find((c) => !myRegistrations.some((r) => r.camp_id === c.id && r.status !== "CANCELLED")) || null;
  const REGISTRATION_STEPS = [
    { id: "CHAT", stepNum: "01", label: isHi ? "विवरण दर्ज करें" : "Intake Details" },
    { id: "REVIEW", stepNum: "02", label: isHi ? "समीक्षा व पुष्टि" : "Review & Confirm" },
    { id: "RPA_PROCESSING", stepNum: "03", label: isHi ? "रजिस्ट्री सिंक" : "Registry Sync" },
    { id: "CONFIRMED", stepNum: "04", label: isHi ? "हेल्थ पास" : "Health Pass" },
  ];

  const availableServices =
    selectedCamp?.services_offered && selectedCamp.services_offered.length > 0
      ? selectedCamp.services_offered
      : ["General Checkup", "Blood Pressure Check", "Diabetes Check", "Eye Checkup", "Dental Checkup"];

  return (
    <div className="space-y-5">
      {/* Unified SaaS Page Header Matching All Portal Views */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-bold text-[#0B1F33] dark:text-white tracking-tight">
            {isHi ? "स्वास्थ्य शिविर पंजीकरण" : "Health Camp Registration"}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isHi
              ? "एआई वॉइस/चैट या मानक फॉर्म द्वारा पंजीकरण करें और तुरंत डिजिटल क्यूआर हेल्थ पास प्राप्त करें।"
              : "Complete your camp intake via bilingual AI voice/chat or standard form to generate your verified QR Health Pass."}
          </p>
        </div>

        {/* Integrated Action Controls: Camp Selector, Mode Switcher, Reset */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)]">
            <Calendar className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <select
              aria-label="Select health camp"
              value={selectedCampId || ""}
              onChange={(e) => {
                const cid = e.target.value ? Number(e.target.value) : null;
                setSelectedCampId(cid);
                setConfirmDeleteReg(false);
                setRegistrationData((prev) => ({ ...prev, camp_id: cid }));
              }}
              className="!border-0 !bg-transparent text-xs font-semibold text-[#0B1F33] dark:text-slate-100 outline-none max-w-[260px]"
            >
              {camps.map((c) => {
                const isReg = myRegistrations.some((r) => r.camp_id === c.id && r.status !== "CANCELLED");
                return (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.camp_date}){isReg ? " • Registered ✓" : ""}
                  </option>
                );
              })}
            </select>
          </div>

          {currentStage === "CHAT" && (
            <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
              <button
                type="button"
                onClick={() => setIntakeMode("ai")}
                className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  intakeMode === "ai"
                    ? "bg-[#0B1F33] text-white shadow-sm"
                    : "text-slate-600 dark:text-slate-300 hover:text-[#0B1F33]"
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Conversational AI</span>
              </button>
              <button
                type="button"
                onClick={() => setIntakeMode("manual")}
                className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  intakeMode === "manual"
                    ? "bg-emerald-700 text-white shadow-sm"
                    : "text-slate-600 dark:text-slate-300 hover:text-[#0B1F33]"
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>Manual Form</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleReset}
            title={isHi ? "रीसेट करें" : "Reset intake"}
            className="px-3 py-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isHi ? "रीसेट" : "Reset"}</span>
          </button>
        </div>
      </div>

      {/* Single Clean Step Pipeline Rail */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-2 overflow-x-auto py-0.5">
          {REGISTRATION_STEPS.map((st, idx) => {
            const curIdx = STAGE_ORDER.indexOf(currentStage);
            const isActive = currentStage === st.id;
            const isDone = Math.max(curIdx, maxStageIndex) > idx || (currentStage === "CONFIRMED" && st.id === "CONFIRMED");
            const clickable = idx <= Math.max(curIdx, maxStageIndex);
            return (
              <React.Fragment key={st.id}>
                <button
                  type="button"
                  disabled={!clickable || isActive}
                  onClick={() => clickable && !isActive && setCurrentStage(st.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all whitespace-nowrap ${
                    isActive
                      ? "bg-[#0B1F33] text-white shadow-sm"
                      : isDone
                      ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800 cursor-pointer hover:bg-emerald-100/70"
                      : clickable
                      ? "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-200/70"
                      : "text-slate-400 dark:text-slate-600 cursor-not-allowed"
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center ${
                      isActive
                        ? "bg-emerald-500 text-white"
                        : isDone
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {isDone && !isActive ? <Check className="w-3 h-3" /> : st.stepNum}
                  </span>
                  <span>{st.label}</span>
                </button>
                {idx < REGISTRATION_STEPS.length - 1 && (
                  <span className="text-slate-300 dark:text-slate-700 text-xs select-none">/</span>
                )}
              </React.Fragment>
            );
          })}
        </div>

        {selectedCamp && (
          <div className="hidden sm:flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span className="font-medium text-slate-700 dark:text-slate-300">{selectedCamp.location}</span>
            <span>• {selectedCamp.start_time}–{selectedCamp.end_time}</span>
          </div>
        )}
      </div>

      {/* One-Registration-Per-Camp Notice */}
      {activeRegForSelectedCamp && (currentStage === "CHAT" || currentStage === "REVIEW") && (
        <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-4 py-3.5 text-xs flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5 text-amber-950 dark:text-amber-100">
              <div className="font-bold">
                Already Registered for {selectedCamp?.name} (Ref: {activeRegForSelectedCamp.registration_code || activeRegForSelectedCamp.request_id})
              </div>
              <div className="text-amber-800 dark:text-amber-200">
                You can register in multiple different camps, but only one entry is permitted per camp. View your pass, switch to another open camp, or delete this registration to re-register.
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              to="/portal/passes"
              className="px-3 py-1.5 rounded-lg bg-[#0B1F33] text-white font-semibold flex items-center gap-1"
            >
              <QrCode className="w-3.5 h-3.5 text-emerald-400" /> View Pass
            </Link>
            {nextAvailableCamp && nextAvailableCamp.id !== selectedCampId && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCampId(nextAvailableCamp.id);
                  setConfirmDeleteReg(false);
                  setRegistrationData((prev) => ({ ...prev, camp_id: nextAvailableCamp.id }));
                }}
                className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold cursor-pointer"
              >
                Switch to {nextAvailableCamp.name}
              </button>
            )}
            {!confirmDeleteReg ? (
              <button
                type="button"
                onClick={() => setConfirmDeleteReg(true)}
                className="px-3 py-1.5 rounded-lg border border-rose-300 bg-white text-rose-700 font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete Registration
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={deletingCampReg}
                  onClick={() => handleDeleteCampRegistration(activeRegForSelectedCamp.request_id)}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer"
                >
                  {deletingCampReg ? "Deleting..." : "Confirm Delete"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteReg(false)}
                  className="px-2.5 py-1.5 rounded-lg border bg-white text-slate-600 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Inline Error Banner */}
      {errorMessage && (
        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 px-4 py-3 text-xs flex items-center justify-between gap-2 no-print">
          <span className="font-medium">{errorMessage}</span>
          <button type="button" onClick={() => setErrorMessage(null)} className="p-1 hover:bg-rose-100 rounded cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Content Stage */}
      {intakeMode === "manual" && currentStage === "CHAT" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-6">
            <div className="flex items-center justify-between gap-3 pb-4 mb-5 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h2 className="text-base font-bold text-[#0B1F33] dark:text-white">
                  {isHi ? "मानक स्वास्थ्य शिविर पंजीकरण फॉर्म" : "Standard Camp Registration Form"}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isHi
                    ? "पंजीकरण सत्यापित होकर सीधे UiPath और एक्सेल रजिस्ट्री में दर्ज होगा।"
                    : "Validated deterministically and dispatched straight to UiPath registry automation."}
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800 text-[11px] font-semibold">
                {user.full_name}
              </span>
            </div>

            <form onSubmit={handleManualSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {isHi ? "पूरा नाम *" : "Full Name *"}
                </label>
                <input
                  required
                  value={manualForm.full_name}
                  onChange={(e) => setManualForm({ ...manualForm, full_name: e.target.value })}
                  className="w-full px-3.5 py-2 border rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {isHi ? "उम्र (1–100) *" : "Age (1–100) *"}
                </label>
                <input
                  required
                  type="number"
                  min={1}
                  max={100}
                  value={manualForm.age}
                  onChange={(e) => setManualForm({ ...manualForm, age: e.target.value })}
                  placeholder="e.g. 34"
                  className="w-full px-3.5 py-2 border rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {isHi ? "जेंडर *" : "Gender *"}
                </label>
                <select
                  value={manualForm.gender}
                  onChange={(e) => setManualForm({ ...manualForm, gender: e.target.value })}
                  className="w-full px-3.5 py-2 border rounded-xl text-sm"
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {isHi ? "मोबाइल नंबर (10 अंक) *" : "Mobile Number (10 digits) *"}
                </label>
                <input
                  required
                  value={manualForm.mobile_number}
                  onChange={(e) => setManualForm({ ...manualForm, mobile_number: e.target.value })}
                  placeholder="9876543210"
                  className="w-full px-3.5 py-2 border rounded-xl text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {isHi ? "स्वास्थ्य जांच सेवा *" : "Health Service *"}
                </label>
                <select
                  value={manualForm.health_service}
                  onChange={(e) => setManualForm({ ...manualForm, health_service: e.target.value })}
                  className="w-full px-3.5 py-2 border rounded-xl text-sm"
                >
                  {availableServices.map((svc) => (
                    <option key={svc} value={svc}>
                      {svc}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {isHi ? "निवास का पता / इलाका *" : "Residential Address / Locality *"}
                </label>
                <input
                  required
                  value={manualForm.address}
                  onChange={(e) => setManualForm({ ...manualForm, address: e.target.value })}
                  placeholder="e.g. Neoria Ward 4, Civil Lines"
                  className="w-full px-3.5 py-2 border rounded-xl text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {isHi ? "वर्तमान लक्षण / स्वास्थ्य समस्या" : "Reported Symptoms / Health Concern"}
                </label>
                <input
                  value={manualForm.symptoms}
                  onChange={(e) => setManualForm({ ...manualForm, symptoms: e.target.value })}
                  placeholder="e.g. Mild headache, cough, or routine checkup"
                  className="w-full px-3.5 py-2 border rounded-xl text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {isHi ? "अतिरिक्त जानकारी (एलर्जी, दवा या पुरानी बीमारी)" : "Additional Medical Notes / Allergies (Optional)"}
                </label>
                <input
                  value={manualForm.additional_details}
                  onChange={(e) => setManualForm({ ...manualForm, additional_details: e.target.value })}
                  placeholder="e.g. Diabetic, no known allergies"
                  className="w-full px-3.5 py-2 border rounded-xl text-sm"
                />
              </div>
              <label className="sm:col-span-2 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300 pt-1">
                <input
                  type="checkbox"
                  checked={manualForm.consent_accepted}
                  onChange={(e) => setManualForm({ ...manualForm, consent_accepted: e.target.checked })}
                  className="rounded border-slate-300 text-emerald-700"
                />
                <span>
                  {isHi
                    ? "मैं स्वास्थ्य शिविर पंजीकरण व कतार आवंटन की सहमति देता/देती हूँ।"
                    : "Participant consents to health-camp registration and digital token issuance."}
                </span>
              </label>

              <div className="sm:col-span-2 flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setIntakeMode("ai")}
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{isHi ? "AI वॉइस/चैट मोड पर जाएं" : "Switch to AI Voice & Chat"}</span>
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || Boolean(activeRegForSelectedCamp)}
                  className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold shadow-sm cursor-pointer"
                >
                  {isSubmitting
                    ? isHi
                      ? "पंजीकरण भेजा जा रहा है..."
                      : "Submitting to Registry..."
                    : isHi
                    ? "पंजीकरण सबमिट करें"
                    : "Confirm & Register"}
                </button>
              </div>
            </form>
          </div>

          <aside className="lg:col-span-4 space-y-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-5 space-y-3">
              <h3 className="text-sm font-bold text-[#0B1F33] dark:text-white">Selected Health Camp</h3>
              {selectedCamp ? (
                <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                  <div className="font-semibold text-sm text-emerald-700 dark:text-emerald-400">{selectedCamp.name}</div>
                  <div><strong>Date:</strong> {selectedCamp.camp_date} ({selectedCamp.start_time}–{selectedCamp.end_time})</div>
                  <div><strong>Location:</strong> {selectedCamp.location}</div>
                  <div><strong>Capacity:</strong> {selectedCamp.registrations_count} / {selectedCamp.capacity} registered</div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">Loading active camps...</p>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-5 space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <h3 className="text-sm font-bold text-[#0B1F33] dark:text-white">What happens next?</h3>
              <ul className="space-y-1.5 list-disc list-inside text-xs">
                <li>FastAPI validates age, gender, and 10-digit Indian mobile number.</li>
                <li>UiPath RPA appends and verifies your entry in the camp registry workbook.</li>
                <li>A signed QR Health Pass is added automatically to My Health Passes.</li>
              </ul>
            </div>
          </aside>
        </div>
      ) : (
        <>
          {currentStage === "CHAT" && (
            <ChatAndPassportStage
              messages={messages}
              registrationData={registrationData}
              onSendMessage={handleSendMessage}
              onSetHealthService={(service) =>
                setRegistrationData((prev) => ({ ...prev, health_service: service }))
              }
              onApplyProfileDefaults={user ? handleApplyProfileToChat : null}
              onClearField={handleClearField}
              alreadyRegisteredInCamp={Boolean(activeRegForSelectedCamp)}
              user={user}
              selectedCamp={selectedCamp}
              isLoading={isLoading}
              onProceedToReview={() => setCurrentStage("REVIEW")}
              onReset={handleReset}
              isCompletedFlow={maxStageIndex >= 1}
              language={language}
              onLanguageChange={handleLanguageChange}
            />
          )}
          {currentStage === "REVIEW" && (
            <ReviewStage
              registrationData={registrationData}
              selectedCamp={selectedCamp}
              onUpdateRegistrationData={(updated) => setRegistrationData(updated)}
              onConfirmSubmit={handleConfirmSubmit}
              onBackToChat={() => setCurrentStage("CHAT")}
              isSubmitting={isSubmitting}
              alreadyRegisteredInCamp={Boolean(activeRegForSelectedCamp)}
              language={language}
            />
          )}
          {currentStage === "RPA_PROCESSING" && (
            <RpaProgressStage
              requestId={requestId}
              registrationData={registrationData}
              selectedCamp={selectedCamp}
              alreadyCompleted={Boolean(resultData)}
              onComplete={(res) => {
                setResultData(res);
                setCurrentStage("CONFIRMED");
              }}
              onError={(msg) => setErrorMessage(msg)}
              onViewConfirmation={() => setCurrentStage("CONFIRMED")}
              language={language}
            />
          )}
          {currentStage === "CONFIRMED" && (
            <ConfirmationStage
              resultData={resultData}
              registrationData={registrationData}
              selectedCamp={selectedCamp}
              onReset={handleReset}
              language={language}
            />
          )}
        </>
      )}
    </div>
  );
}
