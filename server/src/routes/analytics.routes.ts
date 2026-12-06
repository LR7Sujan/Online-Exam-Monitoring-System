import { Router } from 'express';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { queryRows } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { sendSuccess } from '../utils/response.js';

export const analyticsRouter = Router();

analyticsRouter.use(requireAuth, requireRole('ADMIN', 'PROCTOR'));

const daysQuerySchema = z.object({
  days: z
    .preprocess((val) => (val === undefined ? '7' : String(val)), z.enum(['7', '30', '90']))
    .transform((val) => Number(val) as 7 | 30 | 90),
  examId: z.coerce.number().int().positive().optional(),
  violationType: z.string().trim().min(1).max(64).optional(),
  integrityStatus: z.enum(['CLEAN', 'FLAGGED', 'DISQUALIFIED']).optional(),
});

interface AnalyticsFilters {
  days: 7 | 30 | 90;
  examId?: number;
  violationType?: string;
  integrityStatus?: 'CLEAN' | 'FLAGGED' | 'DISQUALIFIED';
}

interface ViolationDayPoint {
  date: string;
  count: number;
  violation_count: number;
  total_penalty: number;
  impacted_sessions: number;
}

interface ViolationsSummary {
  total: number;
  dailyAverage: number;
  peakDate: string;
  peakCount: number;
}

async function getViolationsOverTime(filters: AnalyticsFilters): Promise<{
  series: ViolationDayPoint[];
  summary: ViolationsSummary;
}> {
  const { days, examId, violationType, integrityStatus } = filters;
  const dateWindowRows = await queryRows<RowDataPacket[]>(
    "SELECT DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL ? - 1 DAY), '%Y-%m-%d') AS start_date",
    [days]
  );
  const startDateStr = dateWindowRows[0]?.start_date ?? '';
  const [startY, startM, startD] = startDateStr.split('-').map(Number);
  const dateList: string[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(Date.UTC(startY, startM - 1, startD + i));
    dateList.push(d.toISOString().slice(0, 10));
  }

  const conditions: string[] = ['pl.occurred_at >= DATE_SUB(CURDATE(), INTERVAL ? - 1 DAY)'];
  const params: (string | number)[] = [days];

  if (examId !== undefined) {
    conditions.push('es.exam_id = ?');
    params.push(examId);
  }
  if (violationType !== undefined) {
    conditions.push('vt.code = ?');
    params.push(violationType.toUpperCase());
  }
  if (integrityStatus !== undefined) {
    conditions.push('r.integrity_status = ?');
    params.push(integrityStatus);
  }

  const rawViolations = await queryRows<RowDataPacket[]>(
    `SELECT DATE(pl.occurred_at) AS date,
            COUNT(pl.id) AS violation_count,
            COALESCE(SUM(pl.penalty_applied), 0) AS total_penalty,
            COUNT(DISTINCT pl.session_id) AS impacted_sessions
       FROM Proctoring_Logs pl
       JOIN Exam_Sessions es ON es.id = pl.session_id
       JOIN Violation_Types vt ON vt.id = pl.violation_type_id
       LEFT JOIN Results r ON r.session_id = es.id
      WHERE ${conditions.join(' AND ')}
      GROUP BY DATE(pl.occurred_at)
      ORDER BY date ASC`,
    params
  );

  const rowMap = new Map<string, { count: number; total_penalty: number; impacted_sessions: number }>();
  for (const row of rawViolations) {
    const dStr =
      row.date instanceof Date
        ? row.date.toISOString().slice(0, 10)
        : String(row.date ?? '').slice(0, 10);
    rowMap.set(dStr, {
      count: Number(row.violation_count ?? 0),
      total_penalty: Number(row.total_penalty ?? 0),
      impacted_sessions: Number(row.impacted_sessions ?? 0),
    });
  }

  const series: ViolationDayPoint[] = dateList.map((dStr) => {
    const item = rowMap.get(dStr);
    const count = item ? item.count : 0;
    return {
      date: dStr,
      count,
      violation_count: count,
      total_penalty: item ? item.total_penalty : 0,
      impacted_sessions: item ? item.impacted_sessions : 0,
    };
  });

  const total = series.reduce((sum, item) => sum + item.count, 0);
  const dailyAverage = Number((total / days).toFixed(1));
  let peakDate = series[0]?.date ?? '';
  let peakCount = series[0]?.count ?? 0;
  for (const item of series) {
    if (item.count > peakCount) {
      peakCount = item.count;
      peakDate = item.date;
    }
  }

  const summary: ViolationsSummary = {
    total,
    dailyAverage,
    peakDate,
    peakCount,
  };

  return { series, summary };
}

