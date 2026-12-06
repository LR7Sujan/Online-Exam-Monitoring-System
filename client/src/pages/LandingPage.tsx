import { useState } from 'react';
import {
  ArrowRight,
  ChevronRight,
  ShieldCheck,
  Radio,
  GraduationCap,
  Lock,
  Database,
  Eye,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { SeverityBadge } from '../components/ui/SeverityBadge';
import { MockDashboardCard } from '../components/landing/MockDashboardCard';
import { Logo } from '../components/aurora/Logo';
import { HeroFocusEntrance, MagneticButton } from '../components/aurora/MotionPrimitives';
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
    title: 'Configure the exam and rules',
    desc: 'Admins define questions, time limits, violation weights, and the minimum passing trust score.',
    tag: 'Admin Console',
  },
  {
    step: '02',
    title: 'Monitor the active session',
    desc: 'Candidates complete the exam in fullscreen while in-browser detectors track camera presence, speech, and focus.',
    tag: 'Live Monitor',
  },
  {
    step: '03',
    title: 'Enforce penalties and lock the audit log',
    desc: 'MySQL triggers deduct penalty points, terminate breached sessions, and preserve an append-only audit trail.',
    tag: 'MySQL Triggers',
  },
];

type RoleKey = 'ADMIN' | 'PROCTOR' | 'STUDENT';

const ROLE_VIEWS: Record<
  RoleKey,
  {
    label: string;
    route: string;
    icon: typeof ShieldCheck;
    summary: string;
    capabilities: string[];
    sampleTitle: string;
    sampleRows: { label: string; value: string }[];
  }
> = {
  ADMIN: {
    label: 'Admin',
    route: '/admin',
    icon: ShieldCheck,
    summary: 'Manage exam catalogs, penalty weights, candidate audits, and system telemetry.',
    capabilities: [
      'Publish exams, shuffle question banks, and set trust thresholds',
      'Inspect cross-session violation heatmaps and scorecards',
      'Run controlled load simulations without touching seed records',
    ],
    sampleTitle: 'Mission Overview · Sample data',
    sampleRows: [
      { label: 'Active penalty profile', value: 'Default (6 rules)' },
      { label: 'Auto-terminate threshold', value: 'Trust < 40 pts' },
      { label: 'Grading lock', value: 'SELECT ... FOR UPDATE' },
    ],
  },
  PROCTOR: {
    label: 'Proctor',
    route: '/proctor',
    icon: Radio,
    summary: 'Watch live candidate feeds, inspect captured evidence, and resolve flagged alerts.',
    capabilities: [
      'Filter active sessions by trust score, status, or violation count',
      'Review webcam snapshots and dismiss false alarms with point restoration',
      'Grant extra time or force-terminate compromised sessions',
    ],
    sampleTitle: 'Live Monitor · Sample data',
    sampleRows: [
      { label: 'Telemetry stream', value: 'Connected · Realtime' },
      { label: 'Evidence review', value: 'Timestamped snapshots' },
      { label: 'False alarm handling', value: 'Restores deducted pts' },
    ],
  },
  STUDENT: {
    label: 'Student',
    route: '/student',
    icon: GraduationCap,
    summary: 'Launch scheduled exams in a distraction-free kiosk and review final scorecards.',
    capabilities: [
      'Clear pre-flight camera, microphone, and fullscreen readiness checks',
      'Auto-saved answers with heartbeat sync and countdown timer',
      'Post-exam scorecard showing grade, trust score, and logged events',
    ],
    sampleTitle: 'Candidate Portal · Sample data',
    sampleRows: [
      { label: 'Kiosk mode', value: 'Fullscreen enforced' },
      { label: 'Starting trust score', value: '100 pts' },
      { label: 'Face detection', value: 'On-device MediaPipe' },
    ],
  },
};

