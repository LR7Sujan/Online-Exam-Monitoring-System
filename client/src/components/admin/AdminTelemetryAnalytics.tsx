import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import {
  BarChart3,
  Clock,
  Filter,
  GraduationCap,
  Layers,
  PieChart as PieChartIcon,
  RotateCcw,
  Trophy,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
  CartesianGrid,
  LabelList,
} from 'recharts';
import { StatusPill } from '../ui/StatusPill';
import { SkeletonCard, useBoundedLoading } from '../ui/Skeleton';
import { EmptyState, ErrorState } from '../ui/EmptyState';
import { ChartTooltip, useChartTheme } from '../charts/shared';
import { CircadianHeatmap } from './CircadianHeatmap';
import { api } from '../../lib/api';
import type { ExamItem } from '../../types/domain';

type DaysWindow = 7 | 30 | 90;
type IntegrityFilter = 'ALL' | 'CLEAN' | 'FLAGGED' | 'DISQUALIFIED';

interface ViolationTypeOption {
  id: number;
  code: string;
  label: string;
  severity: string;
}

interface TelemetryDashboardData {
  filteredSummary?: {
    days: number;
    totalViolations: number;
    impactedSessions: number;
    uniqueStudents: number;
    avgTrustScore: number;
    flaggedOrDisqualifiedCount: number;
  };
  violationsOverTime: Array<{
    date: string;
    violation_count: number;
    count?: number;
    total_penalty: number;
    impacted_sessions: number;
  }>;
  violationsSummary?: {
    total: number;
    dailyAverage: number;
    peakDate: string;
    peakCount: number;
  };
  summary?: {
    total: number;
    dailyAverage: number;
    peakDate: string;
    peakCount: number;
  };
  violationDistribution: Array<{
    code: string;
    label: string;
    severity: string;
    count: number;
    total_penalty: number;
  }>;
  integritySplit: Array<{
    exam_id: number;
    exam_title: string;
    subject_code?: string;
    clean_count: number;
    flagged_count: number;
    disqualified_count: number;
    total_graded: number;
  }>;
  trustHistogram: {
    bucket_0_49?: number;
    bucket_50_69?: number;
    bucket_70_84?: number;
    bucket_85_99?: number;
    bucket_100?: number;
  };
  leaderboard: Array<{
    session_id: number;
    student_id: number;
    student_name: string;
    student_email: string;
    exam_id: number;
    exam_title: string;
    trust_score: number;
    status: string;
    total_violations: number;
    pending_violations: number;
    last_violation_at: string | null;
  }>;
  mostFlaggedExams?: Array<{
    exam_id: number;
    exam_title: string;
    subject_code: string;
    total_sessions: number;
    total_violations: number;
    flagged_or_disqualified: number;
    avg_trust_score: number;
  }>;
}

