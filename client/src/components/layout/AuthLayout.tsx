import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { motion, useAnimationControls, useReducedMotion } from 'framer-motion';
import { Logo } from '../aurora/Logo';
import { AuthVisual, type AuthVisualEmphasis } from '../auth/AuthVisual';
import { ThemeSunMoonSwitch } from '../ui/SunMoonSwitch';
import { AccentPicker } from '../ui/AccentPicker';

export interface AuthLayoutProps {
  children: React.ReactNode;
  visualEmphasis?: AuthVisualEmphasis;
  mode?: 'signin' | 'register';
}

const AUTH_TRANSITION_DURATION = 0.72;
const AUTH_TRANSITION_EASE = [0.22, 1, 0.36, 1] as const;

const SUPPORTING_POINTS = [
  'Secure assessments',
  'Intelligent proctoring',
  'Transparent evidence',
];

export function AuthLayout({ children, visualEmphasis = 'default', mode = 'signin' }: AuthLayoutProps) {
  const { pathname } = useLocation();
  const prefersReducedMotion = useReducedMotion();
  const visualControls = useAnimationControls();
  const formControls = useAnimationControls();
  const prevModeRef = useRef<'signin' | 'register'>(mode);
  const [transitionState, setTransitionState] = useState<{
    id: number;
    direction: 'to-register' | 'to-signin';
  } | null>(null);

  useEffect(() => {
    if (prevModeRef.current === mode) return;
    const direction = mode === 'register' ? 'to-register' : 'to-signin';
    prevModeRef.current = mode;

    if (prefersReducedMotion) {
      visualControls.set({ x: 0, opacity: 1 });
      formControls.set({ x: 0, opacity: 1 });
      setTransitionState(null);
      return;
    }

    visualControls.stop();
    formControls.stop();
    visualControls.set({ x: mode === 'register' ? -56 : 56, opacity: 0.25 });
    formControls.set({ x: mode === 'register' ? 56 : -56, opacity: 0.35 });

    void visualControls.start({
      x: 0,
      opacity: 1,
      transition: { duration: AUTH_TRANSITION_DURATION, ease: AUTH_TRANSITION_EASE },
    });
    void formControls.start({
      x: 0,
      opacity: 1,
      transition: { duration: AUTH_TRANSITION_DURATION, ease: AUTH_TRANSITION_EASE },
    });

    const id = Date.now();
    setTransitionState({ id, direction });
    const timer = window.setTimeout(() => {
      setTransitionState((cur) => (cur?.id === id ? null : cur));
    }, Math.round(AUTH_TRANSITION_DURATION * 1000) + 40);

    return () => window.clearTimeout(timer);
  }, [mode, prefersReducedMotion, visualControls, formControls]);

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
      <div className="hidden lg:flex absolute top-5 right-8 z-30 items-center gap-1.5 rounded-2xl px-1.5 py-1 bg-[var(--auth-glass-pill-bg)] border border-[var(--auth-glass-pill-border)] backdrop-blur-md shadow-sm dark:shadow-none dark:border-transparent">
        <AccentPicker variant="popover" placement="bottom-end" />
        <ThemeSunMoonSwitch compact />
      </div>

      {/* Transient Curved-Edge Transition Sweep (GPU clip-path + opacity only, never blocks input) */}
      {transitionState && !prefersReducedMotion && (
        <motion.div
          key={transitionState.id}
          data-testid="auth-curved-wipe"
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-20"
          initial={{
            clipPath:
              transitionState.direction === 'to-register'
                ? 'ellipse(0% 120% at 100% 50%)'
                : 'ellipse(0% 120% at 0% 50%)',
            opacity: 0.9,
          }}
          animate={{
            clipPath:
              transitionState.direction === 'to-register'
                ? 'ellipse(145% 135% at 0% 50%)'
                : 'ellipse(145% 135% at 100% 50%)',
            opacity: 0,
          }}
          transition={{
            duration: AUTH_TRANSITION_DURATION,
            ease: AUTH_TRANSITION_EASE,
          }}
          style={{
            background:
              transitionState.direction === 'to-register'
                ? 'linear-gradient(120deg, color-mix(in srgb, var(--accent-from) 22%, transparent), color-mix(in srgb, var(--accent-via) 14%, transparent), transparent 72%)'
                : 'linear-gradient(240deg, color-mix(in srgb, var(--accent-from) 22%, transparent), color-mix(in srgb, var(--accent-via) 14%, transparent), transparent 72%)',
          }}
        />
      )}

      {/* Centered Main Content Container (55% / 45% desktop split, swaps sides in Create account mode) */}
      <main
        id="main-content"
        onFocusCapture={handleFocusCapture}
        className="flex-1 flex items-start md:items-center justify-center w-full max-w-[1220px] mx-auto px-3 sm:px-6 lg:px-8 pt-2 pb-4 sm:py-4 lg:py-2 z-10"
      >
        <div
          className={`w-full grid grid-cols-1 gap-4 sm:gap-6 lg:gap-10 xl:gap-12 items-center ${
            mode === 'register' ? 'lg:grid-cols-[1fr_1.22fr]' : 'lg:grid-cols-[1.22fr_1fr]'
          }`}
        >
          {/* Visual Section (~55% on desktop, left in Sign in, right in Create account) */}
          <motion.div
            data-testid="auth-visual-section"
            animate={visualControls}
            className={`hidden md:flex flex-col justify-center space-y-3 xl:space-y-4 max-w-xl mx-auto lg:mx-0 text-center lg:text-left ${
              mode === 'register' ? 'lg:order-2 lg:ml-auto' : 'lg:order-1'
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

            <div className="hidden md:flex lg:hidden justify-center">
              <AuthVisual intensity="compact" emphasis={visualEmphasis} animated={false} className="max-w-[220px]" />
            </div>

            <div className="hidden lg:block">
              <AuthVisual intensity="full" emphasis={visualEmphasis} animated className="max-w-[340px] xl:max-w-[400px]" />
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
          </motion.div>

          {/* Authentication Form Section (~45% on desktop, right in Sign in, left in Create account) */}
          <motion.div
            data-testid="auth-form-section"
            animate={formControls}
            className={`flex flex-col items-center justify-center w-full relative ${
              mode === 'register' ? 'lg:order-1 lg:items-start' : 'lg:order-2 lg:items-end'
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
          </motion.div>
        </div>
      </main>

      {/* Plain-language Footer */}
      <footer className="w-full py-2 sm:py-2.5 bg-[var(--auth-glass-pill-bg)] backdrop-blur-md border-t border-[var(--auth-glass-pill-border)] text-xs text-muted-foreground flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-center z-10 px-4">
        <span>ProctorIQ</span>
        <span className="hidden sm:inline text-border">·</span>
        <span>Academic integrity</span>
        <span className="hidden sm:inline text-border">·</span>
        <span>© 2026</span>
      </footer>
    </div>
  );
}