export function LandingPage() {
  useDocumentTitle('Home · ProctorIQ');
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const [selectedRole, setSelectedRole] = useState<RoleKey>(
    (user?.role as RoleKey) || 'ADMIN',
  );

  const dashboardTarget =
    user?.role === 'ADMIN'
      ? '/admin'
      : user?.role === 'PROCTOR'
      ? '/proctor'
      : '/student';

  const activeRoleView = ROLE_VIEWS[selectedRole];
  const RoleIcon = activeRoleView.icon;

  return (
    <div className="space-y-14 pb-12 w-full max-w-full overflow-x-hidden text-foreground">
      {/* 1. HERO SECTION */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-7 space-y-5">
          <div className="flex flex-wrap items-center gap-3">
            <Logo variant="static" size="md" showWordmark={false} />
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium border border-border bg-surface-2 text-muted-foreground">
              <span className="inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              <span>Database-enforced exam proctoring</span>
            </div>
          </div>

          <HeroFocusEntrance className="space-y-3">
            <h1 className="text-3xl sm:text-4xl lg:text-[clamp(2rem,3.2vw,3rem)] font-bold tracking-tight text-foreground leading-[1.12]">
              Proctor online exams and keep a record you can defend.
            </h1>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed max-w-[58ch]">
              Monitor candidate sessions in the browser while{' '}
              <span className="font-mono text-foreground font-semibold">MySQL 8.0</span> triggers
              deduct penalties, terminate breached exams, and lock audit logs.
            </p>
          </HeroFocusEntrance>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <MagneticButton
              type="button"
              onClick={() => navigate(dashboardTarget)}
              className="py-2.5 px-5 rounded-xl font-semibold text-sm text-accent-foreground bg-accent hover:bg-accent/90 active:scale-[0.99] transition-colors flex items-center gap-2 cursor-pointer"
            >
              <span>Open my dashboard</span>
              <ArrowRight className="w-4 h-4" />
            </MagneticButton>

            <Link
              to="/styleguide"
              className="py-2.5 px-4 rounded-xl font-medium text-sm text-foreground bg-surface-2 hover:bg-muted border border-border transition-colors flex items-center gap-2"
            >
              <span>UI Styleguide</span>
              <ChevronRight className="w-4 h-4 text-muted-foreground" />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-border pt-4">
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

        <div className="lg:col-span-5 w-full space-y-4">
          <div className="relative rounded-2xl border border-border bg-[color-mix(in_srgb,var(--surface)_92%,transparent)] backdrop-blur-xl p-3 h-[210px] flex items-center justify-center overflow-hidden">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute w-40 h-40 rounded-full bg-accent/15 blur-2xl"
            />
            <div className="relative motion-safe:animate-[logoFloat_6s_ease-in-out_infinite]">
              <Logo variant="static" size="hero" showWordmark={false} />
            </div>
          </div>
          <MockDashboardCard />
        </div>
      </section>

      {/* 2. HOW IT WORKS (SEQUENCE) */}
      <section id="how-it-works" className="space-y-5 pt-2">
        <div className="max-w-2xl space-y-1">
          <span className="text-xs font-mono uppercase tracking-wider text-accent">
            Workflow
          </span>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            How an exam runs
          </h2>
        </div>

        <ol className="divide-y divide-border rounded-2xl border border-border bg-[color-mix(in_srgb,var(--surface)_92%,transparent)] backdrop-blur-xl">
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
              <span className="px-2.5 py-1 rounded-md text-xs font-mono border border-border bg-surface-2 text-muted-foreground shrink-0 self-start sm:self-center">
                {step.tag}
              </span>
            </li>
          ))}
        </ol>
      </section>

      {/* 3. ROLE VIEWS (INTERACTIVE WORKSPACE SWITCHER) */}
      <section id="roles" className="space-y-5 pt-2">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <span className="text-xs font-mono uppercase tracking-wider text-accent">
              Role views
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
              Dedicated workspaces per role
            </h2>
          </div>

          <div
            role="tablist"
            aria-label="Select role preview"
            className="inline-flex p-1 rounded-xl border border-border bg-surface-2"
          >
            {(['ADMIN', 'PROCTOR', 'STUDENT'] as RoleKey[]).map((key) => {
              const active = selectedRole === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedRole(key)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-accent text-accent-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {ROLE_VIEWS[key].label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-[color-mix(in_srgb,var(--surface)_92%,transparent)] backdrop-blur-xl p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl border border-brand/30 bg-brand/10 text-brand flex items-center justify-center shrink-0">
                <RoleIcon className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-foreground">
                  {activeRoleView.label} workspace
                </h3>
                <p className="text-xs text-muted-foreground">{activeRoleView.summary}</p>
              </div>
            </div>

            <ul className="space-y-2 text-sm text-muted-foreground">
              {activeRoleView.capabilities.map((cap) => (
                <li key={cap} className="flex items-start gap-2.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-accent mt-2 shrink-0" />
                  <span>{cap}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-5 rounded-xl border border-border bg-surface-2 p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <span className="text-xs font-semibold text-foreground">
                {activeRoleView.sampleTitle}
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded border border-border bg-surface text-muted-foreground">
                Sample data
              </span>
            </div>
            <dl className="space-y-2.5">
              {activeRoleView.sampleRows.map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-3 text-xs">
                  <dt className="text-muted-foreground">{row.label}</dt>
                  <dd className="font-mono font-semibold text-foreground">{row.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      {/* 4. PRIVACY & INTEGRITY + PENALTY RULES */}
      <section id="security" className="space-y-6 pt-2">
        <div className="max-w-2xl space-y-1">
          <span className="text-xs font-mono uppercase tracking-wider text-accent">
            Privacy &amp; integrity
          </span>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Client-side detection, database-enforced rules
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-5 rounded-2xl border border-border bg-[color-mix(in_srgb,var(--surface)_92%,transparent)] backdrop-blur-xl space-y-2">
            <Eye className="w-5 h-5 text-brand" />
            <h3 className="text-sm font-semibold text-foreground">On-device vision checks</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              MediaPipe face detection runs inside the candidate browser so raw detection frames are not streamed for analysis.
            </p>
          </div>

          <div className="p-5 rounded-2xl border border-border bg-[color-mix(in_srgb,var(--surface)_92%,transparent)] backdrop-blur-xl space-y-2">
            <Database className="w-5 h-5 text-brand" />
            <h3 className="text-sm font-semibold text-foreground">Atomic trust deductions</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Penalty weights from <code className="font-mono text-foreground">Violation_Types</code> are applied inside MySQL triggers.
            </p>
          </div>

          <div className="p-5 rounded-2xl border border-border bg-[color-mix(in_srgb,var(--surface)_92%,transparent)] backdrop-blur-xl space-y-2">
            <Lock className="w-5 h-5 text-brand" />
            <h3 className="text-sm font-semibold text-foreground">Append-only audit trail</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Audit records cannot be deleted once written (<code className="font-mono text-foreground">SQLSTATE 45000</code>). Proctors can dismiss false alarms with full point restoration.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-border bg-[color-mix(in_srgb,var(--surface)_92%,transparent)] backdrop-blur-xl" tabIndex={0} role="region" aria-label="Violation penalty table">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-border bg-surface-2 text-xs text-muted-foreground">
                <th className="py-3 px-4 font-medium">Violation code</th>
                <th className="py-3 px-4 font-medium">Detection trigger</th>
                <th className="py-3 px-4 font-medium">Severity</th>
                <th className="py-3 px-4 font-medium text-right">Default penalty</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {VIOLATION_MATRIX.map((item) => (
                <tr key={item.code} className="hover:bg-surface-2/60 transition-colors">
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

      {/* 5. FINAL CALL TO ACTION */}
      <section className="p-6 sm:p-8 rounded-2xl border border-border bg-[color-mix(in_srgb,var(--surface)_92%,transparent)] backdrop-blur-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-xl font-bold tracking-tight text-foreground">
            Open your role workspace
          </h2>
          <p className="text-sm text-muted-foreground">
            Manage exams, monitor live sessions, or launch a candidate assessment.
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
          <a href="#how-it-works" className="hover:text-foreground transition-colors">Workflow</a>
          <a href="#roles" className="hover:text-foreground transition-colors">Role views</a>
          <a href="#security" className="hover:text-foreground transition-colors">Privacy &amp; rules</a>
          <Link to="/styleguide" className="hover:text-foreground transition-colors">Styleguide</Link>
        </div>

        <p>© 2026 ProctorIQ</p>
      </footer>
    </div>
  );
}
