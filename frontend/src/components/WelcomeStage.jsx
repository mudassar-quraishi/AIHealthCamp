import React from "react";
import { TRANSLATIONS } from "../translations";

export default function WelcomeStage({ onStart, language = "en" }) {
  const t = TRANSLATIONS[language]?.welcome || TRANSLATIONS.en.welcome;

  const serviceIcons = [
    "stethoscope",
    "monitor_heart",
    "bloodtype",
    "visibility",
    "dentistry",
  ];

  return (
    <div className="w-full flex flex-col items-center">
      {/* Hero Atmosphere */}
      <div className="relative w-full overflow-hidden px-4 md:px-8 py-12 lg:py-16">
        <div className="absolute -top-32 -left-32 w-96 h-96 rounded-full bg-secondary-container/20 blur-3xl pointer-events-none"></div>
        <div className="absolute top-1/3 -right-24 w-[500px] h-[500px] rounded-full bg-primary-fixed/30 blur-3xl pointer-events-none"></div>

        <div className="max-w-5xl mx-auto w-full relative z-10 flex flex-col items-center text-center pt-2">
          {/* Main Title */}
          <h1 className="font-headline-xl text-3xl md:text-5xl font-extrabold text-primary tracking-tight max-w-3xl leading-tight">
            {t.titleLine1} <br />
            <span className="text-secondary bg-clip-text">{t.titleLine2}</span>
          </h1>

          {/* Subtitle */}
          <p className="mt-4 text-on-surface-variant font-body-lg text-base md:text-lg max-w-2xl leading-relaxed">
            {t.subtitle}
          </p>

          {/* Primary Action Button */}
          <div className="mt-8 flex flex-col sm:flex-row items-center gap-4">
            <button
              onClick={onStart}
              className="flex items-center gap-2 px-6 py-3.5 rounded-xl bg-primary hover:bg-primary-container text-on-primary font-headline-sm text-base font-semibold shadow-lg hover:shadow-xl transition-all duration-200 active:scale-95 group cursor-pointer"
              type="button"
            >
              <span>{t.startButton}</span>
              <span className="material-symbols-outlined text-[20px] text-secondary group-hover:translate-x-1 transition-transform">
                arrow_forward
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Architectural Pillars / Features */}
      <div className="w-full max-w-5xl mx-auto px-4 md:px-8 pb-12">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {t.pillars.map((pillar, i) => {
            const icons = ["smart_toy", "verified_user", "how_to_reg"];
            return (
              <div
                key={pillar.title}
                className="p-6 rounded-2xl bg-surface-container-lowest border border-surface-container-high/60 shadow-sm flex flex-col gap-3"
              >
                <div className="w-10 h-10 rounded-xl bg-primary-container text-secondary flex items-center justify-center shadow-inner">
                  <span className="material-symbols-outlined text-[22px]">
                    {icons[i] || "check"}
                  </span>
                </div>
                <h3 className="font-headline-sm text-lg font-bold text-on-surface">
                  {pillar.title}
                </h3>
                <p className="font-body-md text-sm text-on-surface-variant leading-relaxed">
                  {pillar.desc}
                </p>
              </div>
            );
          })}
        </div>

        {/* Camp Services Grid */}
        <div className="mt-12 bg-surface-container-lowest border border-surface-container-high/60 rounded-2xl p-6 md:p-8 shadow-sm">
          <div className="flex flex-col md:flex-row md:items-center justify-between pb-6 border-b border-surface-container-high gap-2">
            <div>
              <span className="font-label-sm text-xs font-semibold uppercase tracking-wider text-secondary">
                {t.servicesSubtitle}
              </span>
              <h2 className="font-headline-sm text-xl font-bold text-primary">
                {t.servicesHeader}
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-6">
            {t.services.map((svc, i) => (
              <div
                key={svc.title}
                className="p-4 rounded-xl bg-surface-container-low hover:bg-surface-container transition-all border border-surface-container-high/50 flex flex-col gap-2 group cursor-pointer"
                onClick={onStart}
              >
                <div className="flex items-center justify-between">
                  <span className="material-symbols-outlined text-[24px] text-secondary group-hover:scale-110 transition-transform">
                    {serviceIcons[i] || "medical_services"}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-surface-container text-on-surface-variant font-label-sm text-[10px] font-semibold">
                    {svc.tag}
                  </span>
                </div>
                <h4 className="font-headline-sm text-base font-bold text-on-surface">{svc.title}</h4>
                <p className="font-body-md text-xs text-on-surface-variant leading-relaxed">{svc.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
