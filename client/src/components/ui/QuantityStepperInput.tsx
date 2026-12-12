/*
 * From Uiverse.io by PriyanshuGupta28 - https://uiverse.io/PriyanshuGupta28/tender-fish-11
 * MIT License, Copyright (c) PriyanshuGupta28 (Priyanshu Gupta)
 */
import React, { useEffect, useId, useState } from 'react';

export interface QuantityStepperInputProps {
  value: number;
  onChange: (value: number) => void;
  label?: string;
  helperText?: string;
  error?: string;
  min?: number;
  max?: number;
  step?: number;
  precision?: number;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  size?: 'sm' | 'md';
  align?: 'start' | 'center';
  id?: string;
  ariaLabel?: string;
  className?: string;
  widthClassName?: string;
}

export function QuantityStepperInput({
  value,
  onChange,
  label,
  helperText,
  error,
  min = 0,
  max = 99999,
  step = 1,
  precision = 0,
  placeholder,
  required = false,
  disabled = false,
  size = 'md',
  align = 'center',
  id,
  ariaLabel,
  className = '',
  widthClassName = 'max-w-[9rem]',
}: QuantityStepperInputProps) {
  const generatedId = useId();
  const inputId = id ?? `quantity-input-${generatedId}`;
  const helperId = `${inputId}-helper`;

  const formatNum = (n: number): string =>
    precision > 0 ? n.toFixed(precision) : String(Math.round(n));

  const clamp = (n: number): number => {
    const clamped = Math.min(max, Math.max(min, n));
    const factor = 10 ** precision;
    return Math.round(clamped * factor) / factor;
  };

  const [draft, setDraft] = useState<string>(() =>
    Number.isFinite(value) ? formatNum(value) : ''
  );
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused && Number.isFinite(value)) {
      setDraft(formatNum(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, focused, precision]);

  const numericValue = Number.isFinite(value) ? value : min;

  const commitDraft = (raw: string) => {
    const parsed = Number(raw);
    if (raw.trim() === '' || Number.isNaN(parsed)) {
      const fallback = clamp(min);
      setDraft(formatNum(fallback));
      onChange(fallback);
      return;
    }
    const next = clamp(parsed);
    setDraft(formatNum(next));
    onChange(next);
  };

  const handleDecrement = () => {
    if (disabled) return;
    const next = clamp(numericValue - step);
    setDraft(formatNum(next));
    onChange(next);
  };

  const handleIncrement = () => {
    if (disabled) return;
    const next = clamp(numericValue + step);
    setDraft(formatNum(next));
    onChange(next);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const allowedPattern = precision > 0 ? /^-?\d*\.?\d*$/ : /^-?\d*$/;
    if (!allowedPattern.test(raw)) return;
    setDraft(raw);

    if (raw !== '' && raw !== '-' && raw !== '.') {
      const parsed = Number(raw);
      if (!Number.isNaN(parsed)) {
        onChange(clamp(parsed));
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      handleIncrement();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      handleDecrement();
    } else if (e.key === 'Enter') {
      commitDraft(draft);
    }
  };

  const heightCls = size === 'sm' ? 'h-9' : 'h-11';
  const btnPadCls = size === 'sm' ? 'px-2.5 h-9' : 'p-3 h-11';

  return (
    <div
      className={`flex flex-col ${
        align === 'center' ? 'items-center text-center' : 'items-start text-left'
      } ${className}`}
    >
      {label && (
        <label
          htmlFor={inputId}
          className="block mb-1.5 text-xs font-medium text-foreground"
        >
          {label}
        </label>
      )}
      <div
        className={`relative flex items-center w-full ${widthClassName} rounded-xl border transition-all duration-150 motion-reduce:transition-none ${
          error
            ? 'border-rose-500 focus-within:ring-2 focus-within:ring-rose-500/25'
            : 'border-border focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/25'
        } bg-surface-elevated overflow-hidden`}
      >
        <button
          type="button"
          disabled={disabled || numericValue <= min}
          onClick={handleDecrement}
          aria-label={ariaLabel ? `Decrease ${ariaLabel}` : 'Decrease value'}
          className={`${btnPadCls} bg-surface hover:bg-muted text-foreground border-r border-border transition-transform duration-100 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:bg-muted disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0 flex items-center justify-center`}
        >
          <svg
            className="w-3 h-3"
            aria-hidden="true"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 18 2"
          >
            <path
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M1 1h16"
            />
          </svg>
        </button>

        <input
          type="text"
          role="spinbutton"
          inputMode={precision > 0 ? 'decimal' : 'numeric'}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={numericValue}
          aria-label={ariaLabel ?? label ?? 'Numeric value'}
          aria-describedby={helperText ? helperId : undefined}
          id={inputId}
          className={`${heightCls} w-full min-w-0 bg-transparent text-center text-foreground font-mono text-xs sm:text-sm tabular-nums placeholder:text-muted-foreground focus:outline-none px-2 disabled:opacity-50`}
          placeholder={placeholder ?? formatNum(min)}
          value={draft}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            commitDraft(draft);
          }}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          required={required}
          disabled={disabled}
        />

        <button
          type="button"
          disabled={disabled || numericValue >= max}
          onClick={handleIncrement}
          aria-label={ariaLabel ? `Increase ${ariaLabel}` : 'Increase value'}
          className={`${btnPadCls} bg-surface hover:bg-muted text-foreground border-l border-border transition-transform duration-100 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:bg-muted disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0 flex items-center justify-center`}
        >
          <svg
            className="w-3 h-3"
            aria-hidden="true"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 18 18"
          >
            <path
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M9 1v16M1 9h16"
            />
          </svg>
        </button>
      </div>
      {error && <p className="mt-1 text-[11px] text-rose-500">{error}</p>}
      {helperText && !error && (
        <p id={helperId} className="mt-1.5 text-xs text-muted-foreground">
          {helperText}
        </p>
      )}
    </div>
  );
}
