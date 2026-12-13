import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileWarning,
  GraduationCap,
  Plus,
  Radio,
  Scale,
  ShieldAlert,
  Users,
  Wifi,
} from 'lucide-react';
import { StatCard } from '../ui/StatCard';
import { StatusPill } from '../ui/StatusPill';
import { NeonButton } from '../ui/NeonButton';
import { SkeletonCard, useBoundedLoading } from '../ui/Skeleton';
import { EmptyState, ErrorState } from '../ui/EmptyState';
import { api } from '../../lib/api';
import type { ExamItem } from '../../types/domain';

interface AdminMissionOverviewProps {
  onCreateExam: () => void;
  onOpenRules: () => void;
}

interface DashboardKpisResponse {
  kpis: {
    totalExams: number;
    totalStudents: number;
    totalSessions: number;
    terminatedSessions: number;
    cheatingRate: number;
  };
}

interface MonitorKpisResponse {
  activeSessions: number;
  violationsLast10Min: number;
  warningsPending: number;
  timeRequestsWaiting: number;
}

interface LiveSessionRow {
  session_id: number;
  student_id: number;
  student_name: string;
  exam_id: number;
  exam_title: string;
  trust_score: number;
  is_disconnected?: number | boolean;
  warning_count?: number;
  started_at: string;
}

interface ExtensionRequestRow {
  request_id: number;
  session_id: number;
  student_name: string;
  exam_title: string;
  requested_minutes: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED';
  created_at: string;
}

interface AuditLogRow {
  log_id: number;
  session_id: number;
  student_id: number;
  student_name: string;
  exam_id: number;
  exam_title: string;
  violation_code: string;
  violation_label: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  penalty_applied: number;
  occurred_at: string;
  proctor_review_status: 'PENDING' | 'CONFIRMED' | 'DISMISSED';
}

interface AdminResultRow {
  result_id: number;
  session_id: number;
  exam_id: number;
  exam_title: string;
  student_id: number;
  student_name: string;
  student_email: string;
  percentage: number;
  final_trust_score: number;
  integrity_status: 'CLEAN' | 'FLAGGED' | 'DISQUALIFIED';
  session_status: string;
  graded_at: string;
  ended_at: string | null;
}

interface ExamAnalyticsRow {
  exam_id: number;
  exam_title: string;
  end_window: string;
  is_published: number | boolean;
  total_sessions: number;
  in_progress_sessions: number;
  terminated_sessions: number;
  graded_sessions: number;
  avg_percentage: number;
  avg_trust_score: number;
}

interface AnalyticsOverviewResponse {
  exams: ExamAnalyticsRow[];
}

