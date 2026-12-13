export interface CountBadgeProps {
  count: number;
  cap?: number;
  ariaLabel?: string;
  className?: string;
  'data-testid'?: string;
}

export function CountBadge({
  count,
  cap = 99,
  ariaLabel,
  className = '',
  'data-testid': testId,
}: CountBadgeProps) {
  const safeCount = Math.max(0, Math.floor(count));
  const label = safeCount > cap ? `${cap}+` : String(safeCount);

  return (
    <span
      data-testid={testId}
      aria-label={ariaLabel ?? `${safeCount} items`}
      title={String(safeCount)}
      className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-mono font-bold tabular-nums whitespace-nowrap shrink-0 ${className}`}
    >
      {label}
    </span>
  );
}
