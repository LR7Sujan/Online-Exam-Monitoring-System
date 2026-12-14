import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type AnimationPlaybackControls,
  type MotionValue,
} from 'framer-motion';
import { Logo } from '../aurora/Logo';
import { AuthVisual, type AuthVisualEmphasis } from '../auth/AuthVisual';
import { TransitionPanel } from '../auth/TransitionPanel';
import { AUTH_TRANSITION_CONFIG } from '../auth/authTransitionConfig';
import { ThemeSunMoonSwitch } from '../ui/SunMoonSwitch';
import { AccentPicker } from '../ui/AccentPicker';

export interface AuthLayoutProps {
  children: React.ReactNode;
  visualEmphasis?: AuthVisualEmphasis;
  mode?: 'signin' | 'register';
}

const SUPPORTING_POINTS = [
  'Secure assessments',
  'Intelligent proctoring',
  'Transparent evidence',
];

const PANEL_DURATION_SEC = AUTH_TRANSITION_CONFIG.desktopDurationSec;
const PANEL_EASE = AUTH_TRANSITION_CONFIG.desktopEase;

interface AuthTransitionContextValue {
  progress: MotionValue<number> | null;
  isTransitioning: boolean;
}

const AuthTransitionContext = createContext<AuthTransitionContextValue>({
  progress: null,
  isTransitioning: false,
});

// eslint-disable-next-line react-refresh/only-export-components
export function useAuthTransition(): AuthTransitionContextValue {
  return useContext(AuthTransitionContext);
}

