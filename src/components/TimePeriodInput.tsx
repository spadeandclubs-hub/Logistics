import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

interface TimePeriodInputProps {
  label: string;
  value: string;
  onChange: (nextValue: string) => void;
  accent?: 'sky' | 'violet';
}

const getCurrentClockPeriod = (): 'AM' | 'PM' => {
  return new Date().getHours() >= 12 ? 'PM' : 'AM';
};

const to12HourDisplay = (
  hour24: number,
  minute: number,
  explicitPeriod?: 'AM' | 'PM' | ''
): { formattedTime: string; period: 'AM' | 'PM' } => {
  const clampedH = Math.max(0, Math.min(23, hour24));
  const clampedM = Math.max(0, Math.min(59, minute));

  if (clampedH === 0) {
    return {
      formattedTime: `12:${String(clampedM).padStart(2, '0')}`,
      period: explicitPeriod || 'AM',
    };
  }
  if (clampedH === 12) {
    return {
      formattedTime: `12:${String(clampedM).padStart(2, '0')}`,
      period: explicitPeriod || getCurrentClockPeriod(),
    };
  }
  if (clampedH >= 13) {
    return {
      formattedTime: `${String(clampedH - 12).padStart(2, '0')}:${String(clampedM).padStart(2, '0')}`,
      period: 'PM',
    };
  }
  return {
    formattedTime: `${String(clampedH).padStart(2, '0')}:${String(clampedM).padStart(2, '0')}`,
    period: explicitPeriod || getCurrentClockPeriod(),
  };
};

const parseTimeValue = (raw: string): { timePart: string; period: 'AM' | 'PM' | '' } => {
  const trimmed = (raw || '').trim().toUpperCase();
  if (!trimmed) return { timePart: '', period: '' };

  const match = trimmed.match(/^(.*?)\s*(AM|PM)$/i);
  if (match) {
    return {
      timePart: (match[1] || '').trim(),
      period: match[2].toUpperCase() as 'AM' | 'PM',
    };
  }
  return { timePart: trimmed, period: '' };
};

export const formatTimeWithAutoPeriod = (raw: string): string => {
  const { timePart, period } = parseTimeValue(raw);
  const clean = timePart.replace(/[^0-9:]/g, '').trim();
  if (!clean) return '';

  let hNum = NaN;
  let mNum = 0;

  if (clean.includes(':')) {
    const [hRaw = '', mRaw = ''] = clean.split(':');
    hNum = parseInt(hRaw, 10);
    mNum = parseInt(mRaw.slice(0, 2) || '0', 10);
  } else {
    const digits = clean.replace(/\D/g, '');
    if (!digits) return '';
    if (digits.length <= 2) {
      hNum = parseInt(digits, 10);
      mNum = 0;
    } else if (digits.length === 3) {
      hNum = parseInt(digits.slice(0, 1), 10);
      mNum = parseInt(digits.slice(1, 3), 10);
    } else {
      hNum = parseInt(digits.slice(0, 2), 10);
      mNum = parseInt(digits.slice(2, 4), 10);
    }
  }

  if (Number.isNaN(hNum)) return '';
  if (Number.isNaN(mNum)) mNum = 0;

  const { formattedTime, period: resolvedPeriod } = to12HourDisplay(hNum, mNum, period);
  return `${formattedTime} ${resolvedPeriod}`;
};

