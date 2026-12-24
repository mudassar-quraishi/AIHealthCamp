import React from 'react';
import { Clock, Moon, Plus, Sun, Sunrise, Sunset, X } from 'lucide-react';

const QUICK_TIME_PRESETS = [
  { time: '07:30', labelEn: 'Early / Empty Stomach', labelHi: 'सुबह खाली पेट' },
  { time: '09:00', labelEn: 'After Breakfast', labelHi: 'नाश्ते के बाद' },
  { time: '13:30', labelEn: 'Afternoon / Lunch', labelHi: 'दोपहर भोजन के बाद' },
  { time: '18:00', labelEn: 'Evening', labelHi: 'शाम' },
  { time: '21:30', labelEn: 'Night / Bedtime', labelHi: 'रात्रि सोते समय' },
];

export function format12Hour(hhmm) {
  const parts = String(hhmm || '').trim().split(':');
  if (parts.length !== 2) return hhmm || '--:--';
  const hh = Number(parts[0]);
  const mm = Number(parts[1]);
  if (Number.isNaN(hh) || Number.isNaN(mm)) return hhmm || '--:--';
  const suffix = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${String(mm).padStart(2, '0')} ${suffix}`;
}

function getSlotMeta(hhmm, isHi) {
  const hh = Number(String(hhmm || '08:00').split(':')[0]);
  if (hh >= 4 && hh < 9) {
    return {
      icon: Sunrise,
      label: isHi ? 'सुबह' : 'Early',
      cls: 'text-amber-700 bg-amber-50 dark:bg-amber-950/50 dark:text-amber-300 border-amber-200 dark:border-amber-800',
    };
  }
  if (hh >= 9 && hh < 12) {
    return {
      icon: Sun,
      label: isHi ? 'प्रातः' : 'Morning',
      cls: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
    };
  }
  if (hh >= 12 && hh < 17) {
    return {
      icon: Sun,
      label: isHi ? 'दोपहर' : 'Afternoon',
      cls: 'text-sky-700 bg-sky-50 dark:bg-sky-950/50 dark:text-sky-300 border-sky-200 dark:border-sky-800',
    };
  }
  if (hh >= 17 && hh < 21) {
    return {
      icon: Sunset,
      label: isHi ? 'शाम' : 'Evening',
      cls: 'text-orange-700 bg-orange-50 dark:bg-orange-950/50 dark:text-orange-300 border-orange-200 dark:border-orange-800',
    };
  }
  return {
    icon: Moon,
    label: isHi ? 'रात्रि' : 'Night',
    cls: 'text-indigo-700 bg-indigo-50 dark:bg-indigo-950/50 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800',
  };
}

export function normalizeTimesArray(value) {
  const arr = Array.isArray(value)
    ? value
    : String(value || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
  const valid = [];
  arr.forEach((t) => {
    const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(t).trim());
    if (match) {
      const normalized = `${String(Number(match[1])).padStart(2, '0')}:${match[2]}`;
      if (!valid.includes(normalized)) valid.push(normalized);
    }
  });
  return valid.sort();
}

export default function MedicineTimePicker({
  times = ['08:00'],
  onChange,
  language = 'en',
  medicineName = 'Medicine',
  compact = false,
}) {
  const isHi = language === 'hi';
  const normalized = normalizeTimesArray(times);
  const activeTimes = normalized.length > 0 ? normalized : ['08:00'];

  const updateSlot = (index, nextValue) => {
    if (!nextValue) return;
    const copy = [...activeTimes];
    copy[index] = nextValue;
    onChange(normalizeTimesArray(copy));
  };

  const removeSlot = (index) => {
    if (activeTimes.length <= 1) return;
    const copy = activeTimes.filter((_, idx) => idx !== index);
    onChange(copy);
  };

  const togglePreset = (presetTime) => {
    if (activeTimes.includes(presetTime)) {
      if (activeTimes.length > 1) {
        onChange(activeTimes.filter((t) => t !== presetTime));
      }
      return;
    }
    onChange(normalizeTimesArray([...activeTimes, presetTime]));
  };

  const addCustomSlot = () => {
    const candidates = ['08:00', '13:00', '18:00', '20:00', '22:00', '10:00', '16:00'];
    const nextSlot = candidates.find((c) => !activeTimes.includes(c)) || '12:00';
    onChange(normalizeTimesArray([...activeTimes, nextSlot]));
  };

  return (
    <div className="space-y-2.5 w-full">
      {/* Active Time Slots Row */}
      <div className="flex flex-wrap items-center gap-2">
        {activeTimes.map((t, idx) => {
          const meta = getSlotMeta(t, isHi);
          const Icon = meta.icon;
          return (
            <div
              key={`${t}-${idx}`}
              className="inline-flex items-center gap-1.5 pl-2 pr-1.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xs"
            >
              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-semibold ${meta.cls}`}>
                <Icon className="w-3 h-3" />
                <span>{meta.label}</span>
              </span>
              <input
                type="time"
                aria-label={`${isHi ? 'रिमाइंडर समय' : 'Reminder time'} ${idx + 1} for ${medicineName}`}
                value={t}
                onChange={(e) => updateSlot(idx, e.target.value)}
                className="bg-transparent text-xs font-mono font-bold text-[#0B1F33] dark:text-white outline-none cursor-pointer w-[84px]"
              />
              <span className="text-[10px] font-medium text-slate-400 hidden sm:inline">
                ({format12Hour(t)})
              </span>
              {activeTimes.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeSlot(idx)}
                  aria-label={`${isHi ? 'समय हटाएं' : 'Remove time'} ${t}`}
                  className="p-0.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        })}

        <button
          type="button"
          onClick={addCustomSlot}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-dashed border-emerald-500/60 bg-emerald-50/40 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 text-[11px] font-semibold cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{isHi ? 'समय जोड़ें' : 'Add Slot'}</span>
        </button>
      </div>

      {/* Quick Time-of-Day Preset Chips */}
      {!compact && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1 mr-1">
            <Clock className="w-3 h-3" />
            <span>{isHi ? 'त्वरित समय:' : 'Quick presets:'}</span>
          </span>
          {QUICK_TIME_PRESETS.map((preset) => {
            const active = activeTimes.includes(preset.time);
            return (
              <button
                key={preset.time}
                type="button"
                onClick={() => togglePreset(preset.time)}
                className={`px-2 py-0.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0B1F33] text-white border-[#0B1F33] dark:bg-emerald-700 dark:border-emerald-700'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-500'
                }`}
              >
                {isHi ? preset.labelHi : preset.labelEn} • {format12Hour(preset.time)}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
