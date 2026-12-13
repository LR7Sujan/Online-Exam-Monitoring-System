import { NumberField } from './NumberField';

export interface RangeInputProps {
  label?: string;
  minValue: number;
  maxValue: number;
  onMinChange: (value: number) => void;
  onMaxChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  unit?: string;
  disabled?: boolean;
  className?: string;
}

export function RangeInput({
  label,
  minValue,
  maxValue,
  onMinChange,
  onMaxChange,
  min = 0,
  max = 100,
  step = 1,
  decimals = 0,
  unit = '',
  disabled = false,
  className = '',
}: RangeInputProps) {
  return (
    <div
      className={`flex flex-wrap items-center gap-2 bg-surface-elevated px-3 py-1.5 rounded-xl border border-border ${className}`}
    >
      {label && (
        <span className="text-[11px] text-muted-foreground whitespace-nowrap shrink-0">
          {label}
        </span>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <NumberField
          value={minValue}
          min={min}
          max={max}
          step={step}
          decimals={decimals}
          size="sm"
          disabled={disabled}
          ariaLabel={label ? `${label} minimum` : 'Minimum value'}
          onChange={onMinChange}
        />
        <span className="text-muted-foreground text-xs shrink-0">–</span>
        <NumberField
          value={maxValue}
          min={min}
          max={max}
          step={step}
          decimals={decimals}
          size="sm"
          disabled={disabled}
          ariaLabel={label ? `${label} maximum` : 'Maximum value'}
          onChange={onMaxChange}
        />
        {unit && (
          <span className="text-[11px] font-mono text-muted-foreground shrink-0">{unit}</span>
        )}
      </div>
    </div>
  );
}
