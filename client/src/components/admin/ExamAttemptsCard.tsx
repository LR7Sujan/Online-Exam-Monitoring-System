import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileSpreadsheet,
  Search,
  ShieldAlert,
  Users,
  Video,
} from 'lucide-react';
import { api } from '../../lib/api';
import { Modal } from '../ui/Modal';
import { Skeleton } from '../ui/Skeleton';
import { ErrorState, EmptyState } from '../ui/EmptyState';
import { useBoundedLoading } from '../ui';

export interface ExamAttemptItem {
  sessionId: number;
  studentId: number;
  studentName: string;
  studentEmail: string;
  paperCode: string | null;
  status: 'IN_PROGRESS' | 'SUBMITTED' | 'TIMED_OUT' | 'TERMINATED_CHEATING';
  startedAt: string;
  endedAt: string | null;
  score: number | null;
  totalMarks: number;
  percent: number | null;
  correct: number;
  wrong: number;
  unanswered: number;
  trustScore: number;
  minTrustScore: number;
  integrityStatus: 'CLEAN' | 'FLAGGED' | 'DISQUALIFIED' | null;
  violationCount: number;
  warningCount: number;
  extraMinutesGranted: number;
  recordingAvailable: boolean;
}

export interface ExamAttemptsSummary {
  attempted: number;
  completed: number;
  inProgress: number;
  disqualified: number;
  timedOut: number;
  averageScore: number | null;
  averageTrust: number | null;
  highestScore: number | null;
  lowestScore: number | null;
}

interface ExamAttemptsResponse {
  examId: number;
  summary: ExamAttemptsSummary;
  attempts: ExamAttemptItem[];
  pagination: {
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  };
}

interface ExamAttemptsCardProps {
  examId: number;
  examTitle?: string;
  basePath?: '/admin' | '/proctor';
}

function formatStatusChip(status: ExamAttemptItem['status']) {
  switch (status) {
    case 'IN_PROGRESS':
      return {
        label: 'Live',
        className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-500',
        pulse: true,
      };
    case 'SUBMITTED':
      return {
        label: 'Submitted',
        className: 'border-brand/30 bg-brand/10 text-brand',
        pulse: false,
      };
    case 'TIMED_OUT':
      return {
        label: 'Timed Out',
        className: 'border-amber-500/40 bg-amber-500/15 text-amber-500',
        pulse: false,
      };
    case 'TERMINATED_CHEATING':
      return {
        label: 'Terminated',
        className: 'border-rose-500/40 bg-rose-500/15 text-rose-500',
        pulse: false,
      };
  }
}

function formatIntegritySeal(integrity: ExamAttemptItem['integrityStatus']) {
  switch (integrity) {
    case 'CLEAN':
      return {
        label: 'CLEAN',
        Icon: CheckCircle2,
        className: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500',
      };
    case 'FLAGGED':
      return {
        label: 'FLAGGED',
        Icon: AlertTriangle,
        className: 'border-amber-500/40 bg-amber-500/10 text-amber-500',
      };
    case 'DISQUALIFIED':
      return {
        label: 'DISQUALIFIED',
        Icon: ShieldAlert,
        className: 'border-rose-500/40 bg-rose-500/10 text-rose-500',
      };
    default:
      return {
        label: 'In Progress',
        Icon: Clock,
        className: 'border-border bg-surface-elevated text-muted-foreground',
      };
  }
}

