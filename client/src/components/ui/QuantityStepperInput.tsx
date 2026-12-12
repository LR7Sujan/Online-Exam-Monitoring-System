/*
 * From Uiverse.io by PriyanshuGupta28 - https://uiverse.io/PriyanshuGupta28/tender-fish-11
 * MIT License, Copyright (c) PriyanshuGupta28 (Priyanshu Gupta)
 */
import React, { useId } from 'react';

export interface QuantityStepperInputProps {
  value: number | string;
  onChange: (value: number) => void;
  label?: string;
  helperText?: string;
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
}

export function QuantityStepperInput({
  value,
  onChange,
  label = 'Choose quantity:',
  helperText,
  min = 0,
  max = 99999,
  step = 1,
  placeholder = '999',
  required = false,
  disabled = false,
  id,
  className = '',
}: QuantityStepperInputProps) {
  const generatedId = useId();
  const inputId = id ?? `quantity-input-${generatedId}`;
  const helperId = `${inputId}-helper`;

  const numericValue =
    typeof value === 'number' ? value : value === '' ? min : Number(value) || 0;

  const clamp = (n: number) => Math.min(max, Math.max(min, n));

  const handleDecrement = () => {
    if (disabled) return;
    onChange(clamp(numericValue - step));
  };

  const handleIncrement = () => {
    if (disabled) return;
    onChange(clamp(numericValue + step));
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.replace(/[^\d-]/g, '');
    if (raw === '' || raw === '-') {
      onChange(min);
      return;
    }
    const parsed = Number(raw);
    if (!Number.isNaN(parsed)) {
      onChange(clamp(parsed));
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      handleIncrement();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      handleDecrement();
    }
  };

  return (
    <div className={`flex flex-col items-center ${className}`}>
      {label && (
        <label
          htmlFor={inputId}
          className="block mb-2 text-sm font-medium text-gray-900 dark:text-white"
        >
          {label}
        </label>
      )}
      <div className="relative flex items-center max-w-[8rem]">
        <button
          type="button"
          disabled={disabled || numericValue <= min}
          onClick={handleDecrement}
          aria-label="Decrease value"
          className="bg-gray-100 dark:bg-gray-700 dark:hover:bg-gray-600 dark:border-gray-600 hover:bg-gray-200 border border-gray-300 rounded-s-lg p-3 h-11 focus:ring-gray-100 dark:focus:ring-gray-700 focus:ring-2 focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          <svg
            className="w-3 h-3 text-gray-900 dark:text-white"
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
          inputMode="numeric"
          id={inputId}
          aria-describedby={helperText ? helperId : undefined}
          className="bg-gray-50 border-x-0 border-y border-gray-300 h-11 text-center text-gray-900 text-sm focus:ring-blue-500 focus:border-blue-500 block w-full py-2.5 dark:bg-gray-700 dark:border-gray-600 dark:placeholder-gray-400 dark:text-white dark:focus:ring-blue-500 dark:focus:border-blue-500"
          placeholder={placeholder}
          value={value}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          required={required}
          disabled={disabled}
        />
        <button
          type="button"
          disabled={disabled || numericValue >= max}
          onClick={handleIncrement}
          aria-label="Increase value"
          className="bg-gray-100 dark:bg-gray-700 dark:hover:bg-gray-600 dark:border-gray-600 hover:bg-gray-200 border border-gray-300 rounded-e-lg p-3 h-11 focus:ring-gray-100 dark:focus:ring-gray-700 focus:ring-2 focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          <svg
            className="w-3 h-3 text-gray-900 dark:text-white"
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
      {helperText && (
        <p id={helperId} className="mt-2 text-sm text-gray-500 dark:text-gray-400">
          {helperText}
        </p>
      )}
    </div>
  );
}
