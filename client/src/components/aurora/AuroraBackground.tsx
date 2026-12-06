import React, {
  Suspense,
  createContext,
  lazy,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation } from 'react-router-dom';
import { useTheme } from '../../context/ThemeContext';
import { LightBackdrop, type LightBackdropVariant } from './LightBackdrop';

export type AuroraIntensity = 'cinematic' | 'ambient' | 'subtle' | 'focus';

interface AuroraContextValue {
  intensity: AuroraIntensity;
  overrideIntensity: AuroraIntensity | null;
  setOverrideIntensity: (value: AuroraIntensity | null) => void;
  usingFallback: boolean;
  fallbackReason: string | null;
}

const AuroraContext = createContext<AuroraContextValue>({
  intensity: 'ambient',
  overrideIntensity: null,
  setOverrideIntensity: () => {},
  usingFallback: true,
  fallbackReason: null,
});

// eslint-disable-next-line react-refresh/only-export-components
export function useAuroraIntensity(): AuroraContextValue {
  return useContext(AuroraContext);
}

function resolveLightVariant(pathname: string, intensity: AuroraIntensity): LightBackdropVariant {
  if (
    pathname === '/' ||
    pathname === '/login' ||
    pathname === '/register' ||
    pathname === '/forgot-password' ||
    pathname === '/verify-otp' ||
    pathname === '/reset-password' ||
    pathname === '/access-denied'
  ) {
    return 'auth';
  }
  if (pathname === '/home') {
    return 'hero';
  }
  if (intensity === 'subtle') {
    return 'subtle';
  }
  return 'app';
}

const LazyAuroraShaderCanvas = lazy(() => import('./AuroraShaderCanvas'));

function resolveRouteIntensity(pathname: string): AuroraIntensity {
  if (
    pathname.startsWith('/student/session') ||
    pathname === '/proctor' ||
    pathname.startsWith('/recordings/')
  ) {
    return 'focus';
  }
  if (
    pathname === '/' ||
    pathname === '/login' ||
    pathname === '/register' ||
    pathname === '/forgot-password' ||
    pathname === '/verify-otp' ||
    pathname === '/reset-password' ||
    pathname === '/home'
  ) {
    return 'cinematic';
  }
  if (
    pathname.startsWith('/admin/exams') ||
    pathname.startsWith('/admin/students') ||
    pathname.startsWith('/proctor/audit') ||
    pathname.startsWith('/proctor/students') ||
    pathname.startsWith('/student/results')
  ) {
    return 'subtle';
  }
  return 'ambient';
}

function detectWebGLSupport(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
    );
  } catch {
    return false;
  }
}

function isLowPowerOrMobile(): boolean {
  if (typeof window === 'undefined') return false;
  const narrow = window.matchMedia?.('(max-width: 767px)').matches ?? false;
  const lowCores = typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 2;
  return narrow || lowCores;
}

function readThemePalette(resolvedTheme: 'light' | 'dark'): {
  color1: string;
  color2: string;
  color3: string;
  bgColor: string;
} {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      color1: 'var(--primary)',
      color2: 'var(--accent-via)',
      color3: 'var(--accent-to)',
      bgColor: 'var(--background)',
    };
  }
  const styles = getComputedStyle(document.documentElement);
  const getVar = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;

  if (resolvedTheme === 'light') {
    return {
      color1: getVar('--background', '#F5F7FA'),
      color2: '#DBEAFE',
      color3: '#E0E7FF',
      bgColor: getVar('--background', '#F5F7FA'),
    };
  }

  return {
    color1: getVar('--background', '#050810'),
    color2: '#2563EB',
    color3: '#06B6D4',
    bgColor: getVar('--background', '#050810'),
  };
}

const SCRIM_OPACITY: Record<AuroraIntensity, { dark: string; light: string }> = {
  cinematic: {
    dark: 'bg-[color-mix(in_srgb,var(--background)_45%,transparent)]',
    light: 'bg-[color-mix(in_srgb,var(--background)_26%,transparent)]',
  },
  ambient: {
    dark: 'bg-[color-mix(in_srgb,var(--background)_70%,transparent)]',
    light: 'bg-[color-mix(in_srgb,var(--background)_82%,transparent)]',
  },
  subtle: {
    dark: 'bg-[color-mix(in_srgb,var(--background)_85%,transparent)]',
    light: 'bg-[color-mix(in_srgb,var(--background)_90%,transparent)]',
  },
  focus: {
    dark: 'bg-[color-mix(in_srgb,var(--background)_95%,transparent)]',
    light: 'bg-[color-mix(in_srgb,var(--background)_96%,transparent)]',
  },
};

export interface AuroraBackgroundProps {
  intensity?: AuroraIntensity;
  children?: React.ReactNode;
}

