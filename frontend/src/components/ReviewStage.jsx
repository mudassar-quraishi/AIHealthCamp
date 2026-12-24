import React, { useState } from "react";
import {
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  Info,
  Loader2,
  MapPin,
  Pencil,
  Phone,
  ShieldCheck,
  Stethoscope,
  User,
  Users,
  X,
} from "lucide-react";
import { TRANSLATIONS } from "../translations";

const FIELD_ICONS = {
  full_name: User,
  age: Calendar,
  gender: Users,
  mobile_number: Phone,
  address: MapPin,
  health_service: Stethoscope,
  symptoms: ClipboardList,
  additional_details: Info,
};

export default function ReviewStage({
  registrationData,
  selectedCamp,
  onUpdateRegistrationData,
  onConfirmSubmit,
  onBackToChat,
  isSubmitting,
  alreadyRegisteredInCamp = false,
  language = "en",
}) {
  const t = TRANSLATIONS[language]?.review || TRANSLATIONS.en.review;
  const isHi = language === "hi";
  const [editingField, setEditingField] = useState(null);
  const [editValue, setEditValue] = useState("");

  const fields = [
    { key: "full_name", label: t.fieldLabels.full_name, value: registrationData.full_name },
    {
      key: "age",
      label: t.fieldLabels.age,
      value: registrationData.age ? `${registrationData.age} ${t.yearsSuffix}` : "",
    },
    { key: "gender", label: t.fieldLabels.gender, value: registrationData.gender },
    { key: "mobile_number", label: t.fieldLabels.mobile_number, value: registrationData.mobile_number },
    { key: "address", label: t.fieldLabels.address, value: registrationData.address },
    { key: "health_service", label: t.fieldLabels.health_service, value: registrationData.health_service },
    {
      key: "symptoms",
      label: t.fieldLabels.symptoms || (isHi ? "वर्तमान लक्षण" : "Symptoms / Concern"),
      value: registrationData.symptoms,
    },
    {
      key: "additional_details",
      label: t.fieldLabels.additional_details || (isHi ? "अतिरिक्त जानकारी" : "Medical Notes / Allergies"),
      value: registrationData.additional_details,
    },
  ];

  const startEdit = (key, currentVal) => {
    setEditingField(key);
    const raw =
      key === "age" && currentVal ? String(currentVal).replace(/ Years| वर्ष/g, "") : currentVal || "";
    setEditValue(raw);
  };

  const saveEdit = () => {
    if (editingField) {
      let finalVal = editValue.trim();
      if (editingField === "age" && finalVal) {
        finalVal = parseInt(finalVal, 10) || registrationData.age;
      }
      onUpdateRegistrationData({
        ...registrationData,
        [editingField]: finalVal,
      });
      setEditingField(null);
    }
  };

  const isFormValid =
    registrationData.full_name &&
    registrationData.age &&
    registrationData.gender &&
    registrationData.mobile_number &&
    registrationData.address &&
    registrationData.health_service;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] overflow-hidden">
      {/* Header Strip */}
      <div className="bg-[#0B1F33] px-6 py-4 text-white flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] uppercase tracking-wider text-emerald-300 font-semibold block">
              {t.cardHeader}
            </span>
            <h2 className="text-base font-bold text-white">
              {registrationData.full_name || (isHi ? "नया प्रतिभागी" : "Participant Details")}
            </h2>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {selectedCamp && (
            <span className="px-3 py-1 rounded-full bg-white/10 text-slate-200 text-xs font-medium">
              {selectedCamp.name}
            </span>
          )}
          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-semibold">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{isFormValid ? t.allVerified : isHi ? "विवरण अपूर्ण" : "Incomplete"}</span>
          </span>
        </div>
      </div>

      {/* 6 Editable Field Cards */}
      <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {fields.map((field) => {
          const IconComp = FIELD_ICONS[field.key] || User;
          return (
            <div
              key={field.key}
              className="p-4 rounded-xl bg-slate-50/70 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
                  <IconComp className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  <span>{field.label}</span>
                </div>
                <button
                  type="button"
                  onClick={() => startEdit(field.key, field.value)}
                  className="text-[11px] text-emerald-700 dark:text-emerald-400 hover:underline font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Pencil className="w-3 h-3" />
                  <span>{t.editBtn}</span>
                </button>
              </div>

              {editingField === field.key ? (
                <div className="flex items-center gap-1.5 mt-1">
                  <input
                    type="text"
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 border rounded-lg text-xs font-medium"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={saveEdit}
                    className="p-1.5 rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 cursor-pointer"
                    title={t.saveBtn}
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingField(null)}
                    className="p-1.5 rounded-lg border text-slate-500 hover:bg-slate-100 cursor-pointer"
                    title={t.cancelBtn}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div
                  className={`text-sm font-bold truncate ${
                    field.value
                      ? "text-[#0B1F33] dark:text-white"
                      : "text-rose-600 italic text-xs font-normal"
                  }`}
                >
                  {field.value ||
                    (isHi ? "विवरण गायब — एडिट पर क्लिक करें" : "Missing — click Edit to fill")}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Confirmation Footer */}
      <div className="px-6 py-4 bg-slate-50/80 dark:bg-slate-800/50 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <Info className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
          <span>{t.notice}</span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onBackToChat}
            disabled={isSubmitting}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{t.backToChat}</span>
          </button>

          <button
            type="button"
            onClick={onConfirmSubmit}
            disabled={!isFormValid || isSubmitting || alreadyRegisteredInCamp}
            className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-2 shadow-sm cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t.submittingBtn}</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>{t.confirmBtn}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
