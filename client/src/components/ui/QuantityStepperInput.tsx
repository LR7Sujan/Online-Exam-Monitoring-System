/*
 * From Uiverse.io by PriyanshuGupta28 - https://uiverse.io/PriyanshuGupta28/tender-fish-11
 * MIT License, Copyright (c) PriyanshuGupta28 (Priyanshu Gupta)
 */
import { Stepper } from './Stepper';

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
  suffix?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  size?: 'sm' | 'md';
  align?: 'start' | 'center';
  touchTarget44?: boolean;
  repeatOnHold?: boolean;
  highlightOnChange?: boolean;
  ariaValueText?: string;
  liveAnnouncement?: string;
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
  suffix = '',
  disabled = false,
  align = 'center',
  ariaValueText,
  liveAnnouncement,
  ariaLabel,
  className = '',
}: QuantityStepperInputProps) {
  return (
    <Stepper
      value={value}
      onChange={onChange}
      label={label}
      helperText={helperText}
      error={error}
      min={min}
      max={max}
      step={step}
      decimals={precision}
      unit={suffix}
      disabled={disabled}
      align={align}
      ariaValueText={ariaValueText}
      liveAnnouncement={liveAnnouncement}
      ariaLabel={ariaLabel}
      className={className}
    />
  );
}
