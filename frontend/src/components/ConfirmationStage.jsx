import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import {
  BadgeCheck,
  CheckCircle2,
  Download,
  Home,
  PlusCircle,
  Printer,
  QrCode,
  ShieldCheck,
} from "lucide-react";
import { TRANSLATIONS } from "../translations";
import { apiFetch, downloadProtectedFile } from "../services/api";

export default function ConfirmationStage({
  resultData,
  registrationData,
  selectedCamp,
  onReset,
  language = "en",
}) {
  const t = TRANSLATIONS[language]?.confirmation || TRANSLATIONS.en.confirmation;
  const isHi = language === "hi";
  const [passDetails, setPassDetails] = useState(null);

  const reqId = resultData?.request_id;
  const regId = passDetails?.registration_code || resultData?.registration_id || "HC20260001";
  const processedAt = resultData?.processed_at
    ? new Date(resultData.processed_at).toLocaleDateString(isHi ? "hi-IN" : "en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : new Date().toLocaleDateString(isHi ? "hi-IN" : "en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });

  useEffect(() => {
    if (!reqId) return;
    let active = true;
    apiFetch(`/api/v1/registrations/${reqId}/pass`)
      .then((data) => {
        if (active && data) setPassDetails(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [reqId]);

  return (
    <div className="space-y-5">
      {/* Credential Card */}
      <div
        id="credentialPassCard"
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] overflow-hidden"
      >
        <div className="bg-[#0B1F33] px-6 py-4 text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center">
              <BadgeCheck className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[10px] uppercase tracking-wider text-emerald-300 font-semibold block">
                {passDetails?.camp_name || selectedCamp?.name || t.passBandSub}
              </span>
              <h2 className="text-base font-bold text-white">{t.passBandTitle}</h2>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-bold">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{t.statusConfirmed}</span>
          </span>
        </div>

        <div className="p-6 space-y-5">
          {/* Registration ID & Signed QR */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold block">
                {isHi ? "शिविर पंजीकरण आईडी" : "Camp Registration ID"}
              </span>
              <div className="text-3xl font-extrabold font-mono text-[#0B1F33] dark:text-white tracking-tight">
                {regId}
              </div>
              <div className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                <ShieldCheck className="w-4 h-4" />
                <span>
                  {resultData?.verified_in_excel
                    ? isHi
                      ? "UiPath और Excel रजिस्ट्री में सत्यापित"
                      : "Verified in UiPath & Excel Registry"
                    : isHi
                    ? "आधिकारिक स्वास्थ्य शिविर प्रविष्टि सत्यापित"
                    : "Verified Official Camp Registry Entry"}
                </span>
              </div>
              {(passDetails?.camp_location || selectedCamp?.location) && (
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {passDetails?.camp_location || selectedCamp?.location} • {passDetails?.camp_date || selectedCamp?.camp_date || processedAt}
                </div>
              )}
            </div>

            <div className="flex flex-col items-center gap-1.5 self-start sm:self-auto">
              {passDetails?.qr_image_data_url ? (
                <img
                  src={passDetails.qr_image_data_url}
                  alt={`QR Pass ${regId}`}
                  className="w-24 h-24 rounded-xl border border-slate-200 bg-white p-1"
                />
              ) : (
                <div className="w-24 h-24 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-700 dark:text-emerald-300">
                  <QrCode className="w-10 h-10" />
                </div>
              )}
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                {passDetails?.token_number || "Signed QR Pass"}
              </span>
            </div>
          </div>

          {/* Participant Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800">
              <span className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold block">
                {t.labels.candidateName}
              </span>
              <span className="text-sm font-bold text-[#0B1F33] dark:text-white mt-1 block">
                {registrationData.full_name || "N/A"}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800">
              <span className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold block">
                {t.labels.ageGender}
              </span>
              <span className="text-sm font-bold text-[#0B1F33] dark:text-white mt-1 block">
                {registrationData.age} {t.yearsSuffix} • {registrationData.gender}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800">
              <span className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold block">
                {t.labels.mobile}
              </span>
              <span className="text-sm font-bold font-mono text-[#0B1F33] dark:text-white mt-1 block">
                {registrationData.mobile_number || "N/A"}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 sm:col-span-2">
              <span className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold block">
                {isHi ? "निवास का पता" : "Residential Address"}
              </span>
              <span className="text-sm font-bold text-[#0B1F33] dark:text-white mt-1 block">
                {registrationData.address || "N/A"}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800">
              <span className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold block">
                {t.labels.serviceBay}
              </span>
              <span className="text-sm font-bold text-emerald-700 dark:text-emerald-400 mt-1 block">
                {registrationData.health_service || "General Checkup"}
              </span>
            </div>

            {(registrationData.symptoms || registrationData.additional_details) && (
              <div className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 sm:col-span-3">
                <span className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold block">
                  {isHi ? "लक्षण एवं चिकित्सा नोट्स" : "Triage Symptoms & Medical Notes"}
                </span>
                <span className="text-xs font-semibold text-[#0B1F33] dark:text-white mt-1 block">
                  {[
                    registrationData.symptoms,
                    registrationData.additional_details &&
                    !["none", "none reported", "na"].includes(registrationData.additional_details.toLowerCase())
                      ? `Notes: ${registrationData.additional_details}`
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" • ")}
                </span>
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span>
              {isHi
                ? "कृपया यह डिजिटल पास शिविर के चेक-इन डेस्क पर प्रस्तुत करें।"
                : "Please present this signed QR pass at the camp triage desk for check-in."}
            </span>
            <span>{isHi ? "जारी तिथि:" : "Issued:"} {processedAt}</span>
          </div>
        </div>
      </div>

      {/* Unified Portal Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to="/portal/passes"
            className="px-4 py-2.5 rounded-xl bg-[#0B1F33] hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5"
          >
            <QrCode className="w-3.5 h-3.5 text-emerald-400" />
            <span>{isHi ? "मेरे सभी हेल्थ पास" : "My Health Passes"}</span>
          </Link>

          <Link
            to="/portal/patient"
            className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5"
          >
            <Home className="w-3.5 h-3.5" />
            <span>{isHi ? "डैशबोर्ड पर जाएं" : "Patient Home"}</span>
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => window.print()}
            className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{t.printBtn}</span>
          </button>

          {reqId && (
            <button
              type="button"
              onClick={() => downloadProtectedFile(`/api/v1/registrations/${reqId}/pass.pdf`, `HealthPass_${regId}.pdf`)}
              className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isHi ? "पास PDF डाउनलोड करें" : "Download Pass PDF"}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onReset}
            className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            <span>{t.restartBtn}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
