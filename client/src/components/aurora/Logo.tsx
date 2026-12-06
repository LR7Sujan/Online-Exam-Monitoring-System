import { Suspense, lazy, useEffect, useId, useRef, useState } from 'react';
import { useTheme } from '../../context/ThemeContext';

export type LogoSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'hero';
export type LogoVariant = 'animated' | 'static';

export interface LogoProps {
  variant?: LogoVariant;
  size?: LogoSize;
  theme?: 'light' | 'dark';
  showWordmark?: boolean;
  subtitle?: string;
  className?: string;
}

const SIZE_PX: Record<LogoSize, number> = {
  xs: 20,
  sm: 28,
  md: 36,
  lg: 44,
  xl: 56,
  hero: 120,
};

const WORDMARK_CLASS: Record<LogoSize, string> = {
  xs: 'text-sm',
  sm: 'text-base',
  md: 'text-lg',
  lg: 'text-xl',
  xl: 'text-2xl',
  hero: 'text-3xl',
};

const LazyLiquidMetalLogo = lazy(() => import('./LiquidMetalLogo'));

// Enforce at most ONE active animated logo per page
let activeAnimatedLogoId: string | null = null;

function StaticShieldSvg({
  sizePx,
  theme,
  gradId,
}: {
  sizePx: number;
  theme: 'light' | 'dark';
  gradId: string;
}) {
  const isDark = theme === 'dark';
  return (
    <svg
      width={sizePx}
      height={sizePx}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient id={`${gradId}-fill`} x1="10" y1="6" x2="38" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={isDark ? '#F8FAFC' : '#E2E8F0'} />
          <stop offset="32%" stopColor={isDark ? '#94A3B8' : '#64748B'} />
          <stop offset="68%" stopColor={isDark ? '#2563EB' : '#1E40AF'} />
          <stop offset="100%" stopColor={isDark ? '#06B6D4' : '#0284C7'} />
        </linearGradient>
        <linearGradient id={`${gradId}-stroke`} x1="10" y1="6" x2="38" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={isDark ? '#E2E8F0' : '#475569'} />
          <stop offset="55%" stopColor={isDark ? '#3B82F6' : '#1E3A8A'} />
          <stop offset="100%" stopColor={isDark ? '#22D3EE' : '#0EA5E9'} />
        </linearGradient>
      </defs>
      <path
        d="M24 6L10 12V23C10 32.2 16 40.4 24 43C32 40.4 38 32.2 38 23V12L24 6Z"
        fill={`url(#${gradId}-fill)`}
        stroke={`url(#${gradId}-stroke)`}
        strokeWidth="1.5"
      />
      <path
        d="M18.5 24.5L22.2 28.2L30 20.4"
        stroke={isDark ? '#050810' : '#FFFFFF'}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Logo({
  variant = 'static',
  size = 'md',
  theme,
  showWordmark = true,
  subtitle,
  className = '',
}: LogoProps) {
  const { resolvedTheme } = useTheme();
  const effectiveTheme = theme ?? resolvedTheme;
  const sizePx = SIZE_PX[size];
  const rawId = useId().replace(/:/g, '');
  const hostRef = useRef<HTMLDivElement>(null);

  const [isPrimaryAnimated, setIsPrimaryAnimated] = useState(false);
  const [offscreen, setOffscreen] = useState(false);
  const [tabHidden, setTabHidden] = useState(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
      : false
  );

  useEffect(() => {
    if (variant !== 'animated') {
      setIsPrimaryAnimated(false);
      return;
    }
    if (activeAnimatedLogoId === null || activeAnimatedLogoId === rawId) {
      activeAnimatedLogoId = rawId;
      setIsPrimaryAnimated(true);
    } else {
      setIsPrimaryAnimated(false);
    }
    return () => {
      if (activeAnimatedLogoId === rawId) {
        activeAnimatedLogoId = null;
      }
    };
  }, [variant, rawId]);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const onVisibility = () => setTabHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    const node = hostRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]) setOffscreen(!entries[0].isIntersecting);
      },
      { threshold: 0.05 }
    );
    obs.observe(node);
    return () => obs.disconnect();
  }, []);

  const useAnimated = variant === 'animated' && isPrimaryAnimated && !reducedMotion;
  const paused = offscreen || tabHidden;

  return (
    <div
      ref={hostRef}
      data-testid="proctoriq-logo"
      data-logo-variant={useAnimated ? 'animated' : 'static'}
      className={`inline-flex items-center gap-2.5 select-none ${className}`}
    >
      {useAnimated ? (
        <Suspense fallback={<StaticShieldSvg sizePx={sizePx} theme={effectiveTheme} gradId={rawId} />}>
          <LazyLiquidMetalLogo sizePx={sizePx} paused={paused} theme={effectiveTheme} />
        </Suspense>
      ) : (
        <StaticShieldSvg sizePx={sizePx} theme={effectiveTheme} gradId={rawId} />
      )}

      {showWordmark && (
        <div className="flex flex-col leading-none">
          <span className={`font-sans font-bold tracking-tight text-foreground ${WORDMARK_CLASS[size]}`}>
            Proctor<span className="text-accent">IQ</span>
          </span>
          {subtitle && (
            <span className="text-[11px] font-sans text-muted-foreground mt-0.5">{subtitle}</span>
          )}
        </div>
      )}
    </div>
  );
}