export const TimePeriodInput: React.FC<TimePeriodInputProps> = ({
  label,
  value,
  onChange,
  accent = 'sky',
}) => {
  const { timePart, period } = parseTimeValue(value);
  const [pendingPeriod, setPendingPeriod] = useState<'AM' | 'PM' | ''>(period);
  const manualPeriodRef = useRef<boolean>(false);

  useEffect(() => {
    if (period) {
      setPendingPeriod(period);
    } else if (!timePart) {
      setPendingPeriod('');
      manualPeriodRef.current = false;
    }
  }, [period, timePart]);

  const activePeriod = period || pendingPeriod;

  const focusBorderClass =
    accent === 'violet' ? 'focus:border-violet-500' : 'focus:border-sky-500';
  const activePeriodBtnClass =
    accent === 'violet'
      ? 'bg-violet-600 text-white shadow-sm'
      : 'bg-sky-600 text-white shadow-sm';

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let raw = e.target.value.toUpperCase();

    // Support typing or pasting "08:30 AM", "830PM", or single-letter "830a"/"130p"
    let explicitTypedPeriod: 'AM' | 'PM' | '' = '';
    if (raw.includes('AM') || raw.endsWith('A')) {
      explicitTypedPeriod = 'AM';
      manualPeriodRef.current = true;
      setPendingPeriod('AM');
      raw = raw.replace(/AM|A$/g, '');
    } else if (raw.includes('PM') || raw.endsWith('P')) {
      explicitTypedPeriod = 'PM';
      manualPeriodRef.current = true;
      setPendingPeriod('PM');
      raw = raw.replace(/PM|P$/g, '');
    }

    let cleaned = raw.replace(/[^0-9:]/g, '');

    // Auto-insert colon when typing forward with 3-4 consecutive digits (e.g. 0830 -> 08:30)
    if (
      cleaned.length > timePart.length &&
      !cleaned.includes(':') &&
      cleaned.length >= 3
    ) {
      if (cleaned.length === 4) {
        cleaned = `${cleaned.slice(0, 2)}:${cleaned.slice(2, 4)}`;
      } else if (cleaned.length === 3 && parseInt(cleaned[0], 10) > 1) {
        cleaned = `${cleaned.slice(0, 1)}:${cleaned.slice(1, 3)}`;
      }
    }

    // Keep at most one colon and reasonable length
    const colonParts = cleaned.split(':');
    if (colonParts.length > 2) {
      cleaned = `${colonParts[0]}:${colonParts.slice(1).join('')}`;
    }
    if (cleaned.length > 5) {
      cleaned = cleaned.slice(0, 5);
    }

    if (!cleaned) {
      if (!manualPeriodRef.current) {
        setPendingPeriod('');
      }
      onChange('');
      return;
    }

    let nextPeriod: 'AM' | 'PM' =
      explicitTypedPeriod ||
      (manualPeriodRef.current && activePeriod ? activePeriod : '') ||
      getCurrentClockPeriod();

    // If user typed a 24-hour time (e.g. 14:30 or 00:15), convert cleanly to 12-hour with its period
    if (cleaned.includes(':')) {
      const [hStr = '', mStr = ''] = cleaned.split(':');
      const hNum = parseInt(hStr, 10);
      const mNum = parseInt(mStr.slice(0, 2) || '0', 10);
      if (!Number.isNaN(hNum) && mStr.length >= 2) {
        if (hNum >= 13 && hNum <= 23) {
          const converted = to12HourDisplay(hNum, Number.isNaN(mNum) ? 0 : mNum);
          cleaned = converted.formattedTime;
          nextPeriod = converted.period;
        } else if (hNum === 0 && !explicitTypedPeriod && !manualPeriodRef.current) {
          const converted = to12HourDisplay(0, Number.isNaN(mNum) ? 0 : mNum);
          cleaned = converted.formattedTime;
          nextPeriod = converted.period;
        }
      }
    }

    setPendingPeriod(nextPeriod);
    onChange(`${cleaned} ${nextPeriod}`);
  };

  const handleBlur = () => {
    if (!timePart) {
      if (value) onChange('');
      return;
    }
    const formatted = formatTimeWithAutoPeriod(
      activePeriod ? `${timePart} ${activePeriod}` : value
    );
    if (!formatted) {
      onChange('');
      return;
    }
    const parsed = parseTimeValue(formatted);
    if (parsed.period) {
      setPendingPeriod(parsed.period);
    }
    onChange(formatted);
  };

  const handleSelectPeriod = (nextPeriod: 'AM' | 'PM') => {
    manualPeriodRef.current = true;
    setPendingPeriod(nextPeriod);
    if (timePart) {
      onChange(`${timePart} ${nextPeriod}`);
    }
  };

  const handleClear = () => {
    manualPeriodRef.current = false;
    setPendingPeriod('');
    onChange('');
  };

  return (
    <div>
      <label className="block text-[10px] text-slate-400 mb-1">{label}</label>
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1 min-w-0">
          <input
            type="text"
            inputMode="numeric"
            value={timePart}
            onChange={handleTextChange}
            onBlur={handleBlur}
            placeholder="--:--"
            maxLength={5}
            className={`w-full px-2.5 py-1.5 ${
              value || activePeriod ? 'pr-6' : ''
            } bg-[#0C0F16] border border-white/[0.1] rounded-lg text-white text-xs font-mono tabular-nums placeholder-slate-500 focus:outline-none ${focusBorderClass}`}
          />
          {(value || activePeriod) && (
            <button
              type="button"
              onClick={handleClear}
              title="Reset to --:--"
              aria-label={`Clear ${label}`}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200 p-0.5 rounded cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div
          className="inline-flex items-center rounded-lg bg-[#090B10] border border-white/[0.1] p-0.5 shrink-0"
          role="group"
          aria-label={`${label} AM or PM`}
        >
          <button
            type="button"
            onClick={() => handleSelectPeriod('AM')}
            className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
              activePeriod === 'AM'
                ? activePeriodBtnClass
                : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            AM
          </button>
          <button
            type="button"
            onClick={() => handleSelectPeriod('PM')}
            className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
              activePeriod === 'PM'
                ? activePeriodBtnClass
                : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            PM
          </button>
        </div>
      </div>
    </div>
  );
};