// GET /api/analytics/dashboard — comprehensive admin overview & filtered telemetry intelligence
analyticsRouter.get('/dashboard', async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'private, max-age=15');
    const filters = daysQuerySchema.parse(req.query);
    const { days, examId, violationType, integrityStatus } = filters;

    // 1. Global KPI cards (used on Mission Overview /admin)
    const kpiRows = await queryRows<RowDataPacket[]>(
      `SELECT
         (SELECT COUNT(*) FROM Exams) AS total_exams,
         (SELECT COUNT(*) FROM Users WHERE role = 'STUDENT') AS total_students,
         (SELECT COUNT(*) FROM Exam_Sessions) AS total_sessions,
         (SELECT COUNT(*) FROM Exam_Sessions WHERE status = 'TERMINATED_CHEATING') AS terminated_sessions`
    );
    const kpi = kpiRows[0] || {};
    const totalSessions = Number(kpi.total_sessions ?? 0);
    const terminatedSessions = Number(kpi.terminated_sessions ?? 0);
    const cheatingRate = totalSessions > 0 ? Number(((terminatedSessions / totalSessions) * 100).toFixed(1)) : 0;

    // 2. Violations over time (continuous 7/30/90 day window with zero-fill)
    const { series: violationsOverTime, summary: violationsSummary } = await getViolationsOverTime(filters);

    // Shared log-level WHERE conditions for distribution & heatmap
    const logJoinConditions: string[] = ['pl.occurred_at >= DATE_SUB(CURDATE(), INTERVAL ? - 1 DAY)'];
    const logJoinParams: (string | number)[] = [days];
    if (examId !== undefined) {
      logJoinConditions.push('es.exam_id = ?');
      logJoinParams.push(examId);
    }
    if (integrityStatus !== undefined) {
      logJoinConditions.push('r.integrity_status = ?');
      logJoinParams.push(integrityStatus);
    }

    const distWhere = violationType !== undefined ? 'WHERE vt.code = ?' : '';
    const distParams: (string | number)[] = [...logJoinParams];
    if (violationType !== undefined) {
      distParams.push(violationType.toUpperCase());
    }

    // 3. Violation type distribution (donut) — filtered by days, examId, integrityStatus, violationType
    const violationDistribution = await queryRows<RowDataPacket[]>(
      `SELECT vt.code,
              vt.label,
              vt.severity,
              COUNT(filtered_logs.id) AS count,
              COALESCE(SUM(filtered_logs.penalty_applied), 0) AS total_penalty
         FROM Violation_Types vt
         LEFT JOIN (
           SELECT pl.id, pl.violation_type_id, pl.penalty_applied
             FROM Proctoring_Logs pl
             JOIN Exam_Sessions es ON es.id = pl.session_id
             LEFT JOIN Results r ON r.session_id = es.id
            WHERE ${logJoinConditions.join(' AND ')}
         ) AS filtered_logs ON filtered_logs.violation_type_id = vt.id
        ${distWhere}
        GROUP BY vt.id, vt.code, vt.label, vt.severity
        ORDER BY count DESC`,
      distParams
    );

    // Shared session-level WHERE conditions
    const sessionConditions: string[] = ['es.started_at >= DATE_SUB(CURDATE(), INTERVAL ? - 1 DAY)'];
    const sessionParams: (string | number)[] = [days];
    if (examId !== undefined) {
      sessionConditions.push('es.exam_id = ?');
      sessionParams.push(examId);
    }
    if (integrityStatus !== undefined) {
      sessionConditions.push('r.integrity_status = ?');
      sessionParams.push(integrityStatus);
    }
    if (violationType !== undefined) {
      sessionConditions.push(
        `EXISTS (
           SELECT 1
             FROM Proctoring_Logs pl_f
             JOIN Violation_Types vt_f ON vt_f.id = pl_f.violation_type_id
            WHERE pl_f.session_id = es.id
              AND vt_f.code = ?
              AND pl_f.occurred_at >= DATE_SUB(CURDATE(), INTERVAL ? - 1 DAY)
         )`
      );
      sessionParams.push(violationType.toUpperCase(), days);
    }

    // 4. Integrity status split per exam (stacked bars)
    const integritySplitWhere = examId !== undefined ? 'WHERE e.id = ?' : '';
    const integritySplitParams: (string | number)[] = [...sessionParams];
    if (examId !== undefined) {
      integritySplitParams.push(examId);
    }
    const integritySplit = await queryRows<RowDataPacket[]>(
      `SELECT e.id AS exam_id,
              e.title AS exam_title,
              CASE
                WHEN e.title LIKE '%:%' THEN TRIM(SUBSTRING_INDEX(e.title, ':', 1))
                ELSE CONCAT('EX-', e.id)
              END AS subject_code,
              COALESCE(SUM(CASE WHEN filtered_s.integrity_status = 'CLEAN' THEN 1 ELSE 0 END), 0) AS clean_count,
              COALESCE(SUM(CASE WHEN filtered_s.integrity_status = 'FLAGGED' THEN 1 ELSE 0 END), 0) AS flagged_count,
              COALESCE(SUM(CASE WHEN filtered_s.integrity_status = 'DISQUALIFIED' THEN 1 ELSE 0 END), 0) AS disqualified_count,
              COUNT(filtered_s.result_id) AS total_graded
         FROM Exams e
         LEFT JOIN (
           SELECT es.id AS session_id, es.exam_id, r.id AS result_id, r.integrity_status
             FROM Exam_Sessions es
             LEFT JOIN Results r ON r.session_id = es.id
            WHERE ${sessionConditions.join(' AND ')}
         ) AS filtered_s ON filtered_s.exam_id = e.id
        ${integritySplitWhere}
        GROUP BY e.id, e.title
        ORDER BY e.id ASC`,
      integritySplitParams
    );

    // 5. Trust score histogram distribution
    const trustHistogram = await queryRows<RowDataPacket[]>(
      `SELECT
         COALESCE(SUM(CASE WHEN es.trust_score BETWEEN 0 AND 49 THEN 1 ELSE 0 END), 0) AS bucket_0_49,
         COALESCE(SUM(CASE WHEN es.trust_score BETWEEN 50 AND 69 THEN 1 ELSE 0 END), 0) AS bucket_50_69,
         COALESCE(SUM(CASE WHEN es.trust_score BETWEEN 70 AND 84 THEN 1 ELSE 0 END), 0) AS bucket_70_84,
         COALESCE(SUM(CASE WHEN es.trust_score BETWEEN 85 AND 99 THEN 1 ELSE 0 END), 0) AS bucket_85_99,
         COALESCE(SUM(CASE WHEN es.trust_score = 100 THEN 1 ELSE 0 END), 0) AS bucket_100
       FROM Exam_Sessions es
       LEFT JOIN Results r ON r.session_id = es.id
      WHERE ${sessionConditions.join(' AND ')}`,
      sessionParams
    );

    // 6. Top 10 most-flagged sessions / students leaderboard (filtered)
    const leaderboardLogFilter = violationType !== undefined ? 'AND vt_l.code = ?' : '';
    const leaderboardParams: (string | number)[] = [days];
    if (violationType !== undefined) {
      leaderboardParams.push(violationType.toUpperCase());
    }
    leaderboardParams.push(...sessionParams);

    const leaderboard = await queryRows<RowDataPacket[]>(
      `SELECT es.id AS session_id,
              u.id AS student_id,
              u.full_name AS student_name,
              u.email AS student_email,
              e.id AS exam_id,
              e.title AS exam_title,
              es.trust_score,
              es.status,
              COALESCE(r.integrity_status, 'IN_PROGRESS') AS integrity_status,
              COUNT(pl_l.id) AS total_violations,
              COALESCE(SUM(CASE WHEN pl_l.proctor_review_status = 'PENDING' THEN 1 ELSE 0 END), 0) AS pending_violations,
              MAX(pl_l.occurred_at) AS last_violation_at
         FROM Exam_Sessions es
         JOIN Users u ON u.id = es.student_id
         JOIN Exams e ON e.id = es.exam_id
         LEFT JOIN Results r ON r.session_id = es.id
         LEFT JOIN Proctoring_Logs pl_l ON pl_l.session_id = es.id
           AND pl_l.occurred_at >= DATE_SUB(CURDATE(), INTERVAL ? - 1 DAY)
         LEFT JOIN Violation_Types vt_l ON vt_l.id = pl_l.violation_type_id
        WHERE ${sessionConditions.join(' AND ')} ${leaderboardLogFilter}
        GROUP BY es.id, u.id, u.full_name, u.email, e.id, e.title, es.trust_score, es.status, r.integrity_status
        HAVING total_violations > 0 OR es.trust_score < 100
        ORDER BY total_violations DESC, es.trust_score ASC
        LIMIT 10`,
      leaderboardParams
    );

    // 7. Most-flagged exams table (filtered)
    const mostFlaggedExams = await queryRows<RowDataPacket[]>(
      `SELECT e.id AS exam_id,
              e.title AS exam_title,
              CASE
                WHEN e.title LIKE '%:%' THEN TRIM(SUBSTRING_INDEX(e.title, ':', 1))
                ELSE CONCAT('EX-', e.id)
              END AS subject_code,
              COUNT(DISTINCT es.id) AS total_sessions,
              COUNT(pl_l.id) AS total_violations,
              COALESCE(SUM(CASE WHEN r.integrity_status IN ('FLAGGED', 'DISQUALIFIED') THEN 1 ELSE 0 END), 0) AS flagged_or_disqualified,
              ROUND(COALESCE(AVG(es.trust_score), 100), 1) AS avg_trust_score
         FROM Exams e
         JOIN Exam_Sessions es ON es.exam_id = e.id
         LEFT JOIN Results r ON r.session_id = es.id
         LEFT JOIN Proctoring_Logs pl_l ON pl_l.session_id = es.id
           AND pl_l.occurred_at >= DATE_SUB(CURDATE(), INTERVAL ? - 1 DAY)
         LEFT JOIN Violation_Types vt_l ON vt_l.id = pl_l.violation_type_id
        WHERE ${sessionConditions.join(' AND ')} ${leaderboardLogFilter}
        GROUP BY e.id, e.title
        ORDER BY total_violations DESC, avg_trust_score ASC
        LIMIT 10`,
      leaderboardParams
    );

    // 8. Filtered compact summary line
    const summaryRows = await queryRows<RowDataPacket[]>(
      `SELECT COUNT(DISTINCT es.id) AS filtered_sessions,
              COUNT(DISTINCT es.student_id) AS unique_students,
              ROUND(COALESCE(AVG(es.trust_score), 100), 1) AS avg_trust_score,
              COALESCE(SUM(CASE WHEN r.integrity_status IN ('FLAGGED', 'DISQUALIFIED') THEN 1 ELSE 0 END), 0) AS flagged_or_disqualified
         FROM Exam_Sessions es
         LEFT JOIN Results r ON r.session_id = es.id
        WHERE ${sessionConditions.join(' AND ')}`,
      sessionParams
    );
    const sumRow = summaryRows[0] || {};
    const filteredSummary = {
      days,
      totalViolations: violationsSummary.total,
      impactedSessions: Number(sumRow.filtered_sessions ?? 0),
      uniqueStudents: Number(sumRow.unique_students ?? 0),
      avgTrustScore: Number(sumRow.avg_trust_score ?? 100),
      flaggedOrDisqualifiedCount: Number(sumRow.flagged_or_disqualified ?? 0),
    };

    // 9. Heatmap (filtered)
    const heatmapConditions = [...logJoinConditions];
    const heatmapParams = [...logJoinParams];
    if (violationType !== undefined) {
      heatmapConditions.push('vt.code = ?');
      heatmapParams.push(violationType.toUpperCase());
    }
    const heatmap = await queryRows<RowDataPacket[]>(
      `SELECT HOUR(pl.occurred_at) AS hour_of_day,
              vt.code AS violation_code,
              vt.label AS violation_label,
              vt.severity,
              COUNT(*) AS violation_count,
              COALESCE(SUM(pl.penalty_applied), 0) AS total_penalty_points
         FROM Proctoring_Logs pl
         JOIN Exam_Sessions es ON es.id = pl.session_id
         JOIN Violation_Types vt ON vt.id = pl.violation_type_id
         LEFT JOIN Results r ON r.session_id = es.id
        WHERE ${heatmapConditions.join(' AND ')}
        GROUP BY HOUR(pl.occurred_at), vt.code, vt.label, vt.severity
        ORDER BY hour_of_day ASC, violation_count DESC`,
      heatmapParams
    );

    sendSuccess(res, {
      kpis: {
        totalExams: Number(kpi.total_exams ?? 0),
        totalStudents: Number(kpi.total_students ?? 0),
        totalSessions,
        terminatedSessions,
        cheatingRate,
      },
      filteredSummary,
      violationsOverTime,
      violationsSummary,
      summary: violationsSummary,
      violationDistribution,
      integritySplit,
      trustHistogram: trustHistogram[0] || {},
      leaderboard,
      mostFlaggedExams,
      heatmap,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/analytics/violations-over-time — 7/30/90 day window continuous violations telemetry
analyticsRouter.get('/violations-over-time', async (req, res, next) => {
  try {
    const filters = daysQuerySchema.parse(req.query);
    const { series, summary } = await getViolationsOverTime(filters);
    sendSuccess(res, {
      days: filters.days,
      violationsOverTime: series,
      series,
      summary,
      total: summary.total,
      dailyAverage: summary.dailyAverage,
      peakDate: summary.peakDate,
      peakCount: summary.peakCount,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/analytics/overview — queries vw_ExamAnalytics
analyticsRouter.get('/overview', async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'private, max-age=15');
    const exams = await queryRows<RowDataPacket[]>(
      'SELECT * FROM vw_ExamAnalytics ORDER BY exam_id ASC'
    );

    const summary = exams.reduce(
      (acc, row) => ({
        totalExams: acc.totalExams + 1,
        totalSessions: acc.totalSessions + Number(row.total_sessions ?? 0),
        activeSessions: acc.activeSessions + Number(row.in_progress_sessions ?? 0),
        terminatedSessions: acc.terminatedSessions + Number(row.terminated_sessions ?? 0),
        totalViolations: acc.totalViolations + Number(row.total_violations ?? 0),
      }),
      {
        totalExams: 0,
        totalSessions: 0,
        activeSessions: 0,
        terminatedSessions: 0,
        totalViolations: 0,
      }
    );

    // QA Fix (Sub-Phase 11.3): Spread summary properties at top-level while maintaining summary sub-object
    sendSuccess(res, { ...summary, summary, exams });
  } catch (err) {
    next(err);
  }
});

// GET /api/analytics/heatmap — queries Proctoring_Logs with optional filters (?days=7|30|90|all, examId, violationType, integrityStatus)
const heatmapQuerySchema = z.object({
  days: z.enum(['7', '30', '90', 'all']).optional(),
  examId: z.coerce.number().int().positive().optional(),
  violationType: z.string().trim().min(1).max(64).optional(),
  integrityStatus: z.enum(['CLEAN', 'FLAGGED', 'DISQUALIFIED']).optional(),
});

analyticsRouter.get('/heatmap', async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'private, max-age=15');
    const { days, examId, violationType, integrityStatus } = heatmapQuerySchema.parse(req.query);
    const hasCustomFilters = examId !== undefined || violationType !== undefined || integrityStatus !== undefined;

    let rows: RowDataPacket[];
    if (days === '7' || days === '30' || days === '90' || hasCustomFilters) {
      const conditions: string[] = [];
      const params: (string | number)[] = [];
      if (days === '7' || days === '30' || days === '90') {
        conditions.push('pl.occurred_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)');
        params.push(Number(days) - 1);
      }
      if (examId !== undefined) {
        conditions.push('es.exam_id = ?');
        params.push(examId);
      }
      if (violationType !== undefined) {
        conditions.push('vt.code = ?');
        params.push(violationType.toUpperCase());
      }
      if (integrityStatus !== undefined) {
        conditions.push('r.integrity_status = ?');
        params.push(integrityStatus);
      }
      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      rows = await queryRows<RowDataPacket[]>(
        `SELECT
           HOUR(pl.occurred_at) AS hour_of_day,
           vt.code AS violation_code,
           vt.label AS violation_label,
           vt.severity,
           COUNT(*) AS violation_count,
           COALESCE(SUM(pl.penalty_applied), 0) AS total_penalty_points
         FROM Proctoring_Logs pl
         JOIN Exam_Sessions es ON es.id = pl.session_id
         JOIN Violation_Types vt ON vt.id = pl.violation_type_id
         LEFT JOIN Results r ON r.session_id = es.id
        ${whereClause}
        GROUP BY HOUR(pl.occurred_at), vt.code, vt.label, vt.severity
        ORDER BY hour_of_day ASC, violation_count DESC`,
        params
      );
    } else {
      rows = await queryRows<RowDataPacket[]>('SELECT * FROM vw_ViolationHeatmap');
    }
    sendSuccess(res, rows);
  } catch (err) {
    next(err);
  }
});