export function ExamAttemptsCard({
  examId,
  examTitle = 'Exam',
  basePath = '/admin',
}: ExamAttemptsCardProps) {
  const navigate = useNavigate();

  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [integrityFilter, setIntegrityFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('recent');
  const [exportModalOpen, setExportModalOpen] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const attemptsQuery = useQuery({
    queryKey: [
      'exam-attempts',
      examId,
      page,
      debouncedSearch,
      statusFilter,
      integrityFilter,
      sortBy,
    ],
    queryFn: () => {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: '25',
        status: statusFilter,
        integrity: integrityFilter,
        sort: sortBy,
      });
      if (debouncedSearch) qs.set('search', debouncedSearch);
      return api.get<ExamAttemptsResponse>(`/exams/${examId}/attempts?${qs.toString()}`);
    },
    enabled: !Number.isNaN(examId) && examId > 0,
  });

  const { isTimedOut, resetTimeout } = useBoundedLoading(attemptsQuery.isLoading, 10000);

  const data = attemptsQuery.data;
  const summary = data?.summary;
  const attempts = data?.attempts ?? [];
  const pagination = data?.pagination;

  const handleOpenScorecard = (attempt: ExamAttemptItem) => {
    navigate(`${basePath}/students/${attempt.studentId}/exams/${attempt.sessionId}`);
  };

  const handleConfirmExportCsv = () => {
    const headers = [
      'Session ID',
      'Student Name',
      'Student Email',
      'Paper Code',
      'Status',
      'Score',
      'Total Marks',
      'Percent',
      'Trust Score',
      'Integrity Status',
      'Violations',
      'Warnings',
      'Finished At',
    ];
    const escapeCsv = (val: unknown) => {
      const s = String(val ?? '');
      return `"${s.replace(/"/g, '""')}"`;
    };
    const csvRows = [
      headers.join(','),
      ...attempts.map((a) =>
        [
          a.sessionId,
          a.studentName,
          a.studentEmail,
          a.paperCode ?? '',
          a.status,
          a.score ?? 'In progress',
          a.totalMarks,
          a.percent !== null ? `${a.percent}%` : 'In progress',
          `${a.trustScore}%`,
          a.integrityStatus ?? 'IN_PROGRESS',
          a.violationCount,
          a.warningCount,
          a.endedAt ?? '',
        ]
          .map(escapeCsv)
          .join(',')
      ),
    ];
    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `exam-${examId}-attempts.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setExportModalOpen(false);
  };

  return (
    <section
      data-testid="exam-attempts-card"
      className="rounded-3xl border border-border bg-surface p-5 sm:p-6 shadow-layered-sm space-y-5"
    >
      {/* Header & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-brand/10 border border-brand/25 flex items-center justify-center text-brand shrink-0">
            <Users className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-foreground tracking-tight">
              Student attempts ({summary?.attempted ?? 0})
            </h2>
            <p className="text-xs text-muted-foreground">
              Scorecard breakdown, integrity seals, and telemetry per candidate attempt
            </p>
          </div>
        </div>

        <button
          type="button"
          data-testid="export-attempts-csv-btn"
          disabled={attempts.length === 0}
          onClick={() => setExportModalOpen(true)}
          className="self-start sm:self-auto py-2 px-3.5 rounded-xl border border-border bg-surface-elevated hover:bg-muted text-xs font-semibold text-foreground disabled:opacity-40 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-brand" />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
        <div className="rounded-2xl border border-border bg-surface-elevated/60 p-3">
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
            Attempted
          </span>
          <span data-testid="attempts-summary-attempted" className="text-lg font-bold text-foreground tabular-nums">
            {summary?.attempted ?? 0}
          </span>
        </div>
        <div className="rounded-2xl border border-border bg-surface-elevated/60 p-3">
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
            Average Score
          </span>
          <span className="text-lg font-bold text-foreground tabular-nums">
            {summary?.averageScore !== null && summary?.averageScore !== undefined
              ? `${summary.averageScore}%`
              : '—'}
          </span>
        </div>
        <div className="rounded-2xl border border-border bg-surface-elevated/60 p-3">
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
            Average Trust
          </span>
          <span className="text-lg font-bold text-brand tabular-nums">
            {summary?.averageTrust !== null && summary?.averageTrust !== undefined
              ? `${summary.averageTrust}%`
              : '—'}
          </span>
        </div>
        <div className="rounded-2xl border border-rose-500/20 bg-rose-500/5 p-3">
          <span className="text-[10px] uppercase tracking-wider text-rose-500 block">
            Disqualified
          </span>
          <span data-testid="attempts-summary-disqualified" className="text-lg font-bold text-rose-500 tabular-nums">
            {summary?.disqualified ?? 0}
          </span>
        </div>
      </div>

      {/* Search, Filters & Sort Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            data-testid="attempts-search-input"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search name, email, or paper..."
            aria-label="Search student attempts"
            className="w-full h-9 pl-8 pr-3 rounded-xl border border-border bg-background text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-brand/40"
          />
        </div>

        <select
          data-testid="attempts-status-filter"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by attempt status"
          className="h-9 px-3 rounded-xl border border-border bg-background text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-brand/40"
        >
          <option value="ALL">All Statuses</option>
          <option value="IN_PROGRESS">Live (In Progress)</option>
          <option value="SUBMITTED">Submitted</option>
          <option value="TIMED_OUT">Timed Out</option>
          <option value="TERMINATED_CHEATING">Terminated</option>
        </select>

        <select
          data-testid="attempts-integrity-filter"
          value={integrityFilter}
          onChange={(e) => {
            setIntegrityFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by integrity status"
          className="h-9 px-3 rounded-xl border border-border bg-background text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-brand/40"
        >
          <option value="ALL">All Integrity Seals</option>
          <option value="CLEAN">Clean</option>
          <option value="FLAGGED">Flagged</option>
          <option value="DISQUALIFIED">Disqualified</option>
        </select>

        <select
          data-testid="attempts-sort-select"
          value={sortBy}
          onChange={(e) => {
            setSortBy(e.target.value);
            setPage(1);
          }}
          aria-label="Sort student attempts"
          className="h-9 px-3 rounded-xl border border-border bg-background text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-brand/40"
        >
          <option value="recent">Sort: Most Recent</option>
          <option value="score_desc">Sort: Highest Score</option>
          <option value="score_asc">Sort: Lowest Score</option>
          <option value="trust_desc">Sort: Highest Trust</option>
          <option value="trust_asc">Sort: Lowest Trust</option>
          <option value="ended_desc">Sort: Recently Finished</option>
        </select>
      </div>

      {/* Content Area: Loading / Error / Empty / Table */}
      {attemptsQuery.isLoading && !isTimedOut ? (
        <div className="space-y-2.5" data-testid="attempts-loading-skeleton">
          <Skeleton className="h-10 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
        </div>
      ) : attemptsQuery.isError || isTimedOut ? (
        <ErrorState
          title="Unable to Load Student Attempts"
          description="Could not retrieve attempt records for this exam."
          onRetry={() => {
            resetTimeout();
            attemptsQuery.refetch();
          }}
        />
      ) : attempts.length === 0 ? (
        <EmptyState
          title="No students have attempted this exam yet"
          description={
            debouncedSearch || statusFilter !== 'ALL' || integrityFilter !== 'ALL'
              ? 'No attempts match your current search or filter criteria.'
              : 'Candidate attempts and scorecards will appear here as soon as students start this assessment.'
          }
          icon={<Users className="w-8 h-8 text-muted-foreground" />}
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-2xl border border-border">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-surface-elevated/70 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  <th className="py-3 px-3.5">Student</th>
                  <th className="py-3 px-3">Paper</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">Score</th>
                  <th className="py-3 px-3">Trust</th>
                  <th className="py-3 px-3">Integrity</th>
                  <th className="py-3 px-3 text-center">Violations</th>
                  <th className="py-3 px-3 text-center">Warnings</th>
                  <th className="py-3 px-3">Finished</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {attempts.map((a) => {
                  const statusChip = formatStatusChip(a.status);
                  const seal = formatIntegritySeal(a.integrityStatus);
                  const SealIcon = seal.Icon;
                  const isLive = a.status === 'IN_PROGRESS';

                  return (
                    <tr
                      key={a.sessionId}
                      data-testid={`attempt-row-${a.sessionId}`}
                      onClick={() => handleOpenScorecard(a)}
                      className="hover:bg-surface-elevated/60 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-3.5 min-w-[180px]">
                        <div className="font-semibold text-foreground">{a.studentName}</div>
                        <div className="text-[11px] text-muted-foreground font-mono">
                          {a.studentEmail}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-brand">
                        {a.paperCode ?? '—'}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border font-mono text-[10px] font-semibold whitespace-nowrap ${statusChip.className}`}
                        >
                          {statusChip.pulse && (
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          )}
                          {statusChip.label}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono whitespace-nowrap">
                        {isLive || a.score === null ? (
                          <span className="text-muted-foreground">In progress</span>
                        ) : (
                          <div>
                            <span className="font-bold text-foreground">
                              {a.score} / {a.totalMarks}
                            </span>
                            {a.percent !== null && (
                              <span className="text-[10px] text-muted-foreground ml-1">
                                ({a.percent}%)
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono font-semibold text-foreground whitespace-nowrap">
                        {a.trustScore}%
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-mono text-[10px] font-semibold whitespace-nowrap ${seal.className}`}
                        >
                          <SealIcon className="w-3 h-3 shrink-0" />
                          <span>{seal.label}</span>
                        </span>
                      </td>
                      <td className="py-3 px-3 text-center font-mono text-foreground">
                        {a.violationCount}
                      </td>
                      <td className="py-3 px-3 text-center font-mono text-foreground">
                        {a.warningCount}
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                        {a.endedAt ? new Date(a.endedAt).toLocaleString() : '—'}
                      </td>
                      <td
                        className="py-3 px-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          {a.recordingAvailable && (
                            <span
                              title="Exam video recording available"
                              className="p-1 rounded-lg border border-border bg-surface-elevated text-brand"
                            >
                              <Video className="w-3.5 h-3.5" />
                            </span>
                          )}
                          <button
                            type="button"
                            data-testid={`scorecard-btn-${a.sessionId}`}
                            onClick={() => handleOpenScorecard(a)}
                            className="py-1 px-2.5 rounded-lg border border-brand/30 bg-brand/10 hover:bg-brand/20 text-brand font-mono text-[11px] font-semibold transition-colors cursor-pointer"
                          >
                            Scorecard
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs font-mono text-muted-foreground">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} attempts)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded-lg border border-border bg-surface-elevated hover:bg-muted disabled:opacity-40 cursor-pointer"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="p-1.5 rounded-lg border border-border bg-surface-elevated hover:bg-muted disabled:opacity-40 cursor-pointer"
                  aria-label="Next page"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Export CSV Confirmation Modal */}
      <Modal
        isOpen={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        title="Export Student Attempts CSV"
        description={`Export ${attempts.length} visible attempt record(s) for "${examTitle}".`}
        footer={
          <>
            <button
              type="button"
              onClick={() => setExportModalOpen(false)}
              className="py-2 px-3.5 rounded-xl text-xs font-medium text-muted-foreground hover:text-foreground border border-border hover:bg-muted transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="confirm-export-csv-btn"
              onClick={handleConfirmExportCsv}
              className="py-2 px-4 rounded-xl text-xs font-semibold text-accent-foreground bg-accent hover:bg-accent/90 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Download CSV</span>
            </button>
          </>
        }
      >
        <p className="text-xs text-muted-foreground">
          The CSV includes student names, emails, paper codes, statuses, scores, trust scores,
          integrity seals, violations, warnings, and completion timestamps.
        </p>
      </Modal>
    </section>
  );
}
