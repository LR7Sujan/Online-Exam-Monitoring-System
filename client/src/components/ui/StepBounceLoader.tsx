/*
 * From Uiverse.io by alexruix - https://uiverse.io/alexruix/tame-fly-42
 * MIT License, Copyright (c) alexruix (Alex Ruiz)
 */
import React, { useEffect, useState } from 'react';

export interface StepBounceLoaderProps extends React.HTMLAttributes<HTMLDivElement> {
  label?: string;
  caption?: string;
  size?: 'sm' | 'md' | 'lg';
  delayMs?: number;
  fullPage?: boolean;
}

const SIZE_CONFIG: Record<'sm' | 'md' | 'lg', { scale: number; boxW: number; boxH: number }> = {
  sm: { scale: 0.55, boxW: 68, boxH: 88 },
  md: { scale: 0.85, boxW: 104, boxH: 136 },
  lg: { scale: 1, boxW: 120, boxH: 160 },
};

export function StepBounceLoader({
  label = 'Loading...',
  caption,
  size = 'md',
  delayMs = 0,
  fullPage = false,
  className = '',
  ...props
}: StepBounceLoaderProps) {
  const [visible, setVisible] = useState(delayMs <= 0);

  useEffect(() => {
    if (delayMs <= 0) {
      setVisible(true);
      return;
    }
    const timer = setTimeout(() => setVisible(true), delayMs);
    return () => clearTimeout(timer);
  }, [delayMs]);

  const cfg = SIZE_CONFIG[size];

  const loaderNode = (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className={`inline-flex flex-col items-center justify-center gap-3 transition-opacity duration-200 ${
        visible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      } ${className}`}
      {...props}
    >
      <div
        className="relative flex items-end justify-center overflow-visible"
        style={{ width: cfg.boxW, height: cfg.boxH }}
        aria-hidden="true"
      >
        <div
          style={{
            transform: `scale(${cfg.scale})`,
            transformOrigin: 'bottom center',
          }}
        >
          <div className="uiverse-tame-fly-loader" />
        </div>
      </div>
      {caption && (
        <span className="text-xs font-medium text-muted-foreground tracking-wide">
          {caption}
        </span>
      )}
      <span className="sr-only">{label}</span>
    </div>
  );

  if (fullPage) {
    return (
      <div className="min-h-[60vh] w-full flex items-center justify-center p-6">
        {loaderNode}
      </div>
    );
  }

  return loaderNode;
}