export function AuthLayout({ children, visualEmphasis = 'default', mode = 'signin' }: AuthLayoutProps) {
  const { pathname } = useLocation();
  const prefersReducedMotion = useReducedMotion();
  const stageGridRef = useRef<HTMLDivElement | null>(null);
  const progress = useMotionValue(mode === 'register' ? 1 : 0);
  const activeAnimRef = useRef<AnimationPlaybackControls | null>(null);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [isCompactViewport, setIsCompactViewport] = useState(
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false
  );
  const [travelPx, setTravelPx] = useState<number>(AUTH_TRANSITION_CONFIG.fallbackTravelPx);
  const illustrationParallaxX = useTransform(progress, (p) => {
    const bulge = Math.sin(Math.PI * Math.max(0, Math.min(1, p)));
    return (mode === 'register' ? -AUTH_TRANSITION_CONFIG.illustrationParallaxPx : AUTH_TRANSITION_CONFIG.illustrationParallaxPx) * bulge;
  });

  useEffect(() => {
    const target = mode === 'register' ? 1 : 0;
    const current = progress.get();
    if (Math.abs(target - current) < 0.001) {
      progress.set(target);
      setIsTransitioning(false);
      return;
    }

    const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 1024;
    setIsCompactViewport(!isDesktop);
    if (prefersReducedMotion) {
      activeAnimRef.current?.stop();
      progress.set(target);
      setIsTransitioning(false);
      return;
    }

    if (isDesktop && stageGridRef.current) {
      const measured = Math.round(stageGridRef.current.clientWidth * AUTH_TRANSITION_CONFIG.travelWidthRatio);
      if (measured > 200) setTravelPx(measured);
    }

    activeAnimRef.current?.stop();
    setIsTransitioning(true);
    const baseDuration = isDesktop ? PANEL_DURATION_SEC : AUTH_TRANSITION_CONFIG.mobileDurationSec;
    const remainingDuration = Math.max(
      AUTH_TRANSITION_CONFIG.minReversalDurationSec,
      baseDuration * Math.abs(target - current)
    );
    const ctrl = animate(progress, target, {
      duration: remainingDuration,
      ease: isDesktop ? PANEL_EASE : AUTH_TRANSITION_CONFIG.mobileEase,
      onComplete: () => {
        progress.set(target);
        setIsTransitioning(false);
      },
    });
    activeAnimRef.current = ctrl;

    return () => {
      ctrl.stop();
    };
  }, [mode, prefersReducedMotion, progress]);

  const handleFocusCapture = (e: React.FocusEvent<HTMLElement>) => {
    if (typeof window === 'undefined' || window.innerWidth >= 1024) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      window.setTimeout(() => {
        target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, 150);
    }
  };

  return (
    <AuthTransitionContext.Provider value={{ progress, isTransitioning }}>
    <div className="relative min-h-[100dvh] lg:h-[100dvh] lg:overflow-y-auto bg-transparent text-foreground flex flex-col justify-between overflow-x-hidden selection:bg-brand/20">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[90] focus:px-3.5 focus:py-2 focus:rounded-xl focus:bg-accent focus:text-accent-foreground focus:text-xs focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Compact Mobile & Tablet Branding Header (< lg) */}
      <header className="lg:hidden relative z-30 w-full flex items-center justify-between px-4 sm:px-6 pt-3 pb-1">
        <Link to="/" className="inline-flex items-center min-h-[44px]">
          <Logo variant="static" size="sm" />
        </Link>
        <div className="flex items-center gap-1.5 rounded-2xl px-1.5 py-1 bg-[var(--auth-glass-pill-bg)] border border-[var(--auth-glass-pill-border)] backdrop-blur-md shadow-sm dark:shadow-none dark:border-transparent">
          <AccentPicker variant="popover" placement="bottom-end" />
          <ThemeSunMoonSwitch compact />
        </div>
      </header>

      {/* Desktop Theme & Accent Toggles in Top Right (>= lg) */}
      <div
        role="region"
        aria-label="Appearance controls"
        className="hidden lg:flex absolute top-5 right-8 z-30 items-center gap-1.5 rounded-2xl px-1.5 py-1 bg-[var(--auth-glass-pill-bg)] border border-[var(--auth-glass-pill-border)] backdrop-blur-md shadow-sm dark:shadow-none dark:border-transparent"
      >
        <AccentPicker variant="popover" placement="bottom-end" />
        <ThemeSunMoonSwitch compact />
      </div>

      {/* Centered Main Content Container (55% / 45% desktop split, swaps sides in Create account mode) */}
      <main
        id="main-content"
        onFocusCapture={handleFocusCapture}
        className="flex-1 flex items-start md:items-center justify-center w-full max-w-[1220px] mx-auto px-3 sm:px-6 lg:px-8 pt-2 pb-4 sm:py-4 lg:py-2 z-10"
      >
        <div
          ref={stageGridRef}
          className={`w-full grid grid-cols-1 gap-4 sm:gap-6 lg:gap-10 xl:gap-12 items-center ${
            mode === 'register' ? 'lg:grid-cols-[1fr_1.22fr]' : 'lg:grid-cols-[1.22fr_1fr]'
          }`}
        >
          {/* Visual Section (~55% on desktop, left in Sign in, right in Create account; below form on <lg in Create account) */}
          <TransitionPanel
            progress={progress}
            isTransitioning={isTransitioning}
            isCompactViewport={isCompactViewport}
            mode={mode}
            travelPx={travelPx}
            className={`hidden md:flex flex-col justify-center space-y-3 xl:space-y-4 max-w-xl mx-auto lg:mx-0 text-center lg:text-left ${
              mode === 'register' ? 'order-2 lg:order-2 lg:ml-auto' : 'lg:order-1'
            }`}
          >
            <div className="hidden lg:block">
              <Link to="/" className="inline-flex items-center">
                <Logo variant="static" size="md" />
              </Link>
            </div>

            <div className="space-y-1.5">
              <h1 className="text-2xl sm:text-3xl xl:text-[2.35rem] font-bold tracking-tight text-foreground leading-[1.12]">
                The future of secure examinations.
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                Intelligent monitoring. Trusted assessments. Academic integrity.
              </p>
            </div>

            <div className={mode === 'register' ? 'hidden' : 'hidden md:flex lg:hidden justify-center'}>
              <AuthVisual intensity="compact" emphasis={visualEmphasis} animated={false} className="max-w-[220px]" />
            </div>

            <div className="hidden lg:block">
              <motion.div style={isTransitioning ? { x: illustrationParallaxX } : undefined}>
                <AuthVisual intensity="full" emphasis={visualEmphasis} animated className="max-w-[340px] xl:max-w-[400px]" />
              </motion.div>
            </div>

            {/* Three plain supporting points */}
            <ul className="hidden lg:flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-muted-foreground pt-1">
              {SUPPORTING_POINTS.map((point) => (
                <li key={point} className="inline-flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" aria-hidden="true" />
                  <span className="font-medium text-foreground/90">{point}</span>
                </li>
              ))}
            </ul>
          </TransitionPanel>

          {/* Authentication Form Section (~45% on desktop, right in Sign in, left in Create account; first on <lg in Create account) */}
          <div
            data-testid="auth-form-section"
            className={`flex flex-col items-center justify-center w-full relative ${
              mode === 'register' ? 'order-1 lg:order-1 lg:items-start' : 'lg:order-2 lg:items-end'
            }`}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-10 rounded-full bg-[radial-gradient(closest-side,color-mix(in_srgb,var(--background)_52%,transparent),transparent)]"
            />
            <div key={pathname} className="auth-screen-enter relative w-full max-w-[420px]">
              {children}
            </div>
            {/* Lightweight minimal atmospheric mark below form on mobile only */}
            <div className="md:hidden mt-3 flex items-center justify-center opacity-70 pointer-events-none" aria-hidden="true">
              <AuthVisual intensity="minimal" emphasis={visualEmphasis} animated={false} className="max-w-[110px]" />
            </div>
          </div>
        </div>
      </main>

      {/* Plain-language Footer */}
      <footer className="w-full py-2 sm:py-2.5 bg-[var(--auth-glass-pill-bg)] backdrop-blur-md border-t border-[var(--auth-glass-pill-border)] text-xs text-muted-foreground flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-center z-10 px-4">
        <span>ProctorIQ</span>
        <span aria-hidden="true">·</span>
        <span>Academic integrity</span>
        <span aria-hidden="true">·</span>
        <span>© {new Date().getFullYear()}</span>
      </footer>
    </div>
    </AuthTransitionContext.Provider>
  );
}

export const AuthStage = AuthLayout;
