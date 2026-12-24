import React, { useState, useEffect } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Check,
  Clock,
  FileSpreadsheet,
  Loader2,
  QrCode,
  RefreshCw,
} from "lucide-react";

export default function RpaProgressStage({
  requestId,
  registrationData,
  selectedCamp,
  onComplete,
  onError,
  alreadyCompleted = false,
  onViewConfirmation,
  language = "en",
}) {
  const isHi = language === "hi";
  const [activeStepText, setActiveStepText] = useState(
    alreadyCompleted
      ? isHi
        ? "पंजीकरण पूर्ण! आपका आधिकारिक स्वास्थ्य पास तैयार है।"
        : "Registration complete! Your official QR health pass is ready."
      : isHi
      ? "शिविर रजिस्ट्री में आपका पंजीकरण दर्ज किया जा रहा है..."
      : "Dispatching registration payload to UiPath Robot & camp registry..."
  );
  const [pipelineStep, setPipelineStep] = useState(alreadyCompleted ? 5 : 3);

  useEffect(() => {
    if (!requestId || alreadyCompleted) return;

    let isMounted = true;
    let completed = false;

    const checkStatus = async () => {
      if (completed) return;
      try {
        const res = await fetch(`/api/registration/status/${requestId}`);
        if (!res.ok) throw new Error("Status check failed");
        const data = await res.json();

        if (isMounted && !completed) {
          if (data.status === "success") {
            completed = true;
            setPipelineStep(5);
            setActiveStepText(
              isHi
                ? "पंजीकरण पूर्ण! आपका आधिकारिक स्वास्थ्य पास तैयार है।"
                : "Registration complete! Your official health pass is ready."
            );
            setTimeout(() => {
              if (isMounted) onComplete(data);
            }, 600);
          } else if (data.status === "failed") {
            completed = true;
            onError(data.message || "An issue occurred while recording your registration.");
          } else {
            setPipelineStep((prev) => (prev < 4 ? 4 : prev));
            setActiveStepText(
              isHi
                ? "UiPath रोबोट Excel रजिस्ट्री अपडेट कर रहा है..."
                : "UiPath Robot is updating and verifying registrations.xlsx..."
            );
          }
        }
      } catch (err) {
        console.error("Polling error:", err);
      }
    };

    checkStatus();
    const interval = setInterval(checkStatus, 2000);

    return () => {
      isMounted = false;
      completed = true;
      clearInterval(interval);
    };
  }, [requestId, onComplete, onError, alreadyCompleted, isHi]);

  const steps = [
    { num: 1, title: isHi ? "विवरण प्राप्त" : "Details Received", icon: Check },
    { num: 2, title: isHi ? "सत्यापन पूर्ण" : "Rules Validated", icon: Check },
    { num: 3, title: isHi ? "रजिस्ट्री एंट्री" : "UiPath Entry", icon: FileSpreadsheet },
    { num: 4, title: isHi ? "टोकन आवंटन" : "Token Issued", icon: Clock },
    { num: 5, title: isHi ? "क्यूआर पास" : "QR Health Pass", icon: QrCode },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left: Sync Progress Panel (~8 cols) */}
      <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
              {pipelineStep >= 5 ? (
                <BadgeCheck className="w-5 h-5" />
              ) : (
                <Loader2 className="w-5 h-5 animate-spin" />
              )}
            </div>
            <div>
              <h2 className="text-base font-bold text-[#0B1F33] dark:text-white">
                {isHi ? "शिविर रजिस्ट्री सिंक और पास निर्माण" : "Registry Sync & Pass Generation"}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Reference: <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">{requestId || "Pending"}</span>
              </p>
            </div>
          </div>

          {alreadyCompleted ? (
            <button
              type="button"
              onClick={onViewConfirmation}
              className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <span>{isHi ? "स्वास्थ्य पास देखें" : "View Official Pass"}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
              <RefreshCw className="w-3 h-3 animate-spin" />
              <span>{isHi ? "प्रोसेसिंग जारी" : "Processing"}</span>
            </span>
          )}
        </div>

        {/* 5 Clean Horizontal Pipeline Tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {steps.map((st) => {
            const done = pipelineStep > st.num || pipelineStep === 5;
            const current = pipelineStep === st.num && pipelineStep < 5;
            const IconComp = st.icon;
            return (
              <div
                key={st.num}
                className={`p-3 rounded-xl border flex flex-col gap-2 ${
                  done
                    ? "bg-emerald-50/50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800"
                    : current
                    ? "bg-white dark:bg-slate-800 border-emerald-500 ring-1 ring-emerald-500/30"
                    : "bg-slate-50/80 dark:bg-slate-800/40 border-slate-200/70 dark:border-slate-800 opacity-60"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono text-slate-400 font-semibold">0{st.num}</span>
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center ${
                      done
                        ? "bg-emerald-600 text-white"
                        : current
                        ? "bg-[#0B1F33] text-white"
                        : "bg-slate-200 dark:bg-slate-700 text-slate-500"
                    }`}
                  >
                    {current ? <Loader2 className="w-3 h-3 animate-spin" /> : <IconComp className="w-3 h-3" />}
                  </span>
                </div>
                <span className="text-xs font-bold text-[#0B1F33] dark:text-white leading-tight">{st.title}</span>
              </div>
            );
          })}
        </div>

        {/* Progress Bar & Live Status Note */}
        <div className="space-y-2">
          <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all duration-500"
              style={{ width: `${pipelineStep * 20}%` }}
            />
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-emerald-700 dark:text-emerald-300">{activeStepText}</span>
            <span className="text-slate-500 font-mono">Step {pipelineStep}/5</span>
          </div>
        </div>
      </div>

      {/* Right: Participant Snapshot Card (~4 cols) */}
      <aside className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] p-5 space-y-3">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-sm font-bold text-[#0B1F33] dark:text-white">
            {isHi ? "प्रतिभागी सारांश" : "Participant Summary"}
          </h3>
          <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
            {isHi ? "सत्यापित" : "Validated"}
          </span>
        </div>

        <div className="space-y-2 text-xs">
          {selectedCamp && (
            <div className="flex justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
              <span className="text-slate-500">Camp</span>
              <span className="font-bold text-[#0B1F33] dark:text-white text-right truncate max-w-[180px]">{selectedCamp.name}</span>
            </div>
          )}
          <div className="flex justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
            <span className="text-slate-500">Name</span>
            <span className="font-bold text-[#0B1F33] dark:text-white">{registrationData.full_name}</span>
          </div>
          <div className="flex justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
            <span className="text-slate-500">Age / Gender</span>
            <span className="font-bold text-[#0B1F33] dark:text-white">
              {registrationData.age} Yrs • {registrationData.gender}
            </span>
          </div>
          <div className="flex justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
            <span className="text-slate-500">Mobile</span>
            <span className="font-mono font-bold text-[#0B1F33] dark:text-white">{registrationData.mobile_number}</span>
          </div>
          <div className="flex justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
            <span className="text-slate-500">Service</span>
            <span className="font-bold text-emerald-700 dark:text-emerald-400">{registrationData.health_service}</span>
          </div>
        </div>
      </aside>
    </div>
  );
}
