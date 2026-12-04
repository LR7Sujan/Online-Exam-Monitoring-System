import { Component, Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import { useTheme } from '../../context/ThemeContext';

const LazySecurityShieldCanvas = lazy(() => import('./SecurityShieldCanvas'));

function canUseWebGL(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

class ShieldErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

function StaticShieldFallback({ isDark }: { isDark: boolean }) {
  return (
    <div className="w-full h-full flex items-center justify-center select-none" aria-hidden="true">
      <svg
        viewBox="0 0 180 200"
        className="w-36 h-40 drop-shadow-[0_12px_28px_rgba(37,99,235,0.28)]"
        fill="none"
      >
        <defs>
          <linearGradient id="auroraShieldOuter" x1="20" y1="15" x2="160" y2="185" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isDark ? '#E2E8F0' : '#94A3B8'} />
            <stop offset="45%" stopColor={isDark ? '#64748B' : '#475569'} />
            <stop offset="100%" stopColor={isDark ? '#1E293B' : '#0F172A'} />
          </linearGradient>
          <linearGradient id="auroraShieldInner" x1="50" y1="38" x2="130" y2="155" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#06B6D4" />
            <stop offset="55%" stopColor="#2563EB" />
            <stop offset="100%" stopColor="#4F46E5" />
          </linearGradient>
        </defs>
        <circle
          cx="90"
          cy="100"
          r="78"
          stroke="#06B6D4"
          strokeOpacity={isDark ? '0.45' : '0.35'}
          strokeWidth="1.5"
          strokeDasharray="6 6"
        />
        <path
          d="M90 18C118 26 142 36 150 44C150 96 134 146 90 182C46 146 30 96 30 44C38 36 62 26 90 18Z"
          fill="url(#auroraShieldOuter)"
          stroke={isDark ? '#94A3B8' : '#334155'}
          strokeWidth="1.5"
        />
        <path
          d="M90 42C108 48 124 54 130 60C130 94 118 128 90 154C62 128 50 94 50 60C56 54 72 48 90 42Z"
          fill="url(#auroraShieldInner)"
          fillOpacity="0.92"
        />
        <path
          d="M75 96L85 106L107 84"
          stroke="#F8FAFC"
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

export function SecurityShield3D({ className = '' }: { className?: string }) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const [allow3D, setAllow3D] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    const check = () => {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const isDesktop = window.innerWidth >= 768;
      setAllow3D(!reduced && isDesktop && canUseWebGL() && !contextLost);
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, [contextLost]);

  const fallback = <StaticShieldFallback isDark={isDark} />;

  return (
    <div className={`relative w-full h-[210px] flex items-center justify-center ${className}`}>
      {allow3D ? (
        <ShieldErrorBoundary fallback={fallback}>
          <Suspense fallback={fallback}>
            <LazySecurityShieldCanvas
              isDark={isDark}
              onContextLost={() => setContextLost(true)}
            />
          </Suspense>
        </ShieldErrorBoundary>
      ) : (
        fallback
      )}
    </div>
  );
}