function formatTickDate(val: string): string {
  if (!val) return '';
  const datePart = val.split('T')[0];
  const parts = datePart.split('-');
  if (parts.length < 3) return val;
  const [year, month, day] = parts.map(Number);
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function formatTooltipDate(dateStr: string): { title: string; dayOfWeek: string; fullDate: string } {
  if (!dateStr) return { title: '', dayOfWeek: '', fullDate: '' };
  const datePart = dateStr.split('T')[0];
  const parts = datePart.split('-');
  if (parts.length < 3) return { title: dateStr, dayOfWeek: '', fullDate: dateStr };
  const [year, month, day] = parts.map(Number);
  const d = new Date(Date.UTC(year, month - 1, day));
  const dayOfWeek = d.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  const fullDate = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  return {
    title: `${dayOfWeek}, ${fullDate}`,
    dayOfWeek,
    fullDate,
  };
}

export function AdminTelemetryAnalytics() {
  const [daysWindow, setDaysWindow] = useState<DaysWindow>(7);
  const [selectedExamId, setSelectedExamId] = useState<string>('ALL');
  const [selectedViolationType, setSelectedViolationType] = useState<string>('ALL');
  const [selectedIntegrity, setSelectedIntegrity] = useState<IntegrityFilter>('ALL');
  const [hoveredDonutCode, setHoveredDonutCode] = useState<string | null>(null);
  const chartTheme = useChartTheme();

  const examsQuery = useQuery({
    queryKey: ['analytics-filter-exams'],
    queryFn: () => api.get<ExamItem[]>('/exams'),
    staleTime: 5 * 60 * 1000,
  });

  const violationTypesQuery = useQuery({
    queryKey: ['analytics-filter-violation-types'],
    queryFn: () => api.get<ViolationTypeOption[]>('/violations/types'),
    staleTime: 10 * 60 * 1000,
  });

  const examIdNum = selectedExamId !== 'ALL' ? Number(selectedExamId) : undefined;
  const violationCode = selectedViolationType !== 'ALL' ? selectedViolationType : undefined;
  const integrityParam = selectedIntegrity !== 'ALL' ? selectedIntegrity : undefined;

  const query = useQuery({
    queryKey: [
      'admin-telemetry-dashboard',
      daysWindow,
      examIdNum ?? null,
      violationCode ?? null,
      integrityParam ?? null,
    ],
    queryFn: () => {
      const params = new URLSearchParams({ days: String(daysWindow) });
      if (examIdNum !== undefined) params.set('examId', String(examIdNum));
      if (violationCode) params.set('violationType', violationCode);
      if (integrityParam) params.set('integrityStatus', integrityParam);
      return api.get<TelemetryDashboardData>(`/analytics/dashboard?${params.toString()}`);
    },
    placeholderData: keepPreviousData,
    refetchInterval: () => (typeof document !== 'undefined' && document.hidden ? false : 20000),
  });

  const { isTimedOut } = useBoundedLoading(query.isLoading);

  const donutColors = useMemo(
    () => [
      'var(--accent-from)',
      'var(--accent-via)',
      'var(--accent-to)',
      chartTheme.series.sky,
      chartTheme.series.amber,
      chartTheme.series.rose,
      chartTheme.series.emerald,
    ],
    [chartTheme.series]
  );

  const hasCustomFilters =
    daysWindow !== 7 ||
    selectedExamId !== 'ALL' ||
    selectedViolationType !== 'ALL' ||
    selectedIntegrity !== 'ALL';

  const resetFilters = () => {
    setDaysWindow(7);
    setSelectedExamId('ALL');
    setSelectedViolationType('ALL');
    setSelectedIntegrity('ALL');
  };

  if (query.isLoading && !isTimedOut) {
    return (
      <div className="space-y-6">
        <SkeletonCard className="h-20" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <SkeletonCard className="h-80" />
          <SkeletonCard className="h-80" />
        </div>
      </div>
    );
  }

  if (query.isError || isTimedOut) {
    return (
      <ErrorState
        title="Failed to Load Telemetry & Heatmap"
        description={
          isTimedOut
            ? 'The server is not reachable. Check that the API and MySQL are running.'
            : query.error?.message || 'Unable to load analytics telemetry.'
        }
        onRetry={() => query.refetch()}
      />
    );
  }

  const data = query.data;
  const violationDistribution = data?.violationDistribution ?? [];
  const totalAlerts = violationDistribution.reduce((acc, v) => acc + Number(v.count || 0), 0);
  const activeDonutItem = hoveredDonutCode
    ? violationDistribution.find((v) => v.code === hoveredDonutCode) || null
    : null;
  const activePercent =
    activeDonutItem && totalAlerts > 0
      ? Math.round((Number(activeDonutItem.count || 0) / totalAlerts) * 100)
      : 0;

  const integritySplitData = (data?.integritySplit ?? []).map((item) => {
    const clean = Number(item.clean_count || 0);
    const flagged = Number(item.flagged_count || 0);
    const disqualified = Number(item.disqualified_count || 0);
    const total =
      Number(item.total_graded || 0) > 0 ? Number(item.total_graded) : clean + flagged + disqualified;
    const subjectCode =
      item.subject_code ||
      (item.exam_title && item.exam_title.includes(':')
        ? item.exam_title.split(':')[0].trim()
        : `EX-${item.exam_id}`);
    return {
      ...item,
      clean_count: clean,
      flagged_count: flagged,
      disqualified_count: disqualified,
      total_candidates: total,
      subject_code: subjectCode,
    };
  });

  const histogramData = [
    { range: '0-49%', count: Number(data?.trustHistogram?.bucket_0_49 ?? 0), fill: chartTheme.series.rose },
    { range: '50-69%', count: Number(data?.trustHistogram?.bucket_50_69 ?? 0), fill: chartTheme.series.amber },
    { range: '70-84%', count: Number(data?.trustHistogram?.bucket_70_84 ?? 0), fill: 'var(--accent-via)' },
    { range: '85-99%', count: Number(data?.trustHistogram?.bucket_85_99 ?? 0), fill: 'var(--accent-from)' },
    { range: '100%', count: Number(data?.trustHistogram?.bucket_100 ?? 0), fill: chartTheme.series.emerald },
  ];
  const totalHistogramCandidates = histogramData.reduce((acc, h) => acc + h.count, 0);

  const violationsSummary = data?.violationsSummary ?? data?.summary;
  const filteredSummary = data?.filteredSummary;
  const leaderboard = data?.leaderboard ?? [];
  const mostFlaggedExams = data?.mostFlaggedExams ?? [];

  return (
    <div className="space-y-6">
      {/* 1. FILTER BAR + COMPACT FILTERED SUMMARY LINE */}
      <section
        aria-label="Telemetry filters"
        className="rounded-2xl border border-border bg-surface p-4 shadow-sm space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-mono font-semibold text-foreground">
            <Filter className="w-3.5 h-3.5 text-brand" />
            <span>Telemetry Filters</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Date Range 7/30/90 */}
            <div
              role="group"
              aria-label="Date range filter"
              className="flex items-center gap-1 rounded-xl border border-border bg-surface-elevated p-1 font-mono text-xs"
            >
              {([7, 30, 90] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDaysWindow(d)}
                  aria-pressed={daysWindow === d}
                  className={`rounded-lg px-2.5 py-1 font-medium transition-all cursor-pointer ${
                    daysWindow === d
                      ? 'bg-accent text-accent-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {d}D
                </button>
              ))}
            </div>

            {/* Exam Filter */}
            <select
              aria-label="Filter by exam"
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="h-8 w-full sm:w-auto max-w-full min-w-0 rounded-xl border border-border bg-surface-elevated px-2.5 text-xs font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-brand"
            >
              <option value="ALL">All Exams</option>
              {(examsQuery.data ?? []).map((exam) => (
                <option key={exam.id} value={String(exam.id)}>
                  {exam.title}
                </option>
              ))}
            </select>

            {/* Violation Type Filter */}
            <select
              aria-label="Filter by violation type"
              value={selectedViolationType}
              onChange={(e) => setSelectedViolationType(e.target.value)}
              className="h-8 w-full sm:w-auto max-w-full min-w-0 rounded-xl border border-border bg-surface-elevated px-2.5 text-xs font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-brand"
            >
              <option value="ALL">All Violation Types</option>
              {(violationTypesQuery.data ?? []).map((vt) => (
                <option key={vt.code} value={vt.code}>
                  {vt.label}
                </option>
              ))}
            </select>

            {/* Integrity Status Filter */}
            <select
              aria-label="Filter by integrity status"
              value={selectedIntegrity}
              onChange={(e) => setSelectedIntegrity(e.target.value as IntegrityFilter)}
              className="h-8 w-full sm:w-auto max-w-full min-w-0 rounded-xl border border-border bg-surface-elevated px-2.5 text-xs font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-brand"
            >
              <option value="ALL">All Integrity Statuses</option>
              <option value="CLEAN">Clean</option>
              <option value="FLAGGED">Flagged</option>
              <option value="DISQUALIFIED">Disqualified</option>
            </select>

            {hasCustomFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 h-8 rounded-xl border border-border bg-surface-elevated px-2.5 text-xs font-mono text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Compact Summary Line Tied to Active Filters */}
        <div
          data-testid="telemetry-compact-summary"
          className="pt-2.5 border-t border-border flex flex-wrap items-center gap-x-5 gap-y-1 text-xs font-mono text-muted-foreground"
        >
          <span>
            Window: <strong className="text-foreground">Last {daysWindow} days</strong>
          </span>
          <span>
            Violations: <strong className="text-foreground">{filteredSummary?.totalViolations ?? violationsSummary?.total ?? 0}</strong>
          </span>
          <span>
            Sessions: <strong className="text-foreground">{filteredSummary?.impactedSessions ?? 0}</strong>
          </span>
          <span>
            Students: <strong className="text-foreground">{filteredSummary?.uniqueStudents ?? 0}</strong>
          </span>
          <span>
            Avg Trust: <strong className="text-foreground">{filteredSummary?.avgTrustScore ?? 100}%</strong>
          </span>
          <span>
            Flagged / Disqualified:{' '}
            <strong className="text-rose-500">{filteredSummary?.flaggedOrDisqualifiedCount ?? 0}</strong>
          </span>
        </div>
      </section>

      {/* 2. VIOLATIONS OVER TIME (2/3) + VIOLATION DISTRIBUTION DONUT (1/3) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Area Chart: Violations Over Time */}
        <div
          role="region"
          aria-label="Violations telemetry timeline area chart"
          className="lg:col-span-2 rounded-2xl border border-border bg-surface p-5 shadow-sm space-y-4"
        >
          <div>
            <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Clock className="w-4 h-4 text-brand" />
              <span>Violations Telemetry Over Time</span>
            </h2>
            <p className="text-[11px] font-mono text-muted-foreground">
              Incident velocity across the selected {daysWindow}-day window
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2 sm:gap-4 pt-2 pb-1 border-t border-border">
            <div className="flex flex-col">
              <span className="text-[11px] font-medium text-muted-foreground">Total</span>
              <span className="text-sm font-bold font-mono text-foreground">
                {violationsSummary?.total ?? 0}
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[11px] font-medium text-muted-foreground">Daily Average</span>
              <span className="text-sm font-bold font-mono text-foreground">
                {violationsSummary?.dailyAverage !== undefined ? `${violationsSummary.dailyAverage}/day` : '0/day'}
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[11px] font-medium text-muted-foreground">Peak Day</span>
              <span className="text-sm font-bold font-mono text-foreground truncate">
                {violationsSummary?.peakDate
                  ? `${formatTickDate(violationsSummary.peakDate)} (${violationsSummary.peakCount})`
                  : 'N/A'}
              </span>
            </div>
          </div>

          <div
            className="h-64 w-full relative"
            data-testid="violations-timeline-chart-container"
            data-points-count={data?.violationsOverTime?.length ?? 0}
          >
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={data?.violationsOverTime ?? []}
                margin={{ top: 12, right: 20, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="violationsGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--accent-from)" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="var(--accent-via)" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridlines} opacity={0.6} vertical={false} />
                <XAxis
                  dataKey="date"
                  stroke={chartTheme.axisLine}
                  tick={{ fill: chartTheme.axisText, fontSize: 10, fontFamily: 'sans-serif' }}
                  tickLine={false}
                  interval={daysWindow === 7 ? 0 : daysWindow === 30 ? 4 : 14}
                  tickFormatter={formatTickDate}
                />
                <YAxis
                  stroke={chartTheme.axisLine}
                  tick={{ fill: chartTheme.axisText, fontSize: 10, fontFamily: 'sans-serif' }}
                  tickLine={false}
                  tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(v))}
                  domain={[0, (dataMax: number) => Math.max(5, Math.ceil(dataMax * 1.15))]}
                  allowDecimals={false}
                />
                <Tooltip
                  {...chartTheme.lineTooltipProps}
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const item = payload[0].payload;
                      const { title, dayOfWeek } = formatTooltipDate(item.date);
                      return (
                        <ChartTooltip
                          active={active}
                          title={title}
                          payload={[
                            {
                              name: 'Incidents Logged',
                              value: item.violation_count ?? item.count ?? 0,
                              color: chartTheme.series.indigo,
                            },
                            {
                              name: 'Day of Week',
                              value: dayOfWeek,
                              color: chartTheme.series.sky,
                            },
                            {
                              name: 'Points Deducted',
                              value: `-${item.total_penalty ?? 0} PTS`,
                              color: chartTheme.series.rose,
                            },
                            {
                              name: 'Impacted Candidates',
                              value: item.impacted_sessions ?? 0,
                              color: chartTheme.series.amber,
                            },
                          ]}
                        />
                      );
                    }
                    return null;
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="violation_count"
                  stroke="var(--accent)"
                  strokeWidth={2}
                  fill="url(#violationsGrad)"
                  dot={false}
                  activeDot={{
                    r: 5,
                    fill: 'var(--accent)',
                    stroke: 'var(--accent-foreground)',
                    strokeWidth: 2,
                  }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Violation Distribution Donut */}
        <div
          role="region"
          aria-label="Violation categories distribution chart"
          className="rounded-2xl border border-border bg-surface p-5 shadow-sm space-y-4"
        >
          <div>
            <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
              <PieChartIcon className="w-4 h-4 text-accent" />
              <span>Violation Distribution</span>
            </h2>
            <p className="text-[11px] font-mono text-muted-foreground">
              Breakdown by infraction category
            </p>
          </div>

          <div className="h-56 w-full relative">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={
                    totalAlerts === 0
                      ? [{ code: 'NO_DATA', label: 'No data', count: 1, isPlaceholder: true }]
                      : violationDistribution
                  }
                  dataKey="count"
                  nameKey="code"
                  cx="50%"
                  cy="50%"
                  innerRadius={56}
                  outerRadius={80}
                  paddingAngle={totalAlerts === 0 ? 0 : 3}
                  cornerRadius={totalAlerts === 0 ? 0 : 6}
                  onMouseEnter={(entry: unknown) => {
                    const code = (entry as { code?: string })?.code;
                    if (code && code !== 'NO_DATA') setHoveredDonutCode(code);
                  }}
                  onMouseLeave={() => setHoveredDonutCode(null)}
                >
                  {totalAlerts === 0 ? (
                    <Cell fill={chartTheme.gridlines} stroke="none" />
                  ) : (
                    violationDistribution.map((item, idx) => {
                      const isHovered = hoveredDonutCode === item.code;
                      const isAnyHovered = hoveredDonutCode !== null;
                      return (
                        <Cell
                          key={`cell-${item.code || idx}`}
                          fill={donutColors[idx % donutColors.length]}
                          opacity={isAnyHovered ? (isHovered ? 1 : 0.4) : 1}
                          stroke={isHovered ? chartTheme.axisText : 'none'}
                          strokeWidth={isHovered ? 2 : 0}
                          className="transition-all duration-150 cursor-pointer focus:outline-none"
                          tabIndex={0}
                          aria-label={`${item.label}: ${item.count} alerts`}
                          onMouseEnter={() => setHoveredDonutCode(item.code)}
                          onMouseLeave={() => setHoveredDonutCode(null)}
                          onFocus={() => setHoveredDonutCode(item.code)}
                          onBlur={() => setHoveredDonutCode(null)}
                        />
                      );
                    })
                  )}
                </Pie>
              </PieChart>
            </ResponsiveContainer>

            <div
              className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none select-none px-2"
              aria-live="polite"
            >
              <div className="w-[104px] max-w-[104px] text-center flex flex-col items-center justify-center overflow-hidden">
                {totalAlerts === 0 ? (
                  <span className="text-xs font-semibold text-muted-foreground">No data</span>
                ) : activeDonutItem ? (
                  <>
                    <span
                      className="text-[11px] font-semibold text-foreground truncate w-full leading-tight text-center px-1"
                      title={activeDonutItem.label}
                    >
                      {activeDonutItem.label}
                    </span>
                    <span className="text-xl font-bold font-mono tracking-tight tabular-nums text-foreground leading-tight mt-0.5">
                      {activeDonutItem.count}
                    </span>
                    <span className="text-[10px] font-mono text-brand font-semibold leading-tight">
                      {activePercent}%
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-2xl font-bold font-mono tracking-tight tabular-nums text-foreground leading-none">
                      {totalAlerts}
                    </span>
                    <span className="text-[9px] font-mono uppercase tracking-wider text-muted-foreground mt-1">
                      ALERTS
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {violationDistribution.length === 0 ? (
            <div className="pt-3 border-t border-border text-center py-2 text-xs text-muted-foreground">
              No violations recorded
            </div>
          ) : (
            <div
              aria-label="Violation categories breakdown"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-1.5 pt-3 border-t border-border text-sm font-sans"
            >
              {violationDistribution.map((item, idx) => {
                const pct = totalAlerts > 0 ? Math.round((Number(item.count || 0) / totalAlerts) * 100) : 0;
                const isSelected = hoveredDonutCode === item.code;
                const isAnySelected = hoveredDonutCode !== null;
                return (
                  <button
                    key={item.code}
                    type="button"
                    tabIndex={0}
                    onMouseEnter={() => setHoveredDonutCode(item.code)}
                    onMouseLeave={() => setHoveredDonutCode(null)}
                    onFocus={() => setHoveredDonutCode(item.code)}
                    onBlur={() => setHoveredDonutCode(null)}
                    className={`flex items-center justify-between gap-1.5 p-1.5 rounded-lg text-left transition-all cursor-pointer focus:outline-none focus:ring-1 focus:ring-brand ${
                      isSelected
                        ? 'bg-surface-elevated text-foreground shadow-sm ring-1 ring-border'
                        : isAnySelected
                          ? 'opacity-40 text-muted-foreground hover:opacity-80'
                          : 'text-muted-foreground hover:text-foreground hover:bg-surface-elevated/40'
                    }`}
                    aria-label={`${item.label}: ${item.count} incidents, ${pct} percent`}
                  >
                    <div className="flex items-center gap-2 min-w-0 truncate">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 transition-transform"
                        style={{
                          backgroundColor: donutColors[idx % donutColors.length],
                          transform: isSelected ? 'scale(1.25)' : 'scale(1)',
                        }}
                      />
                      <span className="truncate text-xs font-medium text-foreground">{item.label}</span>
                    </div>
                    <span className="font-mono text-[11px] shrink-0 pl-1">
                      <strong className="text-foreground font-semibold">{item.count}</strong>{' '}
                      <span className="text-muted-foreground">({pct}%)</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 3. CIRCADIAN HEATMAP (SYNCED WITH FILTERS) */}
      <CircadianHeatmap
        days={daysWindow}
        examId={examIdNum}
        violationType={violationCode}
        integrityStatus={integrityParam}
      />

      {/* 4. INTEGRITY SPLIT BY EXAM + TRUST SCORE HISTOGRAM */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div
          role="region"
          aria-label="Integrity status split per assessment stacked bar chart"
          className="rounded-2xl border border-border bg-surface p-5 shadow-sm space-y-4"
        >
          <div>
            <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Layers className="w-4 h-4 text-emerald-500" />
              <span>Integrity Status Split by Assessment</span>
            </h2>
            <p className="text-[11px] font-mono text-muted-foreground">
              Clean vs Flagged vs Disqualified candidates per exam
            </p>
          </div>

          <div className="h-64 w-full" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={integritySplitData} margin={{ top: 12, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridlines} opacity={0.6} vertical={false} />
                <XAxis
                  dataKey="subject_code"
                  stroke={chartTheme.axisLine}
                  tick={{ fill: chartTheme.axisText, fontSize: 11, fontFamily: 'sans-serif' }}
                  tickLine={false}
                  interval={0}
                />
                <YAxis
                  stroke={chartTheme.axisLine}
                  tick={{ fill: chartTheme.axisText, fontSize: 10, fontFamily: 'sans-serif' }}
                  tickLine={false}
                  tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(v))}
                  domain={[0, (dataMax: number) => Math.max(10, Math.ceil(dataMax * 1.35))]}
                />
                <Tooltip
                  {...chartTheme.barTooltipProps}
                  position={{ y: 0 }}
                  offset={16}
                  allowEscapeViewBox={{ x: false, y: false }}
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const item = payload[0].payload;
                      const clean = Number(item.clean_count || 0);
                      const flagged = Number(item.flagged_count || 0);
                      const disqualified = Number(item.disqualified_count || 0);
                      const total = Number(item.total_candidates || clean + flagged + disqualified);
                      return (
                        <ChartTooltip
                          active={active}
                          title={item.exam_title}
                          payload={[
                            { name: 'Clean', value: clean, color: chartTheme.series.emerald },
                            { name: 'Flagged', value: flagged, color: chartTheme.series.amber },
                            { name: 'Disqualified', value: disqualified, color: chartTheme.series.rose },
                            { name: 'Total Graded', value: total, color: chartTheme.series.indigo },
                          ]}
                        />
                      );
                    }
                    return null;
                  }}
                />
                <Legend
                  verticalAlign="bottom"
                  height={32}
                  iconType="circle"
                  iconSize={8}
                  wrapperStyle={{ fontSize: '12px', fontFamily: 'sans-serif', paddingTop: '6px' }}
                />
                <Bar dataKey="clean_count" name="Clean" stackId="a" fill={chartTheme.series.emerald} />
                <Bar dataKey="flagged_count" name="Flagged" stackId="a" fill={chartTheme.series.amber} />
                <Bar
                  dataKey="disqualified_count"
                  name="Disqualified"
                  stackId="a"
                  fill={chartTheme.series.rose}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div
          role="region"
          aria-label="Candidate trust score distribution histogram"
          className="rounded-2xl border border-border bg-surface p-5 shadow-sm space-y-4"
        >
          <div>
            <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-brand" />
              <span>Candidate Trust Score Distribution</span>
            </h2>
            <p className="text-[11px] font-mono text-muted-foreground">
              Population distribution across integrity tiers
            </p>
          </div>

          <div className="h-64 w-full" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={histogramData} margin={{ top: 20, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridlines} opacity={0.6} vertical={false} />
                <XAxis
                  dataKey="range"
                  stroke={chartTheme.axisLine}
                  tick={{ fill: chartTheme.axisText, fontSize: 11, fontFamily: 'sans-serif' }}
                  tickLine={false}
                  interval={0}
                />
                <YAxis
                  stroke={chartTheme.axisLine}
                  tick={{ fill: chartTheme.axisText, fontSize: 10, fontFamily: 'sans-serif' }}
                  tickLine={false}
                  tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(v))}
                  domain={[0, (dataMax: number) => Math.max(10, Math.ceil(dataMax * 1.35))]}
                />
                <Tooltip
                  {...chartTheme.barTooltipProps}
                  position={{ y: 0 }}
                  offset={16}
                  allowEscapeViewBox={{ x: false, y: false }}
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const item = payload[0].payload;
                      const count = Number(item.count || 0);
                      const pct =
                        totalHistogramCandidates > 0
                          ? Math.round((count / totalHistogramCandidates) * 100)
                          : 0;
                      return (
                        <ChartTooltip
                          active={active}
                          title={`Bucket: ${item.range}`}
                          payload={[
                            {
                              name: 'Candidate Count',
                              value: `${count} Candidates`,
                              color: item.fill,
                              payload: { percent: pct },
                            },
                            {
                              name: 'Share of Cohort',
                              value: `${pct}%`,
                              color: item.fill,
                            },
                          ]}
                          showPercent
                        />
                      );
                    }
                    return null;
                  }}
                />
                <Bar dataKey="count" name="Candidate Count" radius={[6, 6, 0, 0]}>
                  <LabelList
                    dataKey="count"
                    position="top"
                    fill={chartTheme.axisText}
                    fontSize={11}
                    fontFamily="monospace"
                    offset={6}
                    formatter={(val: number) => (val > 0 ? val : '')}
                  />
                  {histogramData.map((entry, idx) => (
                    <Cell key={`hist-${idx}`} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* 5. MOST-FLAGGED STUDENTS + MOST-FLAGGED EXAMS TABLES */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Most-Flagged Students Table */}
        <section
          aria-label="Most flagged students table"
          className="rounded-2xl border border-border bg-surface p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Trophy className="w-4 h-4 text-rose-500" />
                <span>Most-Flagged Students</span>
              </h2>
              <p className="text-[11px] font-mono text-muted-foreground">
                Highest incident counts within active filter criteria
              </p>
            </div>
            <span className="text-[10px] font-mono text-muted-foreground">Top 10</span>
          </div>

          {leaderboard.length === 0 ? (
            <EmptyState
              icon={<Trophy className="w-6 h-6 text-muted-foreground" />}
              title="No Flagged Students"
              description="No student sessions match the selected filters."
            />
          ) : (
            <div className="overflow-x-auto" tabIndex={0}>
              <table className="w-full text-left text-xs font-mono">
                <thead className="border-b border-border bg-surface-elevated text-[11px] uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="p-2.5 text-center">#</th>
                    <th className="p-2.5">Student</th>
                    <th className="p-2.5">Exam</th>
                    <th className="p-2.5 text-center">Trust</th>
                    <th className="p-2.5 text-center">Alerts</th>
                    <th className="p-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {leaderboard.map((row, idx) => (
                    <tr key={row.session_id} className="hover:bg-muted/40 transition-colors">
                      <td className="p-2.5 text-center font-bold text-rose-500">{idx + 1}</td>
                      <td className="p-2.5">
                        <Link
                          to={`/admin/students/${row.student_id}`}
                          className="font-sans font-medium text-foreground hover:text-brand"
                        >
                          {row.student_name}
                        </Link>
                        <div className="text-[10px] text-muted-foreground truncate max-w-[160px]">
                          {row.student_email}
                        </div>
                      </td>
                      <td className="p-2.5 text-muted-foreground truncate max-w-[140px]">
                        {row.exam_title}
                      </td>
                      <td className="p-2.5 text-center font-bold tabular-nums">{row.trust_score}%</td>
                      <td className="p-2.5 text-center font-bold text-rose-500 tabular-nums">
                        {row.total_violations}
                      </td>
                      <td className="p-2.5">
                        <StatusPill status={row.status} size="sm" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Most-Flagged Exams Table */}
        <section
          aria-label="Most flagged exams table"
          className="rounded-2xl border border-border bg-surface p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
                <GraduationCap className="w-4 h-4 text-amber-500" />
                <span>Most-Flagged Exams</span>
              </h2>
              <p className="text-[11px] font-mono text-muted-foreground">
                Assessments ranked by total incidents and flagged sessions
              </p>
            </div>
            <span className="text-[10px] font-mono text-muted-foreground">Top 10</span>
          </div>

          {mostFlaggedExams.length === 0 ? (
            <EmptyState
              icon={<GraduationCap className="w-6 h-6 text-muted-foreground" />}
              title="No Exam Telemetry"
              description="No exam sessions match the selected filters."
            />
          ) : (
            <div className="overflow-x-auto" tabIndex={0}>
              <table className="w-full text-left text-xs font-mono">
                <thead className="border-b border-border bg-surface-elevated text-[11px] uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="p-2.5">Exam</th>
                    <th className="p-2.5 text-center">Sessions</th>
                    <th className="p-2.5 text-center">Violations</th>
                    <th className="p-2.5 text-center">Flagged</th>
                    <th className="p-2.5 text-center">Avg Trust</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {mostFlaggedExams.map((exam) => (
                    <tr key={exam.exam_id} className="hover:bg-muted/40 transition-colors">
                      <td className="p-2.5">
                        <Link
                          to={`/admin/exams/${exam.exam_id}`}
                          className="font-sans font-medium text-foreground hover:text-brand line-clamp-1"
                        >
                          {exam.exam_title}
                        </Link>
                      </td>
                      <td className="p-2.5 text-center tabular-nums">{exam.total_sessions}</td>
                      <td className="p-2.5 text-center font-bold text-rose-500 tabular-nums">
                        {exam.total_violations}
                      </td>
                      <td className="p-2.5 text-center tabular-nums text-amber-500">
                        {exam.flagged_or_disqualified}
                      </td>
                      <td className="p-2.5 text-center tabular-nums font-semibold">
                        {Number(exam.avg_trust_score ?? 100).toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
