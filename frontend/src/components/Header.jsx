import React from "react";

export default function Header({
  currentStage,
  maxStageIndex = 0,
  language = "en",
  onLanguageChange,
  onReset,
  onNavigate,
}) {
  const stages = [
    { id: "WELCOME", label: language === "hi" ? "स्वागत" : "Welcome" },
    { id: "CHAT", label: language === "hi" ? "रजिस्ट्रेशन चैट" : "Registration Chat" },
    { id: "REVIEW", label: language === "hi" ? "समीक्षा (Review)" : "Review" },
    { id: "RPA_PROCESSING", label: language === "hi" ? "प्रोसेसिंग" : "Processing" },
    { id: "CONFIRMED", label: language === "hi" ? "कन्फर्मेशन" : "Confirmation" },
  ];

  const getStageIndex = (stageId) => stages.findIndex((s) => s.id === stageId);
  const currentIndex = getStageIndex(currentStage);
  const effectiveMaxIndex = Math.max(currentIndex, maxStageIndex);

  return (
    <header className="fixed top-0 w-full z-50 bg-surface/90 backdrop-blur-xl border-b border-surface-container-high/60 shadow-[0_1px_8px_rgba(0,0,0,0.03)] no-print">
      <div className="h-16 w-full max-w-7xl mx-auto px-4 md:px-8 flex items-center justify-between gap-4">
        {/* Brand / Logo */}
        <div 
          className="flex items-center gap-3 cursor-pointer"
          onClick={() => onNavigate("WELCOME")}
        >
          <div className="w-9 h-9 rounded-xl bg-[#0B1F33] flex items-center justify-center p-1.5 shadow-sm ring-1 ring-secondary/20">
            <svg viewBox="0 0 32 32" className="w-full h-full" fill="none">
              <path
                d="M 4 16 H 9 L 12 10 L 16 22 L 19 14 L 21 16 H 26"
                stroke="#18B7A0"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="26" cy="16" r="2.5" fill="#4D9DE0" />
              <circle cx="4" cy="16" r="1.5" fill="#18B7A0" />
            </svg>
          </div>
          <div className="flex flex-col">
            <span className="font-headline-sm text-base font-extrabold text-primary tracking-tight">
              CAMP<span className="text-secondary font-black">PULSE</span> AI
            </span>
          </div>
        </div>

        {/* Desktop Pipeline Breadcrumb Conduit */}
        <nav className="hidden lg:flex items-center gap-1 bg-surface-container-low px-3 py-1.5 rounded-full border border-surface-container-high">
          {stages.map((stage, idx) => {
            const isActive = currentStage === stage.id;
            const isCompleted = effectiveMaxIndex > idx;
            // Any previous or unlocked stage is clickable to easily preview
            const isClickable = idx <= effectiveMaxIndex || (stage.id === "CHAT" && currentStage === "WELCOME");

            return (
              <React.Fragment key={stage.id}>
                <button
                  type="button"
                  onClick={() => {
                    if (isClickable && !isActive && onNavigate) {
                      onNavigate(stage.id);
                    }
                  }}
                  disabled={!isClickable || isActive}
                  title={
                    isActive
                      ? `Current stage: ${stage.label}`
                      : isClickable
                      ? `Go to ${stage.label}`
                      : `${stage.label} (Pending previous steps)`
                  }
                  className={`px-2.5 py-1 rounded-full font-label-md text-xs transition-all flex items-center gap-1.5 select-none ${
                    isActive
                      ? "bg-primary-container text-secondary-container font-semibold shadow-sm cursor-default"
                      : isCompleted
                      ? "text-secondary font-medium hover:bg-secondary/15 hover:text-secondary cursor-pointer active:scale-95"
                      : isClickable
                      ? "text-on-surface-variant hover:bg-surface-container hover:text-on-surface cursor-pointer active:scale-95"
                      : "text-on-surface-variant/40 font-normal cursor-not-allowed"
                  }`}
                >
                  {isCompleted && (
                    <span className="material-symbols-outlined text-[13px] text-secondary">
                      check
                    </span>
                  )}
                  <span>{stage.label}</span>
                </button>
                {idx < stages.length - 1 && (
                  <span className="text-outline-variant/60 text-[11px] select-none">→</span>
                )}
              </React.Fragment>
            );
          })}
        </nav>

        {/* System Language Toggle & Active Status Indicator */}
        <div className="flex items-center gap-2.5">
          {/* Bilingual Language Switcher Toggle */}
          <div className="flex items-center bg-surface-container rounded-lg p-0.5 border border-surface-container-high/80 shadow-sm text-xs select-none">
            <button
              type="button"
              onClick={() => onLanguageChange && onLanguageChange("en")}
              title="Switch chatbot to English"
              className={`px-2 py-0.5 rounded-md font-label-md text-[11px] font-semibold transition-all ${
                language === "en"
                  ? "bg-[#0B1F33] text-white shadow-sm"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => onLanguageChange && onLanguageChange("hi")}
              title="चैटबॉट को हिन्दी में बदलें"
              className={`px-2 py-0.5 rounded-md font-label-md text-[11px] font-semibold transition-all ${
                language === "hi"
                  ? "bg-secondary text-[#003830] shadow-sm font-bold"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              हिन्दी
            </button>
          </div>

          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-container-low border border-surface-container-high">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-secondary opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-secondary"></span>
            </span>
            <span className="font-label-sm text-[11px] text-on-surface-variant font-medium">
              {language === "hi" ? "सक्रिय" : "Active"}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}