export function AuroraProvider({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  const { resolvedTheme, accent } = useTheme();
  const [overrideIntensity, setOverrideIntensity] = useState<AuroraIntensity | null>(null);

  const intensity = overrideIntensity ?? resolveRouteIntensity(pathname);

  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
      : false
  );
  const [tabHidden, setTabHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false
  );
  const [offscreen, setOffscreen] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [lowPower, setLowPower] = useState<boolean>(() => isLowPowerOrMobile());
  const [hasWebGL] = useState<boolean>(() => detectWebGLSupport());
  const [shaderReady, setShaderReady] = useState<boolean>(false);

  const hostRef = useRef<HTMLDivElement>(null);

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
    const onResize = () => setLowPower(isLowPowerOrMobile());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const node = hostRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]) setOffscreen(!entries[0].isIntersecting);
      },
      { threshold: 0.01 }
    );
    obs.observe(node);
    return () => obs.disconnect();
  }, []);

  const fallbackReason = useMemo(() => {
    if (reducedMotion) return 'prefers-reduced-motion';
    if (!hasWebGL) return 'webgl-unavailable';
    if (contextLost) return 'webgl-context-lost';
    if (lowPower) return 'mobile-or-low-power';
    if (intensity === 'focus') return 'focus-mode';
    if (tabHidden) return 'tab-hidden';
    if (offscreen) return 'offscreen';
    return null;
  }, [reducedMotion, hasWebGL, contextLost, lowPower, intensity, tabHidden, offscreen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    type IdleWin = Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const w = window as IdleWin;
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(() => setShaderReady(true), { timeout: 300 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => setShaderReady(true), 120);
    return () => window.clearTimeout(timer);
  }, []);

  const shouldRenderWebGL =
    resolvedTheme === 'dark' &&
    shaderReady &&
    !reducedMotion &&
    hasWebGL &&
    !contextLost &&
    !lowPower &&
    intensity !== 'focus';
  const shouldAnimate = shouldRenderWebGL && !tabHidden && !offscreen;
  const lightVariant = useMemo(
    () => resolveLightVariant(pathname, intensity),
    [pathname, intensity]
  );

  const palette = useMemo(
    () => readThemePalette(resolvedTheme),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [resolvedTheme, accent]
  );

  const handleContextLost = useCallback(() => setContextLost(true), []);
  const handleContextRestored = useCallback(() => setContextLost(false), []);

  const speedByIntensity: Record<AuroraIntensity, number> = {
    cinematic: 0.18,
    ambient: 0.12,
    subtle: 0.08,
    focus: 0,
  };

  const strengthByIntensity: Record<AuroraIntensity, number> = {
    cinematic: 1.8,
    ambient: 1.4,
    subtle: 1.0,
    focus: 0.6,
  };

  const scrimClass =
    resolvedTheme === 'dark' ? SCRIM_OPACITY[intensity].dark : SCRIM_OPACITY[intensity].light;

  const staticFallback = (
    <div
      data-testid="aurora-css-fallback"
      data-fallback-reason={fallbackReason ?? 'loading'}
      aria-hidden="true"
      className="absolute inset-0 pointer-events-none overflow-hidden"
      style={{
        background:
          resolvedTheme === 'dark'
            ? 'radial-gradient(ellipse 80% 60% at 20% 20%, var(--accent-soft), transparent 65%), radial-gradient(ellipse 70% 55% at 80% 75%, var(--accent-glow), transparent 60%), var(--background)'
            : 'linear-gradient(128deg, transparent 15%, var(--auth-aurora-ray) 38%, transparent 58%), radial-gradient(ellipse 75% 60% at 15% 18%, var(--auth-aurora-sky), transparent 65%), radial-gradient(ellipse 68% 58% at 82% 30%, var(--auth-aurora-periwinkle), transparent 62%), radial-gradient(ellipse 70% 55% at 45% 88%, var(--auth-aurora-lavender), transparent 64%), var(--background)',
      }}
    >
      {resolvedTheme === 'light' && intensity === 'cinematic' && !reducedMotion && !tabHidden && (
        <div
          className="absolute -inset-8 pointer-events-none"
          style={{
            background:
              'radial-gradient(ellipse 60% 50% at 28% 35%, var(--auth-aurora-sky), transparent 68%), radial-gradient(ellipse 55% 48% at 74% 68%, var(--auth-aurora-periwinkle), transparent 66%)',
            animation: 'crystalAuroraDrift 18s ease-in-out infinite',
          }}
        />
      )}
    </div>
  );

  return (
    <AuroraContext.Provider
      value={{
        intensity,
        overrideIntensity,
        setOverrideIntensity,
        usingFallback: !shouldRenderWebGL,
        fallbackReason,
      }}
    >
      <div
        ref={hostRef}
        data-testid="aurora-background"
        data-intensity={intensity}
        data-theme-mode={resolvedTheme}
        aria-hidden="true"
        className="fixed inset-0 z-0 pointer-events-none overflow-hidden"
      >
        {resolvedTheme === 'light' ? (
          <LightBackdrop
            variant={lightVariant}
            reducedMotion={reducedMotion}
            tabHidden={tabHidden}
          />
        ) : (
          <>
            {staticFallback}
            {shouldRenderWebGL && (
              <Suspense fallback={null}>
                <LazyAuroraShaderCanvas
                  color1={palette.color1}
                  color2={palette.color2}
                  color3={palette.color3}
                  bgColor={palette.bgColor}
                  animate={shouldAnimate ? 'on' : 'off'}
                  uSpeed={speedByIntensity[intensity]}
                  uStrength={strengthByIntensity[intensity]}
                  grain="off"
                  onContextLost={handleContextLost}
                  onContextRestored={handleContextRestored}
                />
              </Suspense>
            )}
            <div className={`absolute inset-0 pointer-events-none transition-colors duration-200 ${scrimClass}`} />
          </>
        )}
      </div>
      <div className="relative z-10 min-h-screen">{children}</div>
    </AuroraContext.Provider>
  );
}

export function AuroraBackground({ intensity, children }: AuroraBackgroundProps) {
  const ctx = useAuroraIntensity();
  useEffect(() => {
    if (intensity) {
      ctx.setOverrideIntensity(intensity);
      return () => ctx.setOverrideIntensity(null);
    }
  }, [intensity, ctx]);

  return <>{children}</>;
}
