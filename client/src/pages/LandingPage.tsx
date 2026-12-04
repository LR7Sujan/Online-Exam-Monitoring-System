import {
  ArrowRight,
  ChevronRight,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { SeverityBadge } from '../components/ui/SeverityBadge';
import { MockDashboardCard } from '../components/landing/MockDashboardCard';
import { FeatureBento } from '../components/landing/FeatureBento';
import { Logo } from '../components/aurora/Logo';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

const VIOLATION_MATRIX = [
  { code: 'COPY_PASTE', penalty: '-10 pts', severity: 'LOW' as const, desc: 'Clipboard copy, cut, or paste blocked' },
  { code: 'TAB_SWITCH', penalty: '-15 pts', severity: 'MEDIUM' as const, desc: 'Browser tab switch or window focus loss' },
  { code: 'FULLSCREEN_EXIT', penalty: '-15 pts', severity: 'MEDIUM' as const, desc: 'Candidate exited fullscreen exam mode' },
  { code: 'NO_FACE', penalty: '-20 pts', severity: 'HIGH' as const, desc: 'No face detected in camera frame (>5s)' },
  { code: 'MULTIPLE_FACES', penalty: '-35 pts', severity: 'HIGH' as const, desc: 'More than one face detected in frame' },
  { code: 'DEVTOOLS_OPEN', penalty: '-50 pts', severity: 'CRITICAL' as const, desc: 'Browser developer tools opened' },
];

const STEPS = [
  {
    step: '01',
    title: 'Set up the exam',
    desc: 'Admins configure questions, time limits, penalty points, and minimum trust scores.',
    tag: 'Admin Console',
  },
  {
    step: '02',
    title: 'Monitor the session',
    desc: 'Students take the exam in fullscreen while in-browser detection watches camera presence, audio, and focus.',
    tag: 'Live Monitor',
  },
  {
    step: '03',
    title: 'Enforce and audit results',
    desc: 'MySQL triggers deduct penalty points, terminate breached sessions, and lock the audit log.',
    tag: 'MySQL Triggers',
  },
];

export function LandingPage() {
  useDocumentTitle('Home | ProctorIQ');
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);

  const dashboardTarget =
    user?.role === 'ADMIN'
      ? '/admin'
      : user?.role === 'PROCTOR'
      ? '/proctor'
      : '/student';

  return (
    <div className="space-y-12 pb-12 w-full max-w-full overflow-x-hidden text-foreground">
      {/* 1. HERO SECTION */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 space-y-5">
          <div className="flex flex-wrap items-center gap-3">
            <Logo variant="animated" size="md" showWordmark={false} />
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium border border-border bg-surface-elevated text-muted-foreground">
              <span className="inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              <span>Database-enforced exam proctoring</span>
            </div>
          </div>

          <div className="space-y-3">
            <h1 className="text-3xl sm:text-4xl lg:text-[clamp(2rem,3.2vw,3rem)] font-bold tracking-tight text-foreground leading-[1.12]">
              Proctor online exams and keep a record you can defend.
            </h1>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed max-w-[58ch]">
              Monitor candidate sessions in the browser while{' '}
              <span className="font-mono text-foreground font-semibold">MySQL 8.0</span> triggers
              deduct penalties, terminate breached exams, and protect audit logs.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => navigate(dashboardTarget)}
              className="py-2.5 px-5 rounded-xl font-semibold text-sm text-accent-foreground bg-accent hover:bg-accent/90 active:scale-[0.99] transition-colors flex items-center gap-2 cursor-pointer"
            >
              <span>Open my dashboard</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <Link
              to="/styleguide"
              className="py-2.5 px-4 rounded-xl font-medium text-sm text-foreground bg-surface-elevated hover:bg-muted border border-border transition-colors flex items-center gap-2"
            >
              <span>UI Styleguide</span>
              <ChevronRight className="w-4 h-4 text-muted-foreground" />
            </Link>
          </div>

          <div className="grid grid-cols-3 gap-4 border-t border-border pt-4">
            <div>
              <div className="text-sm font-semibold text-foreground">Row-locked grading</div>
              <div className="text-xs font-mono text-muted-foreground mt-0.5">
                SELECT ... FOR UPDATE
              </div>
            </div>
            <div>
              <div className="text-sm font-semibold text-foreground">Automatic penalties</div>
              <div className="text-xs text-muted-foreground mt-0.5">
                Deducted in MySQL triggers
              </div>
            </div>
            <div>
              <div className="text-sm font-semibold text-foreground">Immutable audit log</div>
              <div className="text-xs font-mono text-muted-foreground mt-0.5">
                SQLSTATE 45000
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 w-full">
          <MockDashboardCard />
        </div>
      </section>

      {/* 2. CAPABILITIES */}
      <section id="features" className="space-y-4 pt-2">
        <FeatureBento />
      </section>

      {/* 3. WORKFLOW TIMELINE */}
      <section id="how-it-works" className="space-y-5 pt-2">
        <div className="max-w-2xl space-y-1">
          <span className="text-xs font-medium text-accent">Workflow</span>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            How an exam runs
          </h2>
        </div>

        <ol className="divide-y divide-border rounded-2xl border border-border bg-surface">
          {STEPS.map((step) => (
            <li
              key={step.step}
              className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-start gap-4">
                <span className="text-lg font-mono font-bold text-accent shrink-0 pt-0.5">
                  {step.step}
                </span>
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-foreground">{step.title}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">{step.desc}</p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-md text-xs border border-border bg-surface-elevated text-muted-foreground shrink-0 self-start sm:self-center">
                {step.tag}
              </span>
            </li>
          ))}
        </ol>
      </section>

      {/* 4. VIOLATION PENALTY RULES TABLE */}
      <section id="security" className="space-y-4 pt-2">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="text-xs font-medium text-accent">Penalty rules</span>
            <h2 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
              Violation penalty table
            </h2>
          </div>
          <p className="text-xs text-muted-foreground max-w-md">
            Default penalty weights stored in{' '}
            <code className="text-accent font-mono font-semibold">Violation_Types</code>. Admins can adjust weights per rule.
          </p>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-border bg-surface">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-border bg-surface-elevated/60 text-xs text-muted-foreground">
                <th className="py-3 px-4 font-medium">Violation code</th>
                <th className="py-3 px-4 font-medium">Detection trigger</th>
                <th className="py-3 px-4 font-medium">Severity</th>
                <th className="py-3 px-4 font-medium text-right">Default penalty</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {VIOLATION_MATRIX.map((item) => (
                <tr key={item.code} className="hover:bg-surface-elevated/40 transition-colors">
                  <td className="py-3 px-4 font-mono text-xs font-semibold text-foreground">
                    {item.code}
                  </td>
                  <td className="py-3 px-4 text-xs text-muted-foreground">{item.desc}</td>
                  <td className="py-3 px-4">
                    <SeverityBadge severity={item.severity} size="sm" />
                  </td>
                  <td className="py-3 px-4 font-mono text-xs font-semibold text-rose-500 text-right">
                    {item.penalty}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 5. CTA SECTION */}
      <section className="p-6 sm:p-8 rounded-2xl border border-border bg-surface flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-xl font-bold tracking-tight text-foreground">
            Open your role workspace
          </h2>
          <p className="text-sm text-muted-foreground">
            Manage exams, review live sessions, or launch a candidate assessment.
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate(dashboardTarget)}
          className="py-2.5 px-5 rounded-xl font-semibold text-sm text-accent-foreground bg-accent hover:bg-accent/90 transition-colors flex items-center gap-2 shrink-0 cursor-pointer"
        >
          <span>Open my dashboard</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </section>

      {/* 6. FOOTER */}
      <footer className="pt-6 border-t border-border flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
        <span>MySQL 8.0 + React + TypeScript</span>

        <div className="flex items-center gap-6">
          <a href="#features" className="hover:text-foreground transition-colors">Features</a>
          <a href="#how-it-works" className="hover:text-foreground transition-colors">Workflow</a>
          <a href="#security" className="hover:text-foreground transition-colors">Penalty rules</a>
          <Link to="/styleguide" className="hover:text-foreground transition-colors">Styleguide</Link>
        </div>

        <p>© 2026 ProctorIQ</p>
      </footer>
    </div>
  );
}
