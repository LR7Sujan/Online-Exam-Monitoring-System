import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Logo } from '../aurora/Logo';
import { AuthVisual, type AuthVisualEmphasis } from '../auth/AuthVisual';
import { ThemeSunMoonSwitch } from '../ui/SunMoonSwitch';
import { AccentPicker } from '../ui/AccentPicker';

export interface AuthLayoutProps {
  children: React.ReactNode;
  visualEmphasis?: AuthVisualEmphasis;
}

const SUPPORTING_POINTS = [
  'Secure assessments',
  'Intelligent proctoring',
  'Transparent evidence',
];

export function AuthLayout({ children, visualEmphasis = 'default' }: AuthLayoutProps) {
  const { pathname } = useLocation();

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

      {/* Centered Main Content Container (55% / 45% desktop split, no divider) */}
      <main
        id="main-content"
        onFocusCapture={handleFocusCapture}
        className="flex-1 flex items-start md:items-center justify-center w-full max-w-[1220px] mx-auto px-3 sm:px-6 lg:px-8 pt-2 pb-4 sm:py-4 lg:py-2 z-10"
      >
        <div className="w-full grid grid-cols-1 lg:grid-cols-[1.22fr_1fr] gap-4 sm:gap-6 lg:gap-10 xl:gap-12 items-center">
          {/* Left Visual Section (~55% on desktop, compact on tablet, minimal atmospheric on mobile) */}
          <div className="hidden md:flex flex-col justify-center space-y-3 xl:space-y-4 max-w-xl mx-auto lg:mx-0 text-center lg:text-left">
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
          </div>

          {/* Right Authentication Section (~45% on desktop, prioritized first on mobile) */}
          <div className="flex flex-col items-center lg:items-end justify-center w-full relative">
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
        <span className="hidden sm:inline text-border">·</span>
        <span>Academic integrity</span>
        <span className="hidden sm:inline text-border">·</span>
        <span>© 2026</span>
      </footer>
    </div>
  );
}
