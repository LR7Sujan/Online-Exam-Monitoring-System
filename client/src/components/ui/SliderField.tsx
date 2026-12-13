import { Stepper } from './Stepper';

export interface SliderFieldProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  decimals?: number;
  unit?: string;
  readoutText?: string;
  ticks?: string[];
  disabled?: boolean;
  ariaLabel?: string;
  readoutTestId?: string;
  className?: string;
}

export function SliderField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  decimals = 0,
  unit = '',
  readoutText,
  ticks,
  disabled = false,
  ariaLabel,
  readoutTestId,
  className = '',
}: SliderFieldProps) {
  const formatted =
    readoutText ??
    `${decimals > 0 ? value.toFixed(decimals) : Math.round(value)}${unit ? unit : ''}`;

  const defaultTicks = ticks ?? [
    `${decimals > 0 ? min.toFixed(decimals) : min}${unit}`,
    `${decimals > 0 ? ((min + max) / 2).toFixed(decimals) : Math.round((min + max) / 2)}${unit}`,
    `${decimals > 0 ? max.toFixed(decimals) : max}${unit}`,
  ];

  return (
    <div className={`space-y-2.5 min-w-0 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
        <span className="text-muted-foreground whitespace-nowrap">{label}</span>
        <span
          data-testid={readoutTestId}
          className="text-brand font-bold px-2 py-0.5 rounded bg-brand/10 border border-brand/30 tabular-nums whitespace-nowrap shrink-0"
        >
          {formatted}
        </span>
      </div>

      <Stepper
        value={value}
        min={min}
        max={max}
        step={step}
        decimals={decimals}
        unit={unit}
        disabled={disabled}
        align="start"
        ariaLabel={ariaLabel ?? label}
        ariaValueText={formatted}
        liveAnnouncement={`${label} ${formatted}`}
        onChange={onChange}
      />

      <input
        type="range"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={value}
        aria-label={`${ariaLabel ?? label} slider`}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-accent cursor-pointer disabled:opacity-50"
      />

      <div className="flex justify-between text-[10px] font-mono text-muted-foreground tabular-nums">
        {defaultTicks.map((t, i) => (
          <span key={i}>{t}</span>
        ))}
      </div>
    </div>
  );
}
