import { useEffect, useRef, useState } from 'react';
import { NumberField, computeNumberFieldMinCh } from './NumberField';

export interface StepperProps {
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
  disabled?: boolean;
  ariaLabel?: string;
  ariaValueText?: string;
  liveAnnouncement?: string;
  align?: 'start' | 'center';
  className?: string;
}

export function Stepper({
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
  disabled = false,
  ariaLabel,
  ariaValueText,
  liveAnnouncement,
  align = 'center',
  className = '',
}: StepperProps) {
  const [pulsing, setPulsing] = useState(false);
  const prevValueRef = useRef<number>(value);
  const latestValRef = useRef<number>(value);
  const holdTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  latestValRef.current = Number.isFinite(value) ? value : min;

  useEffect(() => {
    if (prevValueRef.current !== value) {
      prevValueRef.current = value;
      setPulsing(true);
      const t = setTimeout(() => setPulsing(false), 220);
      return () => clearTimeout(t);
    }
  }, [value]);

  const stopHold = () => {
    if (holdTimeoutRef.current) {
      clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
    if (holdIntervalRef.current) {
      clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
  };

  useEffect(() => () => stopHold(), []);

  const clampAndSnap = (n: number): number => {
    const clamped = Math.min(max, Math.max(min, n));
    const stepped = Math.round((clamped - min) / step) * step + min;
    const bounded = Math.min(max, Math.max(min, stepped));
    const factor = 10 ** decimals;
    return Math.round(bounded * factor) / factor;
  };

  const stepBy = (delta: number) => {
    if (disabled) return;
    const next = clampAndSnap(latestValRef.current + delta);
    latestValRef.current = next;
    onChange(next);
  };

  const startHold = (delta: number) => {
    if (disabled) return;
    stopHold();
    holdTimeoutRef.current = setTimeout(() => {
      holdIntervalRef.current = setInterval(() => {
        stepBy(delta);
      }, 90);
    }, 350);
  };

  const numericValue = Number.isFinite(value) ? value : min;
  const minCh = computeNumberFieldMinCh(min, max, decimals, unit);

  return (
    <div
      className={`flex flex-col shrink-0 ${
        align === 'center' ? 'items-center text-center' : 'items-start text-left'
      } ${className}`}
    >
      {label && <span className="block mb-1.5 text-xs font-medium text-foreground">{label}</span>}
      <div
        className={`inline-flex items-center shrink-0 rounded-xl border bg-surface-elevated overflow-hidden transition-all duration-150 motion-reduce:transition-none ${
          error
            ? 'border-rose-500 focus-within:ring-2 focus-within:ring-rose-500/25'
            : pulsing
            ? 'border-brand ring-2 ring-brand/30'
            : 'border-border focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/25'
        }`}
      >
        <button
          type="button"
          disabled={disabled || numericValue <= min}
          onClick={() => stepBy(-step)}
          onPointerDown={() => startHold(-step)}
          onPointerUp={stopHold}
          onPointerLeave={stopHold}
          onPointerCancel={stopHold}
          aria-label={ariaLabel ? `Decrease ${ariaLabel}` : 'Decrease value'}
          className="min-w-[44px] h-11 px-2.5 bg-surface hover:bg-muted text-foreground border-r border-border transition-transform duration-100 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0 flex items-center justify-center"
        >
          <svg className="w-3.5 h-3.5" aria-hidden="true" viewBox="0 0 18 2" fill="none">
            <path
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M1 1h16"
            />
          </svg>
        </button>

        <NumberField
          value={numericValue}
          onChange={onChange}
          min={min}
          max={max}
          step={step}
          decimals={decimals}
          unit={unit}
          disabled={disabled}
          ariaLabel={ariaLabel ?? label}
          ariaValueText={ariaValueText}
          inputClassName={`border-0 rounded-none bg-transparent focus:ring-0 px-2.5 transition-transform duration-150 motion-reduce:transition-none ${
            pulsing ? 'scale-105 opacity-95 motion-reduce:scale-100' : 'scale-100 opacity-100'
          }`}
          className="shrink-0"
        />

        <button
          type="button"
          disabled={disabled || numericValue >= max}
          onClick={() => stepBy(step)}
          onPointerDown={() => startHold(step)}
          onPointerUp={stopHold}
          onPointerLeave={stopHold}
          onPointerCancel={stopHold}
          aria-label={ariaLabel ? `Increase ${ariaLabel}` : 'Increase value'}
          className="min-w-[44px] h-11 px-2.5 bg-surface hover:bg-muted text-foreground border-l border-border transition-transform duration-100 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0 flex items-center justify-center"
        >
          <svg className="w-3.5 h-3.5" aria-hidden="true" viewBox="0 0 18 18" fill="none">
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
      <span className="sr-only" aria-live="polite">
        {liveAnnouncement ?? `${numericValue}${unit}`}
      </span>
      <span className="sr-only" data-min-ch={minCh} />
      {error && <p className="mt-1 text-[11px] text-rose-500">{error}</p>}
      {helperText && !error && (
        <p className="mt-1.5 text-xs text-muted-foreground">{helperText}</p>
      )}
    </div>
  );
}