function formatShortDateTime(iso: string): string {
  if (!iso) return 'N/A';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'N/A';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function AdminMissionOverview({ onCreateExam, onOpenRules }: AdminMissionOverviewProps) {
  const kpisQuery = useQuery({
    queryKey: ['admin-mission-kpis'],
    queryFn: () => api.get<DashboardKpisResponse>('/analytics/dashboard?days=7'),
    placeholderData: keepPreviousData,
    refetchInterval: () => (typeof document !== 'undefined' && document.hidden ? false : 30000),
  });

  const monitorKpisQuery = useQuery({
    queryKey: ['admin-mission-monitor-kpis'],
    queryFn: () => api.get<MonitorKpisResponse>('/monitor/kpis'),
    refetchInterval: () => (typeof document !== 'undefined' && document.hidden ? false : 15000),
  });

  const liveSessionsQuery = useQuery({
    queryKey: ['admin-mission-live-sessions'],
    queryFn: () => api.get<LiveSessionRow[]>('/monitor/live'),
    refetchInterval: () => (typeof document !== 'undefined' && document.hidden ? false : 15000),
  });

  const examsQuery = useQuery({
    queryKey: ['admin-mission-exams'],
    queryFn: () => api.get<ExamItem[]>('/exams'),
    staleTime: 60_000,
  });

  const pendingAuditQuery = useQuery({
    queryKey: ['admin-mission-pending-audit'],
    queryFn: () => api.get<AuditLogRow[]>('/proctor/audit-report?reviewStatus=PENDING&limit=200'),
    refetchInterval: () => (typeof document !== 'undefined' && document.hidden ? false : 20000),
  });

  const recentAuditQuery = useQuery({
    queryKey: ['admin-mission-recent-audit'],
    queryFn: () => api.get<AuditLogRow[]>('/proctor/audit-report?limit=8'),
    refetchInterval: () => (typeof document !== 'undefined' && document.hidden ? false : 20000),
  });

  const extensionsQuery = useQuery({
    queryKey: ['admin-mission-extensions'],
    queryFn: () => api.get<ExtensionRequestRow[]>('/monitor/extensions'),
    refetchInterval: () => (typeof document !== 'undefined' && document.hidden ? false : 20000),
  });

  const resultsQuery = useQuery({
    queryKey: ['admin-mission-results'],
    queryFn: () => api.get<AdminResultRow[]>('/admin/results'),
    staleTime: 30_000,
  });

  const examOverviewQuery = useQuery({
    queryKey: ['admin-mission-exam-overview'],
    queryFn: () => api.get<AnalyticsOverviewResponse>('/analytics/overview'),
    staleTime: 30_000,
  });

  const { isTimedOut } = useBoundedLoading(kpisQuery.isLoading);

  const liveSessions = useMemo(() => liveSessionsQuery.data ?? [], [liveSessionsQuery.data]);
  const onlineStudentsCount = useMemo(
    () => liveSessions.filter((s) => !s.is_disconnected).length,
    [liveSessions]
  );

  const exams = useMemo(() => examsQuery.data ?? [], [examsQuery.data]);
  const upcomingExams = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const sevenDaysOut = startOfToday + 8 * 24 * 60 * 60 * 1000;
    return exams
      .filter((exam) => {
        const start = new Date(exam.start_window).getTime();
        return !Number.isNaN(start) && start >= startOfToday && start < sevenDaysOut;
      })
      .sort((a, b) => new Date(a.start_window).getTime() - new Date(b.start_window).getTime());
  }, [exams]);

  const draftOrEmptyExams = useMemo(
    () => exams.filter((e) => !e.is_published || Number(e.question_count ?? 0) === 0),
    [exams]
  );

  const pendingViolationsCount = (pendingAuditQuery.data ?? []).length;
  const pendingExtensions = useMemo(
    () => (extensionsQuery.data ?? []).filter((r) => r.status === 'PENDING'),
    [extensionsQuery.data]
  );

  const flaggedRecentStudents = useMemo(() => {
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const seen = new Set<number>();
    return (resultsQuery.data ?? []).filter((r) => {
      if (r.integrity_status === 'CLEAN') return false;
      const t = new Date(r.graded_at).getTime();
      if (Number.isNaN(t) || t < cutoff) return false;
      if (seen.has(r.student_id)) return false;
      seen.add(r.student_id);
      return true;
    });
  }, [resultsQuery.data]);

  const latestCompletedExams = useMemo(() => {
    const now = Date.now();
    return (examOverviewQuery.data?.exams ?? [])
      .filter((e) => Number(e.graded_sessions) > 0 || new Date(e.end_window).getTime() < now)
      .sort((a, b) => new Date(b.end_window).getTime() - new Date(a.end_window).getTime())
      .slice(0, 5);
  }, [examOverviewQuery.data]);

  const recentIncidents = useMemo(() => {
    const terminations = (resultsQuery.data ?? [])
      .filter((r) => r.session_status === 'TERMINATED_CHEATING')
      .slice(0, 4)
      .map((r) => ({
        id: `term-${r.session_id}`,
        kind: 'TERMINATED' as const,
        studentName: r.student_name,
        examTitle: r.exam_title,
        detail: 'Session terminated',
        metricBadge: `Trust ${r.final_trust_score}%`,
        occurredAt: r.ended_at || r.graded_at,
      }));
    const warnings = (recentAuditQuery.data ?? []).slice(0, 6).map((a) => ({
      id: `log-${a.log_id}`,
      kind: a.severity,
      studentName: a.student_name,
      examTitle: a.exam_title,
      detail: a.violation_label,
      metricBadge: `-${a.penalty_applied} pts`,
      occurredAt: a.occurred_at,
    }));
    return [...terminations, ...warnings]
      .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
      .slice(0, 6);
  }, [resultsQuery.data, recentAuditQuery.data]);

  if (kpisQuery.isLoading && !isTimedOut) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <SkeletonCard key={i} className="h-32" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <SkeletonCard className="h-64" />
          <SkeletonCard className="h-64" />
        </div>
      </div>
    );
  }

  if (kpisQuery.isError || isTimedOut) {
    return (
      <ErrorState
        title="Failed to Load Mission Overview"
        description={
          isTimedOut
            ? 'The server is not reachable. Check that the API and MySQL are running.'
            : kpisQuery.error?.message || 'Unable to load daily briefing data.'
        }
        onRetry={() => kpisQuery.refetch()}
      />
    );
  }

  const kpis = kpisQuery.data?.kpis ?? {
    totalExams: 0,
    totalStudents: 0,
    totalSessions: 0,
    terminatedSessions: 0,
    cheatingRate: 0,
  };

  const liveCount = monitorKpisQuery.data?.activeSessions ?? liveSessions.length;

  const attentionItems = [
    {
      id: 'pending-violations',
      label: 'Violations pending review',
      count: pendingViolationsCount,
      isLoading: pendingAuditQuery.isLoading,
      isError: pendingAuditQuery.isError,
      to: '/proctor/audit',
      actionLabel: 'Review audit',
      tone: pendingViolationsCount > 0 ? 'amber' : 'emerald',
      icon: ShieldAlert,
    },
    {
      id: 'pending-extensions',
      label: 'Pending extra-time requests',
      count: pendingExtensions.length,
      isLoading: extensionsQuery.isLoading,
      isError: extensionsQuery.isError,
      to: '/proctor',
      actionLabel: 'Open monitor',
      tone: pendingExtensions.length > 0 ? 'amber' : 'emerald',
      icon: Clock,
    },
    {
      id: 'flagged-7d',
      label: 'Flagged / disqualified students (7d)',
      count: flaggedRecentStudents.length,
      isLoading: resultsQuery.isLoading,
      isError: resultsQuery.isError,
      to: '/admin/students',
      actionLabel: 'Inspect students',
      tone: flaggedRecentStudents.length > 0 ? 'rose' : 'emerald',
      icon: Users,
    },
    {
      id: 'draft-empty-exams',
      label: 'Draft or zero-question exams',
      count: draftOrEmptyExams.length,
      isLoading: examsQuery.isLoading,
      isError: examsQuery.isError,
      to: '/admin/exams',
      actionLabel: 'Manage catalog',
      tone: draftOrEmptyExams.length > 0 ? 'sky' : 'emerald',
      icon: FileWarning,
    },
  ] as const;

  return (
    <div className="space-y-6">
      {/* 1. TOP 4 KPI CARDS (ONLY ON MISSION OVERVIEW) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" data-testid="mission-kpi-cards">
        <StatCard
          label="Total Curated Exams"
          value={kpis.totalExams}
          accent="cyan"
          icon={<GraduationCap className="w-5 h-5 text-sky-500" />}
          changeLabel="proctoring active"
        />
        <StatCard
          label="Registered Students"
          value={kpis.totalStudents}
          accent="violet"
          icon={<Users className="w-5 h-5 text-accent" />}
          changeLabel="biometric verified"
        />
        <StatCard
          label="Monitored Sessions"
          value={kpis.totalSessions}
          accent="emerald"
          icon={<Activity className="w-5 h-5 text-emerald-500" />}
          changeLabel="audit logged"
        />
        <StatCard
          label="Cheating Disqualification Rate"
          value={kpis.cheatingRate}
          suffix="%"
          decimals={1}
          accent="magenta"
          icon={<ShieldAlert className="w-5 h-5 text-rose-500" />}
          changeLabel="threshold breaches"
        />
      </div>

      {/* 2. QUICK ACTIONS BAR */}
      <section
        aria-label="Quick actions"
        className="rounded-2xl border border-border bg-surface p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div>
          <h2 className="text-sm font-bold text-foreground">Quick Actions</h2>
          <p className="text-xs text-muted-foreground">Jump directly to common operational workflows</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <NeonButton
            variant="primary"
            size="sm"
            leftIcon={<Plus className="w-3.5 h-3.5" />}
            onClick={onCreateExam}
          >
            Create Exam
          </NeonButton>
          <Link
            to="/proctor"
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 py-1.5 text-xs font-medium text-foreground hover:border-brand/50 transition-colors"
          >
            <Radio className="w-3.5 h-3.5 text-emerald-500" />
            <span>Open Live Monitor</span>
          </Link>
          <Link
            to="/admin/students"
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 py-1.5 text-xs font-medium text-foreground hover:border-brand/50 transition-colors"
          >
            <Users className="w-3.5 h-3.5 text-brand" />
            <span>Open Student Audit</span>
          </Link>
          <button
            type="button"
            onClick={onOpenRules}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 py-1.5 text-xs font-medium text-foreground hover:border-brand/50 transition-colors cursor-pointer"
          >
            <Scale className="w-3.5 h-3.5 text-accent" />
            <span>Open Rules</span>
          </button>
        </div>
      </section>

      {/* 3. RIGHT NOW + NEEDS ATTENTION */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* RIGHT NOW */}
        <section
          aria-label="Right now operational status"
          className="rounded-2xl border border-border bg-surface p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Radio className="w-4 h-4 text-emerald-500" />
                <span>Right Now</span>
              </h2>
              <p className="text-[11px] font-mono text-muted-foreground">
                Live sessions, online candidates, and upcoming 7-day schedule
              </p>
            </div>
            <Link
              to="/proctor"
              className="text-xs font-mono text-brand hover:underline inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
            >
              <span>Live Monitor</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-border bg-surface-elevated p-3.5">
              <div className="text-[11px] font-mono text-muted-foreground flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-brand" />
                <span>Live Sessions</span>
              </div>
              <div className="text-2xl font-bold font-mono text-foreground mt-1 tabular-nums">
                {liveCount}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-surface-elevated p-3.5">
              <div className="text-[11px] font-mono text-muted-foreground flex items-center gap-1.5">
                <Wifi className="w-3.5 h-3.5 text-emerald-500" />
                <span>Students Online</span>
              </div>
              <div className="text-2xl font-bold font-mono text-foreground mt-1 tabular-nums">
                {onlineStudentsCount}
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-border">
            <h3 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              <CalendarClock className="w-3.5 h-3.5 text-brand" />
              <span>Starting Today &amp; Next 7 Days</span>
            </h3>

            {examsQuery.isLoading ? (
              <div className="space-y-2">
                <SkeletonCard className="h-12" />
                <SkeletonCard className="h-12" />
              </div>
            ) : examsQuery.isError ? (
              <ErrorState
                title="Unable to Load Schedule"
                description="Could not fetch exam schedule."
                onRetry={() => examsQuery.refetch()}
              />
            ) : upcomingExams.length === 0 ? (
              <EmptyState
                icon={<CalendarClock className="w-6 h-6 text-muted-foreground" />}
                title="No Upcoming Exams"
                description="No exams are scheduled to start in the next 7 days."
              />
            ) : (
              <ul className="divide-y divide-border rounded-xl border border-border bg-surface-elevated/60">
                {upcomingExams.slice(0, 5).map((exam) => (
                  <li key={exam.id} className="p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        to={`/admin/exams/${exam.id}`}
                        className="text-xs font-semibold text-foreground hover:text-brand truncate block"
                      >
                        {exam.title}
                      </Link>
                      <span className="text-[11px] font-mono text-muted-foreground">
                        {formatShortDateTime(exam.start_window)} · {exam.duration_minutes}m
                      </span>
                    </div>
                    <StatusPill status={exam.is_published ? 'PUBLISHED' : 'DRAFT'} size="sm" />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* NEEDS ATTENTION */}
        <section
          aria-label="Items needing attention"
          className="rounded-2xl border border-border bg-surface p-5 shadow-sm space-y-4"
        >
          <div>
            <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              <span>Needs Attention</span>
            </h2>
            <p className="text-[11px] font-mono text-muted-foreground">
              Actionable queues requiring proctor or administrator review
            </p>
          </div>

          <div className="space-y-2.5">
            {attentionItems.map((item) => {
              const Icon = item.icon;
              const badgeColor =
                item.tone === 'rose'
                  ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20'
                  : item.tone === 'amber'
                    ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
                    : item.tone === 'sky'
                      ? 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20'
                      : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20';

              return (
                <Link
                  key={item.id}
                  to={item.to}
                  data-testid={`attention-link-${item.id}`}
                  className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-surface-elevated p-3.5 hover:border-brand/60 transition-colors group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${badgeColor}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-foreground leading-snug">
                        {item.label}
                      </div>
                      <div className="text-[11px] font-mono text-muted-foreground">
                        {item.isLoading
                          ? 'Checking...'
                          : item.isError
                            ? 'Unavailable'
                            : item.count === 0
                              ? 'All clear'
                              : `${item.count} item${item.count === 1 ? '' : 's'} waiting`}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-bold font-mono tabular-nums text-foreground">
                      {item.isLoading ? '—' : item.count}
                    </span>
                    <span className="text-xs font-mono text-brand group-hover:translate-x-0.5 transition-transform inline-flex items-center gap-1">
                      <span>{item.actionLabel}</span>
                      <ArrowRight className="w-3 h-3" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      </div>

      {/* 4. RECENT ACTIVITY */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Latest Completed Exams */}
        <section
          aria-label="Latest completed exams"
          className="rounded-2xl border border-border bg-surface p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                <span>Latest Completed Exams</span>
              </h2>
              <p className="text-[11px] font-mono text-muted-foreground">
                Participants, average score, and average trust rating
              </p>
            </div>
            <Link
              to="/admin/exams"
              className="text-xs font-mono text-brand hover:underline inline-flex items-center gap-1"
            >
              <span>All Exams</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          {examOverviewQuery.isLoading ? (
            <div className="space-y-2">
              <SkeletonCard className="h-14" />
              <SkeletonCard className="h-14" />
            </div>
          ) : examOverviewQuery.isError ? (
            <ErrorState
              title="Failed to Load Completed Exams"
              description="Could not fetch exam summary metrics."
              onRetry={() => examOverviewQuery.refetch()}
            />
          ) : latestCompletedExams.length === 0 ? (
            <EmptyState
              icon={<GraduationCap className="w-6 h-6 text-muted-foreground" />}
              title="No Completed Exams Yet"
              description="Completed exam summaries will appear here once sessions finish."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead className="border-b border-border text-[11px] uppercase text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3">Exam</th>
                    <th className="py-2 px-2 text-center">Participants</th>
                    <th className="py-2 px-2 text-center">Avg Score</th>
                    <th className="py-2 pl-2 text-center">Avg Trust</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {latestCompletedExams.map((exam) => (
                    <tr key={exam.exam_id} className="hover:bg-muted/30 transition-colors">
                      <td className="py-2.5 pr-3">
                        <Link
                          to={`/admin/exams/${exam.exam_id}`}
                          className="font-sans font-semibold text-foreground hover:text-brand line-clamp-1"
                        >
                          {exam.exam_title}
                        </Link>
                      </td>
                      <td className="py-2.5 px-2 text-center tabular-nums text-foreground">
                        {exam.total_sessions}
                      </td>
                      <td className="py-2.5 px-2 text-center tabular-nums text-foreground">
                        {Number(exam.avg_percentage ?? 0).toFixed(1)}%
                      </td>
                      <td className="py-2.5 pl-2 text-center tabular-nums font-semibold text-emerald-500">
                        {Number(exam.avg_trust_score ?? 100).toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Recent Warnings & Terminations */}
        <section
          aria-label="Recent warnings and terminations"
          className="rounded-2xl border border-border bg-surface p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-500" />
                <span>Recent Warnings &amp; Terminations</span>
              </h2>
              <p className="text-[11px] font-mono text-muted-foreground">
                Latest proctoring alerts and cheating terminations
              </p>
            </div>
            <Link
              to="/proctor/audit"
              className="text-xs font-mono text-brand hover:underline inline-flex items-center gap-1"
            >
              <span>Audit Log</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          {recentAuditQuery.isLoading && resultsQuery.isLoading ? (
            <div className="space-y-2">
              <SkeletonCard className="h-14" />
              <SkeletonCard className="h-14" />
            </div>
          ) : recentAuditQuery.isError && resultsQuery.isError ? (
            <ErrorState
              title="Failed to Load Recent Incidents"
              description="Unable to query proctoring audit logs."
              onRetry={() => {
                recentAuditQuery.refetch();
                resultsQuery.refetch();
              }}
            />
          ) : recentIncidents.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="w-6 h-6 text-emerald-500" />}
              title="No Recent Incidents"
              description="No warnings or terminations have been logged recently."
            />
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border bg-surface-elevated/60">
              {recentIncidents.map((inc) => (
                <li key={inc.id} className="p-3 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-foreground truncate">
                      {inc.studentName}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground min-w-0">
                      <span className="truncate">{inc.detail} · {inc.examTitle}</span>
                      <span className="shrink-0 font-mono tabular-nums font-semibold px-1.5 py-0.5 rounded bg-surface border border-border text-foreground text-[10px] whitespace-nowrap">
                        {inc.metricBadge}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <StatusPill
                      status={inc.kind === 'TERMINATED' ? 'TERMINATED_CHEATING' : inc.kind}
                      size="sm"
                    />
                    <div className="text-[10px] font-mono text-muted-foreground">
                      {formatShortDateTime(inc.occurredAt)}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
