import React from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '../aurora/Logo';
import { ThemeToggle } from '../ui/ThemeToggle';
import { AccentPicker } from '../ui/AccentPicker';

export interface AuthLayoutProps {
  children: React.ReactNode;
}

export function AuthLayout({ children }: AuthLayoutProps) {
  return (
    <div className="relative min-h-screen lg:h-screen lg:overflow-hidden bg-transparent text-foreground flex flex-col justify-between overflow-x-hidden selection:bg-brand/20">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[90] focus:px-3.5 focus:py-2 focus:rounded-xl focus:bg-accent focus:text-accent-foreground focus:text-xs focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>
      {/* Theme & Accent Toggles in Top Right */}
      <div className="absolute top-4 right-4 sm:top-5 sm:right-6 lg:top-6 lg:right-8 z-30 flex items-center gap-2">
        <AccentPicker variant="popover" placement="bottom-end" />
        <ThemeToggle />
      </div>

      {/* Centered Main Content Container (max-w-[1200px]) */}
      <main id="main-content" className="flex-1 flex items-center justify-center w-full max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-3 z-10">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 xl:gap-12 items-center">
          {/* Left Column: Brand, Headline, Description, Core Guarantees */}
          <div className="lg:col-span-7 xl:col-span-7 flex flex-col justify-center space-y-4 max-w-xl mx-auto lg:mx-0">
            <div>
              <Link to="/" className="inline-flex items-center">
                <Logo variant="animated" size="md" />
              </Link>
            </div>

            <div className="space-y-2">
              <h1 className="text-2xl sm:text-3xl xl:text-4xl font-bold tracking-tight text-foreground leading-[1.15]">
                Proctor online exams and keep a record you can defend.
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                Monitor live sessions in the browser while{' '}
                <span className="font-mono text-foreground font-semibold">MySQL 8.0</span> triggers
                deduct penalties, terminate breached exams, and lock audit logs.
              </p>
            </div>

            {/* Concise proctoring workflow list */}
            <dl className="hidden lg:grid grid-cols-1 gap-3 pt-2 border-t border-border">
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-xs font-semibold text-foreground">In-browser detection</dt>
                <dd className="text-xs text-muted-foreground">
                  Face presence, multiple faces, tab switches, and audio checks
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-xs font-semibold text-foreground">Database-enforced penalties</dt>
                <dd className="text-xs text-muted-foreground">
                  Trust score deductions and termination handled in MySQL triggers
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-xs font-semibold text-foreground">Tamper-evident audit log</dt>
                <dd className="text-xs text-muted-foreground">
                  Proctors can review evidence and dismiss false alarms
                </dd>
              </div>
            </dl>
          </div>

          {/* Right Column: Sign-in / Create Account Card */}
          <div className="lg:col-span-5 xl:col-span-5 flex justify-center lg:justify-end w-full">
            <div className="w-full max-w-[420px]">{children}</div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="w-full py-2.5 sm:py-3 border-t border-border text-xs text-muted-foreground flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-center z-10 px-4">
        <span>MySQL 8.0</span>
        <span className="hidden sm:inline text-border">·</span>
        <span>Role-based proctoring</span>
        <span className="hidden sm:inline text-border">·</span>
        <span>© 2026 ProctorIQ</span>
      </footer>
    </div>
  );
}
