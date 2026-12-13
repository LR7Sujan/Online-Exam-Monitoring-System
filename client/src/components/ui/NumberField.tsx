import React, { useEffect, useId, useMemo, useState } from 'react';

export interface NumberFieldProps {
  value: number;
  onChange: (value: number) => void;
  label?: string;
  helperText?: string;
  error?: string;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  unit?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  size?: 'sm' | 'md';
  align?: 'start' | 'center';
  validateOnBlur?: 'clamp' | 'message';
  id?: string;
  ariaLabel?: string;
  ariaValueText?: string;
  className?: string;
  inputClassName?: string;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}

export function computeNumberFieldMinCh(
  min: number,
  max: number,
  decimals: number,
  unit?: string
): number {
  const fmt = (n: number) => (decimals > 0 ? n.toFixed(decimals) : String(Math.round(n)));
  const minLen = fmt(min).length;
  const maxLen = fmt(max).length;
  const unitLen = unit ? unit.length + 1 : 0;
  return Math.max(4, Math.max(minLen, maxLen) + unitLen + 2);
}

export function NumberField({
  value,
  onChange,
  label,
  helperText,
  error,
  min = 0,
  max = 99999,
  step = 1,
  decimals = 0,
  unit = '',
  placeholder,
  required = false,
  disabled = false,
  size = 'md',
  align = 'center',
  validateOnBlur = 'clamp',
  id,
  ariaLabel,
  ariaValueText,
  className = '',
  inputClassName = '',
  onKeyDown: externalOnKeyDown,
}: NumberFieldProps) {
  const generatedId = useId();
  const inputId = id ?? `number-field-${generatedId}`;
  const helperId = `${inputId}-helper`;

  const formatNum = (n: number): string =>
    decimals > 0 ? n.toFixed(decimals) : String(Math.round(n));

  const formatDisplay = (n: number): string =>
    unit ? `${formatNum(n)}${unit.startsWith(' ') || unit === 'x' || unit === '%' ? '' : ' '}${unit}` : formatNum(n);

  const clampAndSnap = (n: number, snap = true): number => {
    const clamped = Math.min(max, Math.max(min, n));
    const stepped = snap ? Math.round((clamped - min) / step) * step + min : clamped;
    const bounded = Math.min(max, Math.max(min, stepped));
    const factor = 10 ** decimals;
    return Math.round(bounded * factor) / factor;
  };

  const [draft, setDraft] = useState<string>(() =>
    Number.isFinite(value) ? formatDisplay(value) : ''
  );
  const [focused, setFocused] = useState(false);
  const [internalError, setInternalError] = useState<string | null>(null);

  useEffect(() => {
    if (!focused && Number.isFinite(value)) {
      setDraft(formatDisplay(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, focused, decimals, unit]);

  const minCh = useMemo(
    () => computeNumberFieldMinCh(min, max, decimals, unit),
    [min, max, decimals, unit]
  );

  const numericValue = Number.isFinite(value) ? value : min;

  const commitDraft = (raw: string) => {
    const trimmed = raw.trim();
    const cleaned = unit && trimmed.endsWith(unit) ? trimmed.slice(0, -unit.length).trim() : trimmed;
    const parsed = Number(cleaned);

    if (cleaned === '' || Number.isNaN(parsed)) {
      const fallback = clampAndSnap(min, true);
      setDraft(formatDisplay(fallback));
      setInternalError(null);
      onChange(fallback);
      return;
    }

    if (validateOnBlur === 'message' && (parsed < min || parsed > max)) {
      setInternalError(`Must be between ${formatNum(min)} and ${formatNum(max)}`);
      return;
    }

    setInternalError(null);
    const next = clampAndSnap(parsed, true);
    setDraft(formatDisplay(next));
    onChange(next);
  };

  const stepBy = (delta: number) => {
    if (disabled) return;
    setInternalError(null);
    const next = clampAndSnap(numericValue + delta, true);
    setDraft(focused ? formatNum(next) : formatDisplay(next));
    onChange(next);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const cleaned = unit && raw.endsWith(unit) ? raw.slice(0, -unit.length).trim() : raw;
    const allowedPattern = decimals > 0 ? /^-?\d*\.?\d*$/ : /^-?\d*$/;
    if (!allowedPattern.test(cleaned)) return;
    setDraft(raw);

    if (cleaned !== '' && cleaned !== '-' && cleaned !== '.') {
      const parsed = Number(cleaned);
      if (!Number.isNaN(parsed)) {
        if (parsed >= min && parsed <= max) {
          setInternalError(null);
        }
        onChange(clampAndSnap(parsed, false));
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      stepBy(step);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      stepBy(-step);
    } else if (e.key === 'Enter') {
      commitDraft(draft);
    }
    externalOnKeyDown?.(e);
  };

  const shownError = error ?? internalError;
  const heightCls = size === 'sm' ? 'h-9' : 'h-11';

  return (
    <div
      className={`flex flex-col shrink-0 ${
        align === 'center' ? 'items-center text-center' : 'items-start text-left'
      } ${className}`}
    >
      {label && (
        <label htmlFor={inputId} className="block mb-1.5 text-xs font-medium text-foreground">
          {label}
        </label>
      )}
      <input
        type="text"
        role="spinbutton"
        inputMode={decimals > 0 ? 'decimal' : 'numeric'}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={numericValue}
        aria-valuetext={ariaValueText}
        aria-label={ariaLabel ?? label ?? 'Numeric value'}
        aria-describedby={helperText ? helperId : undefined}
        id={inputId}
        style={{ minWidth: `${minCh}ch` }}
        className={`${heightCls} shrink-0 rounded-xl border bg-surface-elevated px-3 text-center text-foreground font-mono font-semibold text-sm tabular-nums placeholder:text-muted-foreground focus:outline-none transition-colors motion-reduce:transition-none ${
          shownError
            ? 'border-rose-500 focus:ring-2 focus:ring-rose-500/25'
            : 'border-border focus:border-brand focus:ring-2 focus:ring-brand/25'
        } disabled:opacity-50 ${inputClassName}`}
        placeholder={placeholder ?? formatDisplay(min)}
        value={draft}
        onFocus={() => {
          setFocused(true);
          setDraft(formatNum(numericValue));
        }}
        onBlur={() => {
          setFocused(false);
          commitDraft(draft);
        }}
        onWheel={(e) => {
          e.currentTarget.blur();
        }}
        onChange={handleInputChange}
        onKeyDown={handleKeyDown}
        required={required}
        disabled={disabled}
      />
      {shownError && <p className="mt-1 text-[11px] text-rose-500">{shownError}</p>}
      {helperText && !shownError && (
        <p id={helperId} className="mt-1.5 text-xs text-muted-foreground">
          {helperText}
        </p>
      )}
    </div>
  );
}
