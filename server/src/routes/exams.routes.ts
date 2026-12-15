import { randomBytes } from 'node:crypto';
import { Router, type Request } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { executeSql, queryRows, withConnection } from '../config/db.js';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { emitSessionUpdate } from '../realtime/index.js';
import {
  calculateExamPermutations,
  generateUniquePaperForExam,
} from '../services/paperGenerator.js';
import type { ExamRow, ExamSessionRow, QuestionRow } from '../types/api.js';
import { AppError } from '../utils/errors.js';
import { sendError, sendSuccess } from '../utils/response.js';
import { enforceLazyTimeouts } from '../services/timeoutService.js';
import {
  behaviorThresholdsSchema,
  resolveBehaviorThresholds,
} from '../config/strictProctoringPresets.js';
import { notifyProctorsAndAdmins } from '../services/notificationService.js';

export const examsRouter = Router();

const examIdParamSchema = z.object({
  examId: z.coerce.number().int().positive(),
});

const questionIdParamSchema = z.object({
  examId: z.coerce.number().int().positive(),
  questionId: z.coerce.number().int().positive(),
});

const questionInputSchema = z
  .object({
    questionText: z.string().trim().min(1, 'Question prompt is required').max(4000),
    optionA: z.string().trim().min(1, 'Option A is required').max(500),
    optionB: z.string().trim().min(1, 'Option B is required').max(500),
    optionC: z.string().trim().max(500).optional().default('N/A'),
    optionD: z.string().trim().max(500).optional().default('N/A'),
    correctOption: z.enum(['A', 'B', 'C', 'D'], {
      errorMap: () => ({ message: 'Correct option must be A, B, C, or D' }),
    }),
    marks: z.coerce.number().positive('Marks must be greater than 0').max(1000).default(1),
    negativeMarks: z.coerce.number().min(0).max(1000).optional().default(0),
    orderIndex: z.coerce.number().int().positive().optional(),
  })
  .superRefine((q, ctx) => {
    if (q.correctOption === 'C' && (!q.optionC || q.optionC.trim() === '' || q.optionC === 'N/A')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Correct option C points to an empty option',
        path: ['correctOption'],
      });
    }
    if (q.correctOption === 'D' && (!q.optionD || q.optionD.trim() === '' || q.optionD === 'N/A')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Correct option D points to an empty option',
        path: ['correctOption'],
      });
    }
  });

const createQuestionSchema = questionInputSchema;

const updateQuestionSchema = z
  .object({
    questionText: z.string().trim().min(1, 'Question prompt is required').max(4000).optional(),
    optionA: z.string().trim().min(1, 'Option A is required').max(500).optional(),
    optionB: z.string().trim().min(1, 'Option B is required').max(500).optional(),
    optionC: z.string().trim().max(500).optional(),
    optionD: z.string().trim().max(500).optional(),
    correctOption: z.enum(['A', 'B', 'C', 'D']).optional(),
    marks: z.coerce.number().positive('Marks must be greater than 0').max(1000).optional(),
    negativeMarks: z.coerce.number().min(0).max(1000).optional(),
    orderIndex: z.coerce.number().int().positive().optional(),
  })
  .superRefine((q, ctx) => {
    if (q.correctOption === 'C' && q.optionC !== undefined && (q.optionC.trim() === '' || q.optionC === 'N/A')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Correct option C points to an empty option',
        path: ['correctOption'],
      });
    }
    if (q.correctOption === 'D' && q.optionD !== undefined && (q.optionD.trim() === '' || q.optionD === 'N/A')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Correct option D points to an empty option',
        path: ['correctOption'],
      });
    }
  });

const createExamSchema = z
  .object({
    title: z.string().trim().min(1, 'Title is required').max(200),
    description: z.string().trim().max(2000).optional().nullable(),
    durationMinutes: z.coerce.number().int().min(1, 'Duration must be between 1 and 600 minutes').max(600, 'Duration must be between 1 and 600 minutes').default(60),
    minTrustScore: z.coerce.number().int().min(0, 'Minimum trust score must be between 0 and 100').max(100, 'Minimum trust score must be between 0 and 100').default(50),
    maxExtensionMins: z.coerce.number().int().min(0, 'Max extra time must be between 0 and 120 minutes').max(120, 'Max extra time must be between 0 and 120 minutes').default(30),
    startWindow: z.string().optional(),
    endWindow: z.string().optional(),
    isPublished: z.boolean().default(false),
    shuffleQuestions: z.boolean().default(true),
    shuffleOptions: z.boolean().default(true),
    recordVideo: z.boolean().default(true),
    recordAudio: z.boolean().default(false),
    strictBehaviorEnabled: z.boolean().default(true),
    strictnessPreset: z.enum(['STANDARD', 'STRICT', 'VERY_STRICT', 'CUSTOM']).default('STRICT'),
    behaviorWarningBudget: z.coerce.number().int().min(1, 'Warning budget must be at least 1').max(100).nullable().optional(),
    behaviorThresholds: behaviorThresholdsSchema.optional().nullable(),
    lipMovementMode: z.enum(['LIP_ONLY', 'LIP_AND_AUDIO']).default('LIP_ONLY'),
    liveGuidanceEnabled: z.boolean().default(true),
    questions: z.array(questionInputSchema).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.isPublished) {
      if (!data.description || data.description.trim().length < 20) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Syllabus & instructions are required and must be at least 20 characters',
          path: ['description'],
        });
      }
      if (!data.startWindow) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Start window is required',
          path: ['startWindow'],
        });
      }
      if (!data.endWindow) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'End window is required',
          path: ['endWindow'],
        });
      }
      if (data.startWindow && data.endWindow) {
        const start = new Date(data.startWindow).getTime();
        const end = new Date(data.endWindow).getTime();
        if (Number.isNaN(start)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Invalid start window date format',
            path: ['startWindow'],
          });
        }
        if (Number.isNaN(end)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Invalid end window date format',
            path: ['endWindow'],
          });
        }
        if (!Number.isNaN(start) && !Number.isNaN(end)) {
          if (end <= start) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'End window must be after start window',
              path: ['endWindow'],
            });
          } else {
            const windowMinutes = (end - start) / (60 * 1000);
            if (windowMinutes < data.durationMinutes) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `Window duration (${Math.round(windowMinutes)} mins) must be at least equal to exam duration (${data.durationMinutes} mins)`,
                path: ['endWindow'],
              });
            }
          }
        }
      }
      if (!data.questions || data.questions.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'At least 1 question is required to publish an exam',
          path: ['questions'],
        });
      }
    }
  });

const updateExamSchema = z
  .object({
    title: z.string().trim().min(1, 'Title cannot be empty').max(200).optional(),
    description: z.string().trim().max(2000).optional().nullable(),
    durationMinutes: z.coerce.number().int().min(1, 'Duration must be between 1 and 600 minutes').max(600, 'Duration must be between 1 and 600 minutes').optional(),
    minTrustScore: z.coerce.number().int().min(0, 'Minimum trust score must be between 0 and 100').max(100, 'Minimum trust score must be between 0 and 100').optional(),
    maxExtensionMins: z.coerce.number().int().min(0, 'Max extra time must be between 0 and 120 minutes').max(120, 'Max extra time must be between 0 and 120 minutes').optional(),
    startWindow: z.string().optional(),
    endWindow: z.string().optional(),
    isPublished: z.boolean().optional(),
    shuffleQuestions: z.boolean().optional(),
    shuffleOptions: z.boolean().optional(),
    recordVideo: z.boolean().optional(),
    recordAudio: z.boolean().optional(),
    strictBehaviorEnabled: z.boolean().optional(),
    strictnessPreset: z.enum(['STANDARD', 'STRICT', 'VERY_STRICT', 'CUSTOM']).optional(),
    behaviorWarningBudget: z.coerce.number().int().min(1, 'Warning budget must be at least 1').max(100).nullable().optional(),
    behaviorThresholds: behaviorThresholdsSchema.optional().nullable(),
    lipMovementMode: z.enum(['LIP_ONLY', 'LIP_AND_AUDIO']).optional(),
    liveGuidanceEnabled: z.boolean().optional(),
    questions: z.array(questionInputSchema).optional(),
  });

const startExamBodySchema = z
  .object({
    deviceFingerprint: z.string().trim().min(1).max(255).optional(),
    sessionToken: z.string().trim().min(1).max(128).optional(),
  })
  .optional()
  .default({});

function toMysqlDateTime(input: string): string {
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) {
    throw new AppError(400, 'INVALID_DATETIME', `Invalid datetime format: ${input}`);
  }
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

export function extractClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket.remoteAddress || '0.0.0.0').slice(0, 64);
}

export async function startOrResumeExamSession(params: {
  examId: number;
  studentId: number;
  studentName: string;
  ipAddress: string;
  deviceFingerprint: string;
  sessionToken?: string;
}): Promise<{ session: ExamSessionRow; created: boolean }> {
  return withConnection(async (conn) => {
    await conn.beginTransaction();
    try {
      const [examRows] = await conn.execute<ExamRow[]>(
        `SELECT id, title, duration_minutes, min_trust_score, max_extension_mins,
                shuffle_questions, shuffle_options, record_video, record_audio,
                strict_behavior_enabled, strictness_preset, behavior_warning_budget,
                behavior_thresholds_json, lip_movement_mode, live_guidance_enabled,
                start_window, end_window,
                is_published, (NOW() BETWEEN start_window AND end_window) AS window_open
           FROM Exams
          WHERE id = ?
          LIMIT 1`,
        [params.examId]
      );
      const exam = examRows[0] as (ExamRow & { window_open: number }) | undefined;
      if (!exam) {
        throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
      }
      if (!exam.is_published) {
        throw new AppError(403, 'EXAM_UNPUBLISHED', 'This exam is not published.');
      }

      const [existingRows] = await conn.execute<ExamSessionRow[]>(
        `SELECT es.*, e.title AS exam_title, e.duration_minutes, e.min_trust_score,
                GREATEST(0, TIMESTAMPDIFF(SECOND, NOW(), es.server_deadline)) AS seconds_remaining
           FROM Exam_Sessions es
           JOIN Exams e ON e.id = es.exam_id
          WHERE es.exam_id = ? AND es.student_id = ?
          FOR UPDATE`,
        [params.examId, params.studentId]
      );

      const existing = existingRows[0];
      if (existing) {
        if (existing.status !== 'IN_PROGRESS') {
          throw new AppError(
            409,
            'SESSION_ALREADY_CLOSED',
            `Exam session already ended with status ${existing.status}.`
          );
        }

        const storedToken = existing.session_token ?? '';
        const storedFingerprint = existing.device_fingerprint ?? '';

        // QA Fix (Sub-Phase 11.3): Prevent cross-device hijack; allow same-device resume
        if (
          params.deviceFingerprint &&
          storedFingerprint &&
          params.deviceFingerprint !== storedFingerprint
        ) {
          throw new AppError(
            409,
            'SESSION_CONFLICT',
            'Active exam session already exists with a mismatched device_fingerprint.'
          );
        }

        if (
          params.sessionToken &&
          storedToken &&
          params.sessionToken !== storedToken
        ) {
          throw new AppError(
            409,
            'SESSION_CONFLICT',
            'Active exam session already exists with a mismatched session_token.'
          );
        }

        await conn.commit();
        return { session: existing, created: false };
      }

      if (!exam.window_open) {
        throw new AppError(
          409,
          'EXAM_WINDOW_CLOSED',
          'Current server time is outside the exam start_window and end_window.'
        );
      }

      // Generate cryptographically unique paper permutation for this candidate
      const generatedPaper = await generateUniquePaperForExam(
        conn,
        params.examId,
        Boolean(exam.shuffle_questions !== undefined ? exam.shuffle_questions : true),
        Boolean(exam.shuffle_options !== undefined ? exam.shuffle_options : true)
      );

      const [accRows] = await conn.execute<(RowDataPacket & { mode: 'STANDARD' | 'ADVISORY_ONLY'; reason: string })[]>(
        'SELECT mode, reason FROM Exam_Accommodations WHERE exam_id = ? AND student_id = ? LIMIT 1',
        [params.examId, params.studentId]
      );
      const accommodationMode = accRows[0]?.mode ?? 'NONE';
      const accommodationReason = accRows[0]?.reason ?? null;
      const strictEnabled = exam.strict_behavior_enabled !== false && exam.strict_behavior_enabled !== 0;

      // Compute immutable behavior warning budget at session start
      const maxBehaviorWarnings =
        !strictEnabled || accommodationMode === 'ADVISORY_ONLY'
          ? null
          : exam.behavior_warning_budget !== null && exam.behavior_warning_budget !== undefined
            ? Math.max(1, Number(exam.behavior_warning_budget))
            : Math.max(1, Math.floor(generatedPaper.question_order.length / 5));

      // QA Fix (Sub-Phase 11.3): Retain client-provided session token if supplied, else generate random token
      const newToken = params.sessionToken || randomBytes(32).toString('hex');
      const [insertRes] = await conn.execute<ResultSetHeader>(
        `INSERT INTO Exam_Sessions
           (exam_id, student_id, trust_score, status, max_behavior_warnings, accommodation_mode, accommodation_reason,
            started_at, server_deadline, last_heartbeat_at,
            ip_address, device_fingerprint, session_token,
            paper_code, question_order, option_maps, paper_hash)
         VALUES
           (?, ?, 100, 'IN_PROGRESS', ?, ?, ?, NOW(),
            LEAST(?, DATE_ADD(NOW(), INTERVAL ? MINUTE)),
            NOW(), ?, ?, ?,
            ?, ?, ?, ?)`,
        [
          params.examId,
          params.studentId,
          maxBehaviorWarnings,
          accommodationMode,
          accommodationReason,
          exam.end_window,
          exam.duration_minutes,
          params.ipAddress,
          params.deviceFingerprint,
          newToken,
          generatedPaper.paper_code,
          JSON.stringify(generatedPaper.question_order),
          JSON.stringify(generatedPaper.option_maps),
          generatedPaper.paper_hash,
        ]
      );

      const [createdRows] = await conn.execute<ExamSessionRow[]>(
        `SELECT es.*, e.title AS exam_title, e.duration_minutes, e.min_trust_score, e.max_extension_mins,
                e.strict_behavior_enabled, e.strictness_preset, e.behavior_thresholds_json,
                e.lip_movement_mode, e.live_guidance_enabled,
                GREATEST(0, TIMESTAMPDIFF(SECOND, NOW(), es.server_deadline)) AS seconds_remaining
           FROM Exam_Sessions es
           JOIN Exams e ON e.id = es.exam_id
          WHERE es.id = ?
          LIMIT 1`,
        [insertRes.insertId]
      );
      if (createdRows[0]) {
        const effPreset =
          accommodationMode === 'STANDARD'
            ? 'STANDARD'
            : ((createdRows[0].strictness_preset as 'STANDARD' | 'STRICT' | 'VERY_STRICT' | 'CUSTOM') ?? 'STRICT');
        (createdRows[0] as Record<string, unknown>).behavior_thresholds = resolveBehaviorThresholds(
          effPreset,
          accommodationMode === 'STANDARD' ? null : createdRows[0].behavior_thresholds_json
        );
      }

      await conn.commit();
      return { session: createdRows[0], created: true };
    } catch (err) {
      await conn.rollback();
      throw err;
    }
  });
}

// GET /api/exams/available (STUDENT — must be defined BEFORE /:examId)
examsRouter.get(
  '/available',
  requireAuth,
  requireRole('STUDENT'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      await enforceLazyTimeouts({ studentId: req.user!.sub });
      const rows = await queryRows<RowDataPacket[]>(
        `SELECT
           e.id, e.title, e.description, e.duration_minutes, e.min_trust_score, e.max_extension_mins,
           e.shuffle_questions, e.shuffle_options, e.record_video, e.record_audio,
           e.strict_behavior_enabled, e.strictness_preset, e.behavior_warning_budget,
           e.lip_movement_mode, e.live_guidance_enabled,
           e.start_window, e.end_window, e.is_published,
           (SELECT COUNT(*) FROM Questions q WHERE q.exam_id = e.id) AS question_count,
           (SELECT COALESCE(SUM(q.marks), 0) FROM Questions q WHERE q.exam_id = e.id) AS total_marks,
           es.id AS session_id,
           es.status AS session_status,
           es.trust_score AS session_trust_score,
           es.server_deadline AS session_deadline,
           ea.mode AS accommodation_mode,
           ea.reason AS accommodation_reason,
           (NOW() BETWEEN e.start_window AND e.end_window) AS is_window_open
         FROM Exams e
         LEFT JOIN Exam_Sessions es
           ON es.exam_id = e.id AND es.student_id = ?
         LEFT JOIN Exam_Accommodations ea
           ON ea.exam_id = e.id AND ea.student_id = ?
         WHERE e.is_published = TRUE
         ORDER BY e.start_window ASC, e.id DESC`,
        [req.user!.sub, req.user!.sub]
      );
      sendSuccess(res, rows);
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/exams
examsRouter.get('/', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.user!;
    if (user.role === 'STUDENT') {
      await enforceLazyTimeouts({ studentId: user.sub });
      const rows = await queryRows<RowDataPacket[]>(
        `SELECT
           e.id, e.title, e.description, e.duration_minutes, e.min_trust_score, e.max_extension_mins,
           e.shuffle_questions, e.shuffle_options, e.record_video, e.record_audio,
           e.start_window, e.end_window, e.is_published,
           (SELECT COUNT(*) FROM Questions q WHERE q.exam_id = e.id) AS question_count,
           (SELECT COALESCE(SUM(q.marks), 0) FROM Questions q WHERE q.exam_id = e.id) AS total_marks,
           es.id AS session_id,
           es.status AS session_status,
           es.trust_score AS session_trust_score,
           es.server_deadline AS session_deadline,
           (NOW() BETWEEN e.start_window AND e.end_window) AS is_window_open
         FROM Exams e
         LEFT JOIN Exam_Sessions es
           ON es.exam_id = e.id AND es.student_id = ?
         WHERE e.is_published = TRUE
         ORDER BY e.start_window ASC, e.id DESC`,
        [user.sub]
      );
      sendSuccess(res, rows);
      return;
    }

    const rows = await queryRows<RowDataPacket[]>(
      `SELECT
         e.id, e.title, e.description, e.duration_minutes, e.min_trust_score, e.max_extension_mins,
         e.shuffle_questions, e.shuffle_options, e.record_video, e.record_audio,
         e.start_window, e.end_window, e.is_published, e.created_by, e.created_at,
         (NOW() BETWEEN e.start_window AND e.end_window) AS is_window_open,
         u.full_name AS creator_name,
         (SELECT COUNT(*) FROM Questions q WHERE q.exam_id = e.id) AS question_count,
         (SELECT COALESCE(SUM(q.marks), 0) FROM Questions q WHERE q.exam_id = e.id) AS total_marks,
         (SELECT COUNT(*) FROM Exam_Sessions es WHERE es.exam_id = e.id) AS total_sessions,
         (SELECT COUNT(*) FROM Exam_Sessions es WHERE es.exam_id = e.id AND es.status = 'IN_PROGRESS') AS active_sessions
       FROM Exams e
       JOIN Users u ON u.id = e.created_by
       ORDER BY e.created_at DESC`
    );
    sendSuccess(res, rows);
  } catch (err) {
    next(err);
  }
});

// GET /api/exams/:examId
examsRouter.get(
  '/:examId',
  requireAuth,
  validate({ params: examIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { examId } = req.params as unknown as z.infer<typeof examIdParamSchema>;
      const exams = await queryRows<ExamRow[]>(
        `SELECT id, title, description, duration_minutes, min_trust_score, max_extension_mins,
                shuffle_questions, shuffle_options, record_video, record_audio,
                start_window, end_window, is_published, created_by, created_at
           FROM Exams
          WHERE id = ?
          LIMIT 1`,
        [examId]
      );
      const exam = exams[0];
      if (!exam) {
        throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
      }

      if (req.user!.role === 'STUDENT') {
        if (!exam.is_published) {
          throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
        }
        sendSuccess(res, { exam });
        return;
      }

      const questions = await queryRows<QuestionRow[]>(
        `SELECT id, exam_id, question_text, option_a, option_b, option_c, option_d,
                correct_option, marks, order_index
           FROM Questions
          WHERE exam_id = ?
          ORDER BY order_index ASC, id ASC`,
        [examId]
      );

      const creatorRows = await queryRows<RowDataPacket[]>(
        'SELECT id, full_name, email FROM Users WHERE id = ? LIMIT 1',
        [exam.created_by]
      );
      const creator = creatorRows[0] || {
        id: exam.created_by,
        full_name: 'Administrator',
        email: 'admin@proctoriq.io',
      };

      const statsRows = await queryRows<RowDataPacket[]>(
        `SELECT
           COUNT(*) AS total_sessions,
           SUM(CASE WHEN status = 'IN_PROGRESS' THEN 1 ELSE 0 END) AS in_progress_sessions,
           SUM(CASE WHEN status = 'SUBMITTED' THEN 1 ELSE 0 END) AS completed_sessions,
           SUM(CASE WHEN status = 'TERMINATED_CHEATING' THEN 1 ELSE 0 END) AS disqualified_sessions,
           SUM(CASE WHEN status = 'TIMED_OUT' THEN 1 ELSE 0 END) AS timed_out_sessions
         FROM Exam_Sessions
         WHERE exam_id = ?`,
        [examId]
      );

      const stats = {
        totalSessions: Number(statsRows[0]?.total_sessions ?? 0),
        inProgressSessions: Number(statsRows[0]?.in_progress_sessions ?? 0),
        completedSessions: Number(statsRows[0]?.completed_sessions ?? 0),
        disqualifiedSessions: Number(statsRows[0]?.disqualified_sessions ?? 0),
        timedOutSessions: Number(statsRows[0]?.timed_out_sessions ?? 0),
        questionCount: questions.length,
        totalMarks: questions.reduce((sum, q) => sum + Number(q.marks || 0), 0),
      };

      const permutationNotice = calculateExamPermutations(
        questions.length,
        Boolean(exam.shuffle_questions !== undefined ? exam.shuffle_questions : true),
        Boolean(exam.shuffle_options !== undefined ? exam.shuffle_options : true)
      );

      sendSuccess(res, {
        exam: {
          ...exam,
          permutationNotice,
          unique_permutations: permutationNotice.maxUniquePapers,
        },
        creator,
        stats,
        questions,
      });
    } catch (err) {
      next(err);
    }
  }
);

const examAttemptsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(120).optional(),
  status: z
    .enum(['ALL', 'IN_PROGRESS', 'SUBMITTED', 'TIMED_OUT', 'TERMINATED_CHEATING'])
    .default('ALL'),
  integrity: z.enum(['ALL', 'CLEAN', 'FLAGGED', 'DISQUALIFIED']).default('ALL'),
  sort: z
    .enum(['recent', 'score_desc', 'score_asc', 'trust_desc', 'trust_asc', 'ended_desc'])
    .default('recent'),
});

// GET /api/exams/:id/attempts — paginated, sorted, filtered attempts & summary totals (ADMIN & PROCTOR)
examsRouter.get(
  '/:examId/attempts',
  requireAuth,
  requireRole('ADMIN', 'PROCTOR'),
  validate({ params: examIdParamSchema, query: examAttemptsQuerySchema }),
  async (req, res, next) => {
    try {
      const { examId } = req.params as unknown as z.infer<typeof examIdParamSchema>;
      const { page, pageSize, search, status, integrity, sort } = req.query as unknown as z.infer<
        typeof examAttemptsQuerySchema
      >;

      const examRows = await queryRows<ExamRow[]>(
        `SELECT id, min_trust_score FROM Exams WHERE id = ? LIMIT 1`,
        [examId]
      );
      const exam = examRows[0];
      if (!exam) {
        throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
      }

      const metaRows = await queryRows<RowDataPacket[]>(
        `SELECT COUNT(*) AS question_count, COALESCE(SUM(marks), 0) AS total_marks
           FROM Questions
          WHERE exam_id = ?`,
        [examId]
      );
      const questionCount = Number(metaRows[0]?.question_count ?? 0);
      const examTotalMarks = Number(metaRows[0]?.total_marks ?? 0);

      // Summary totals computed in SQL from all attempts of this exam (matches Session Telemetry)
      const summaryRows = await queryRows<RowDataPacket[]>(
        `SELECT
           COUNT(*) AS attempted,
           SUM(CASE WHEN es.status = 'SUBMITTED' THEN 1 ELSE 0 END) AS completed,
           SUM(CASE WHEN es.status = 'IN_PROGRESS' THEN 1 ELSE 0 END) AS in_progress,
           SUM(CASE WHEN es.status = 'TERMINATED_CHEATING' THEN 1 ELSE 0 END) AS disqualified,
           SUM(CASE WHEN es.status = 'TIMED_OUT' THEN 1 ELSE 0 END) AS timed_out,
           ROUND(AVG(r.percentage), 1) AS average_score,
           ROUND(AVG(es.trust_score), 1) AS average_trust,
           MAX(r.percentage) AS highest_score,
           MIN(r.percentage) AS lowest_score
         FROM Exam_Sessions es
         LEFT JOIN Results r ON r.session_id = es.id
         WHERE es.exam_id = ?`,
        [examId]
      );
      const sumRow = summaryRows[0] || {};
      const summary = {
        attempted: Number(sumRow.attempted ?? 0),
        completed: Number(sumRow.completed ?? 0),
        inProgress: Number(sumRow.in_progress ?? 0),
        disqualified: Number(sumRow.disqualified ?? 0),
        timedOut: Number(sumRow.timed_out ?? 0),
        averageScore: sumRow.average_score !== null && sumRow.average_score !== undefined ? Number(sumRow.average_score) : null,
        averageTrust: sumRow.average_trust !== null && sumRow.average_trust !== undefined ? Number(sumRow.average_trust) : null,
        highestScore: sumRow.highest_score !== null && sumRow.highest_score !== undefined ? Number(sumRow.highest_score) : null,
        lowestScore: sumRow.lowest_score !== null && sumRow.lowest_score !== undefined ? Number(sumRow.lowest_score) : null,
      };

      const whereClauses: string[] = ['es.exam_id = ?'];
      const params: (string | number)[] = [examId];

      if (status && status !== 'ALL') {
        whereClauses.push('es.status = ?');
        params.push(status);
      }
      if (integrity && integrity !== 'ALL') {
        whereClauses.push('r.integrity_status = ?');
        params.push(integrity);
      }
      if (search && search.trim().length > 0) {
        const pattern = `%${search.trim()}%`;
        whereClauses.push('(u.full_name LIKE ? OR u.email LIKE ? OR es.paper_code LIKE ?)');
        params.push(pattern, pattern, pattern);
      }

      const whereSql = whereClauses.join(' AND ');

      const countRows = await queryRows<RowDataPacket[]>(
        `SELECT COUNT(*) AS total
           FROM Exam_Sessions es
           JOIN Users u ON u.id = es.student_id
           LEFT JOIN Results r ON r.session_id = es.id
          WHERE ${whereSql}`,
        params
      );
      const total = Number(countRows[0]?.total ?? 0);
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const offset = (page - 1) * pageSize;

      let orderSql = 'es.started_at DESC, es.id DESC';
      switch (sort) {
        case 'score_desc':
          orderSql = 'COALESCE(r.percentage, -1) DESC, es.id DESC';
          break;
        case 'score_asc':
          orderSql = 'COALESCE(r.percentage, 999) ASC, es.id DESC';
          break;
        case 'trust_desc':
          orderSql = 'es.trust_score DESC, es.id DESC';
          break;
        case 'trust_asc':
          orderSql = 'es.trust_score ASC, es.id DESC';
          break;
        case 'ended_desc':
          orderSql = 'COALESCE(es.ended_at, es.started_at) DESC, es.id DESC';
          break;
      }

      const rows = await queryRows<RowDataPacket[]>(
        `SELECT
           es.id AS session_id,
           es.student_id,
           u.full_name AS student_name,
           u.email AS student_email,
           es.paper_code,
           es.status,
           es.started_at,
           es.ended_at,
           es.trust_score,
           e.min_trust_score,
           es.warning_count,
           es.extra_minutes_granted,
           r.raw_score,
           r.total_marks,
           r.percentage,
           r.integrity_status,
           COALESCE(pl_agg.violation_count, 0) AS violation_count,
           COALESCE(resp_agg.correct_count, 0) AS correct_count,
           COALESCE(resp_agg.wrong_count, 0) AS wrong_count,
           COALESCE(rec_agg.rec_count, 0) AS rec_count
         FROM Exam_Sessions es
         JOIN Exams e ON e.id = es.exam_id
         JOIN Users u ON u.id = es.student_id
         LEFT JOIN Results r ON r.session_id = es.id
         LEFT JOIN (
           SELECT session_id, COUNT(*) AS violation_count
             FROM Proctoring_Logs
            GROUP BY session_id
         ) pl_agg ON pl_agg.session_id = es.id
         LEFT JOIN (
           SELECT sr.session_id,
                  SUM(CASE WHEN sr.selected_option = q.correct_option THEN 1 ELSE 0 END) AS correct_count,
                  SUM(CASE WHEN sr.selected_option IS NOT NULL AND sr.selected_option <> q.correct_option THEN 1 ELSE 0 END) AS wrong_count
             FROM Student_Responses sr
             JOIN Questions q ON q.id = sr.question_id
            GROUP BY sr.session_id
         ) resp_agg ON resp_agg.session_id = es.id
         LEFT JOIN (
           SELECT session_id, COUNT(*) AS rec_count
             FROM Exam_Recordings
            WHERE status IN ('READY', 'UPLOADING', 'COMPLETED')
            GROUP BY session_id
         ) rec_agg ON rec_agg.session_id = es.id
        WHERE ${whereSql}
        ORDER BY ${orderSql}
        LIMIT ${Number(pageSize)} OFFSET ${Number(offset)}`,
        params
      );

      const attempts = rows.map((row) => {
        const correct = Number(row.correct_count ?? 0);
        const wrong = Number(row.wrong_count ?? 0);
        const unanswered = Math.max(0, questionCount - (correct + wrong));
        return {
          sessionId: Number(row.session_id),
          studentId: Number(row.student_id),
          studentName: String(row.student_name),
          studentEmail: String(row.student_email),
          paperCode: row.paper_code ? String(row.paper_code) : null,
          status: row.status,
          startedAt: row.started_at,
          endedAt: row.ended_at ?? null,
          score: row.raw_score !== null && row.raw_score !== undefined ? Number(row.raw_score) : null,
          totalMarks:
            row.total_marks !== null && row.total_marks !== undefined
              ? Number(row.total_marks)
              : examTotalMarks,
          percent: row.percentage !== null && row.percentage !== undefined ? Number(row.percentage) : null,
          correct,
          wrong,
          unanswered,
          trustScore: Number(row.trust_score ?? 0),
          minTrustScore: Number(row.min_trust_score ?? exam.min_trust_score ?? 50),
          integrityStatus: row.integrity_status ?? null,
          violationCount: Number(row.violation_count ?? 0),
          warningCount: Number(row.warning_count ?? 0),
          extraMinutesGranted: Number(row.extra_minutes_granted ?? 0),
          recordingAvailable: Number(row.rec_count ?? 0) > 0,
        };
      });

      sendSuccess(res, {
        examId,
        summary,
        attempts,
        pagination: {
          total,
          page,
          pageSize,
          totalPages,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

const createExamIdempotencyCache = new Map<string, { exam: unknown; expiresAt: number }>();
const createExamInFlight = new Map<string, Promise<unknown>>();
const IDEMPOTENCY_TTL_MS = 5 * 60 * 1000;

// POST /api/exams (ADMIN)
examsRouter.post(
  '/',
  requireAuth,
  requireRole('ADMIN'),
  validate({ body: createExamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = req.body as z.infer<typeof createExamSchema>;
      const rawIdemKey = req.get('idempotency-key')?.trim();
      const idemKey = rawIdemKey ? `${req.user!.sub}:${rawIdemKey}` : null;

      if (idemKey) {
        const cached = createExamIdempotencyCache.get(idemKey);
        if (cached && cached.expiresAt > Date.now()) {
          sendSuccess(res, cached.exam, 201);
          return;
        }
        const pending = createExamInFlight.get(idemKey);
        if (pending) {
          const existingResult = await pending;
          sendSuccess(res, existingResult, 201);
          return;
        }
      }

      const startWin = body.startWindow
        ? toMysqlDateTime(body.startWindow)
        : toMysqlDateTime(new Date().toISOString());
      const endWin = body.endWindow
        ? toMysqlDateTime(body.endWindow)
        : toMysqlDateTime(new Date(Date.now() + 7 * 86400000).toISOString());

      const persistPromise = withConnection(async (conn) => {
        await conn.beginTransaction();
        try {
          const [result] = await conn.execute<ResultSetHeader>(
            `INSERT INTO Exams
              (title, description, duration_minutes, min_trust_score, max_extension_mins, shuffle_questions, shuffle_options, record_video, record_audio,
               strict_behavior_enabled, strictness_preset, behavior_warning_budget, behavior_thresholds_json, lip_movement_mode, live_guidance_enabled,
               start_window, end_window, is_published, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              body.title,
              body.description ?? null,
              body.durationMinutes ?? 60,
              body.minTrustScore ?? 50,
              body.maxExtensionMins ?? 30,
              body.shuffleQuestions !== false,
              body.shuffleOptions !== false,
              body.recordVideo !== false,
              Boolean(body.recordAudio),
              body.strictBehaviorEnabled !== false,
              body.strictnessPreset ?? 'STRICT',
              body.behaviorWarningBudget ?? null,
              body.behaviorThresholds ? JSON.stringify(body.behaviorThresholds) : null,
              body.lipMovementMode ?? 'LIP_ONLY',
              body.liveGuidanceEnabled !== false,
              startWin,
              endWin,
              Boolean(body.isPublished),
              req.user!.sub,
            ]
          );

          const examId = result.insertId;
          let persistedCount = 0;

          if (body.questions && body.questions.length > 0) {
            let orderIdx = 1;
            for (const q of body.questions) {
              await conn.execute(
                `INSERT INTO Questions
                  (exam_id, question_text, option_a, option_b, option_c, option_d, correct_option, marks, order_index)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                  examId,
                  q.questionText,
                  q.optionA,
                  q.optionB,
                  q.optionC || 'N/A',
                  q.optionD || 'N/A',
                  q.correctOption,
                  q.marks ?? 1,
                  q.orderIndex ?? orderIdx++,
                ]
              );
              persistedCount++;
            }
          }

          const [rows] = await conn.execute<ExamRow[]>(
            'SELECT * FROM Exams WHERE id = ? LIMIT 1',
            [examId]
          );

          await conn.commit();
          return { ...rows[0], question_count: persistedCount };
        } catch (e) {
          await conn.rollback();
          throw e;
        }
      });

      if (idemKey) {
        createExamInFlight.set(idemKey, persistPromise);
      }

      let exam: unknown;
      try {
        exam = await persistPromise;
      } finally {
        if (idemKey) {
          createExamInFlight.delete(idemKey);
        }
      }

      if (idemKey) {
        createExamIdempotencyCache.set(idemKey, {
          exam,
          expiresAt: Date.now() + IDEMPOTENCY_TTL_MS,
        });
      }

      sendSuccess(res, exam, 201);
    } catch (err) {
      next(err);
    }
  }
);

async function handleUpdateExam(req: AuthenticatedRequest, res: Parameters<typeof sendSuccess>[0], next: (e?: unknown) => void) {
  try {
    const { examId } = req.params as unknown as z.infer<typeof examIdParamSchema>;
    const body = req.body as z.infer<typeof updateExamSchema>;

    const existingRows = await queryRows<ExamRow[]>('SELECT * FROM Exams WHERE id = ? LIMIT 1', [
      examId,
    ]);
    const existing = existingRows[0];
    if (!existing) {
      throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
    }

    const startWin = body.startWindow ? toMysqlDateTime(body.startWindow) : existing.start_window;
    const endWin = body.endWindow ? toMysqlDateTime(body.endWindow) : existing.end_window;
    const targetPublished = body.isPublished !== undefined ? body.isPublished : Boolean(existing.is_published);

    if (existing.is_published) {
      if (targetPublished === false) {
        const activeSessions = await queryRows<RowDataPacket[]>(
          "SELECT id, student_id FROM Exam_Sessions WHERE exam_id = ? AND status = 'IN_PROGRESS'",
          [examId]
        );
        if (activeSessions.length > 0) {
          throw new AppError(
            409,
            'ACTIVE_SESSIONS_IN_PROGRESS',
            `Cannot unpublish exam while ${activeSessions.length} student session(s) are currently IN_PROGRESS. Please wait for sessions to conclude or terminate them first.`
          );
        }
      } else {
        const isEditingContent =
          (body.title !== undefined && body.title.trim() !== existing.title) ||
          (body.description !== undefined && (body.description?.trim() ?? '') !== (existing.description ?? '')) ||
          (body.durationMinutes !== undefined && body.durationMinutes !== existing.duration_minutes) ||
          (body.minTrustScore !== undefined && body.minTrustScore !== existing.min_trust_score) ||
          (body.maxExtensionMins !== undefined && body.maxExtensionMins !== existing.max_extension_mins) ||
          (body.startWindow !== undefined && new Date(body.startWindow).getTime() !== new Date(existing.start_window).getTime()) ||
          (body.endWindow !== undefined && new Date(body.endWindow).getTime() !== new Date(existing.end_window).getTime()) ||
          (body.shuffleQuestions !== undefined && Boolean(body.shuffleQuestions) !== Boolean(existing.shuffle_questions)) ||
          (body.shuffleOptions !== undefined && Boolean(body.shuffleOptions) !== Boolean(existing.shuffle_options)) ||
          body.questions !== undefined;

        if (isEditingContent) {
          throw new AppError(
            409,
            'EXAM_PUBLISHED',
            'Cannot modify parameters or questions of a published exam. Unpublish the exam first.'
          );
        }
      }
    }

    if (targetPublished) {
      const finalTitle = (body.title ?? existing.title).trim();
      const finalDesc = (body.description !== undefined ? body.description : existing.description)?.trim() ?? '';
      const finalDuration = body.durationMinutes ?? existing.duration_minutes;
      const finalTrust = body.minTrustScore ?? existing.min_trust_score;

      const errors: Record<string, string[]> = {};
      if (!finalTitle) {
        errors.title = ['Title is required'];
      }
      if (!finalDesc || finalDesc.length < 20) {
        errors.description = ['Syllabus & instructions are required and must be at least 20 characters'];
      }
      if (!finalDuration || finalDuration < 1 || finalDuration > 600) {
        errors.durationMinutes = ['Duration must be between 1 and 600 minutes'];
      }
      const sTime = new Date(startWin).getTime();
      const eTime = new Date(endWin).getTime();
      if (Number.isNaN(sTime) || Number.isNaN(eTime)) {
        errors.window = ['Valid start and end window timestamps are required'];
      } else {
        if (eTime <= sTime) {
          errors.endWindow = ['End window must be after start window'];
        } else {
          const winMins = (eTime - sTime) / (60 * 1000);
          if (winMins < finalDuration) {
            errors.endWindow = [`Window duration (${Math.round(winMins)} mins) must be at least equal to exam duration (${finalDuration} mins)`];
          }
        }
      }
      if (finalTrust < 0 || finalTrust > 100) {
        errors.minTrustScore = ['Minimum trust score must be between 0 and 100'];
      }

      const effectiveQCount =
        body.questions !== undefined
          ? body.questions.length
          : Number(
              (
                await queryRows<RowDataPacket[]>(
                  'SELECT COUNT(*) AS count FROM Questions WHERE exam_id = ?',
                  [examId]
                )
              )[0]?.count ?? 0
            );
      if (effectiveQCount === 0) {
        errors.questions = ['At least 1 question is required to publish an exam'];
      }

      if (Object.keys(errors).length > 0) {
        sendError(res, 400, 'VALIDATION_ERROR', 'Exam cannot be published with missing requirements.', { fieldErrors: errors });
        return;
      }
    }

    await withConnection(async (conn) => {
      await conn.beginTransaction();
      try {
        await conn.execute(
          `UPDATE Exams
              SET title = ?,
                  description = ?,
                  duration_minutes = ?,
                  min_trust_score = ?,
                  max_extension_mins = ?,
                  shuffle_questions = ?,
                  shuffle_options = ?,
                  record_video = ?,
                  record_audio = ?,
                  strict_behavior_enabled = ?,
                  strictness_preset = ?,
                  behavior_warning_budget = ?,
                  behavior_thresholds_json = ?,
                  lip_movement_mode = ?,
                  live_guidance_enabled = ?,
                  start_window = ?,
                  end_window = ?,
                  is_published = ?
            WHERE id = ?`,
          [
            body.title ?? existing.title,
            body.description !== undefined ? body.description : existing.description,
            body.durationMinutes ?? existing.duration_minutes,
            body.minTrustScore ?? existing.min_trust_score,
            body.maxExtensionMins !== undefined ? body.maxExtensionMins : existing.max_extension_mins,
            body.shuffleQuestions !== undefined ? Boolean(body.shuffleQuestions) : Boolean(existing.shuffle_questions ?? true),
            body.shuffleOptions !== undefined ? Boolean(body.shuffleOptions) : Boolean(existing.shuffle_options ?? true),
            body.recordVideo !== undefined ? Boolean(body.recordVideo) : Boolean(existing.record_video ?? true),
            body.recordAudio !== undefined ? Boolean(body.recordAudio) : Boolean(existing.record_audio ?? false),
            body.strictBehaviorEnabled !== undefined ? Boolean(body.strictBehaviorEnabled) : Boolean(existing.strict_behavior_enabled ?? true),
            body.strictnessPreset ?? existing.strictness_preset ?? 'STRICT',
            body.behaviorWarningBudget !== undefined ? body.behaviorWarningBudget : (existing.behavior_warning_budget ?? null),
            body.behaviorThresholds !== undefined
              ? (body.behaviorThresholds ? JSON.stringify(body.behaviorThresholds) : null)
              : (existing.behavior_thresholds_json ? JSON.stringify(existing.behavior_thresholds_json) : null),
            body.lipMovementMode ?? existing.lip_movement_mode ?? 'LIP_ONLY',
            body.liveGuidanceEnabled !== undefined ? Boolean(body.liveGuidanceEnabled) : Boolean(existing.live_guidance_enabled ?? true),
            startWin,
            endWin,
            targetPublished,
            examId,
          ]
        );

        if (body.questions !== undefined) {
          await conn.execute('DELETE FROM Questions WHERE exam_id = ?', [examId]);
          let nextOrder = 1;
          for (const q of body.questions) {
            await conn.execute(
              `INSERT INTO Questions
                (exam_id, question_text, option_a, option_b, option_c, option_d, correct_option, marks, order_index)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                examId,
                q.questionText,
                q.optionA,
                q.optionB,
                q.optionC || 'N/A',
                q.optionD || 'N/A',
                q.correctOption,
                q.marks ?? 1,
                q.orderIndex ?? nextOrder++,
              ]
            );
          }
        }

        await conn.commit();
      } catch (e) {
        await conn.rollback();
        throw e;
      }
    });

    const updated = await queryRows<ExamRow[]>('SELECT * FROM Exams WHERE id = ? LIMIT 1', [
      examId,
    ]);
    const countRows = await queryRows<RowDataPacket[]>(
      'SELECT COUNT(*) AS count FROM Questions WHERE exam_id = ?',
      [examId]
    );
    sendSuccess(res, { ...updated[0], question_count: Number(countRows[0]?.count ?? 0) });
  } catch (err) {
    next(err);
  }
}

// Publish Exam Handler
async function handlePublishExam(
  req: AuthenticatedRequest,
  res: Parameters<typeof sendSuccess>[0],
  next: (e?: unknown) => void
) {
  try {
    const { examId } = req.params as unknown as z.infer<typeof examIdParamSchema>;

    const existingRows = await queryRows<ExamRow[]>('SELECT * FROM Exams WHERE id = ? LIMIT 1', [
      examId,
    ]);
    const exam = existingRows[0];
    if (!exam) {
      throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
    }

    const errors: Record<string, string[]> = {};
    if (!exam.title || exam.title.trim().length === 0) {
      errors.title = ['Title is required'];
    }
    if (!exam.description || exam.description.trim().length < 20) {
      errors.description = ['Syllabus & instructions are required and must be at least 20 characters'];
    }
    if (!exam.duration_minutes || exam.duration_minutes < 1 || exam.duration_minutes > 600) {
      errors.durationMinutes = ['Duration must be between 1 and 600 minutes'];
    }

    const sTime = new Date(exam.start_window).getTime();
    const eTime = new Date(exam.end_window).getTime();
    if (Number.isNaN(sTime) || Number.isNaN(eTime)) {
      errors.window = ['Valid start and end window timestamps are required'];
    } else {
      if (eTime <= sTime) {
        errors.endWindow = ['End window must be after start window'];
      } else {
        const winMins = (eTime - sTime) / (60 * 1000);
        if (winMins < exam.duration_minutes) {
          errors.endWindow = [`Window duration (${Math.round(winMins)} mins) must be at least equal to exam duration (${exam.duration_minutes} mins)`];
        }
      }
    }

    if (exam.min_trust_score < 0 || exam.min_trust_score > 100) {
      errors.minTrustScore = ['Minimum trust score must be between 0 and 100'];
    }

    const questions = await queryRows<QuestionRow[]>(
      'SELECT id, question_text, option_a, option_b, option_c, option_d, correct_option, marks FROM Questions WHERE exam_id = ?',
      [examId]
    );

    if (questions.length === 0) {
      errors.questions = ['At least 1 question is required to publish an exam'];
    } else {
      for (const q of questions) {
        if (!q.question_text || !q.option_a || !q.option_b || Number(q.marks) <= 0) {
          errors.questions = ['All questions must have question prompt, options A & B, and marks > 0'];
          break;
        }
        if (q.correct_option === 'C' && (!q.option_c || q.option_c.trim() === '' || q.option_c === 'N/A')) {
          errors.questions = ['Question contains correct option C pointing to an empty option'];
          break;
        }
        if (q.correct_option === 'D' && (!q.option_d || q.option_d.trim() === '' || q.option_d === 'N/A')) {
          errors.questions = ['Question contains correct option D pointing to an empty option'];
          break;
        }
      }
    }

    if (Object.keys(errors).length > 0) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Exam cannot be published with missing requirements.', { fieldErrors: errors });
      return;
    }

    await executeSql('UPDATE Exams SET is_published = TRUE WHERE id = ?', [examId]);
    const updated = await queryRows<ExamRow[]>('SELECT * FROM Exams WHERE id = ? LIMIT 1', [examId]);
    sendSuccess(res, updated[0]);
  } catch (err) {
    next(err);
  }
}

// Unpublish Exam Handler
async function handleUnpublishExam(
  req: AuthenticatedRequest,
  res: Parameters<typeof sendSuccess>[0],
  next: (e?: unknown) => void
) {
  try {
    const { examId } = req.params as unknown as z.infer<typeof examIdParamSchema>;
    const existingRows = await queryRows<ExamRow[]>('SELECT * FROM Exams WHERE id = ? LIMIT 1', [
      examId,
    ]);
    const exam = existingRows[0];
    if (!exam) {
      throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
    }

    const activeSessions = await queryRows<RowDataPacket[]>(
      "SELECT id, student_id FROM Exam_Sessions WHERE exam_id = ? AND status = 'IN_PROGRESS'",
      [examId]
    );
    if (activeSessions.length > 0) {
      throw new AppError(
        409,
        'ACTIVE_SESSIONS_IN_PROGRESS',
        `Cannot unpublish exam while ${activeSessions.length} student session(s) are currently IN_PROGRESS. Please wait for sessions to conclude or terminate them first.`
      );
    }

    await executeSql('UPDATE Exams SET is_published = FALSE WHERE id = ?', [examId]);
    const updated = await queryRows<ExamRow[]>('SELECT * FROM Exams WHERE id = ? LIMIT 1', [examId]);
    sendSuccess(res, updated[0]);
  } catch (err) {
    next(err);
  }
}

// PATCH & POST /api/exams/:examId/publish (ADMIN)
examsRouter.patch(
  '/:examId/publish',
  requireAuth,
  requireRole('ADMIN'),
  validate({ params: examIdParamSchema }),
  handlePublishExam
);

examsRouter.post(
  '/:examId/publish',
  requireAuth,
  requireRole('ADMIN'),
  validate({ params: examIdParamSchema }),
  handlePublishExam
);

// PATCH & POST /api/exams/:examId/unpublish (ADMIN)
examsRouter.patch(
  '/:examId/unpublish',
  requireAuth,
  requireRole('ADMIN'),
  validate({ params: examIdParamSchema }),
  handleUnpublishExam
);

examsRouter.post(
  '/:examId/unpublish',
  requireAuth,
  requireRole('ADMIN'),
  validate({ params: examIdParamSchema }),
  handleUnpublishExam
);

// PUT & PATCH /api/exams/:examId (ADMIN)
examsRouter.put(
  '/:examId',
  requireAuth,
  requireRole('ADMIN'),
  validate({ params: examIdParamSchema, body: updateExamSchema }),
  handleUpdateExam
);

examsRouter.patch(
  '/:examId',
  requireAuth,
  requireRole('ADMIN'),
  validate({ params: examIdParamSchema, body: updateExamSchema }),
  handleUpdateExam
);

// DELETE /api/exams/:examId (ADMIN)
examsRouter.delete(
  '/:examId',
  requireAuth,
  requireRole('ADMIN'),
  validate({ params: examIdParamSchema }),
  async (req, res, next) => {
    try {
      const { examId } = req.params as unknown as z.infer<typeof examIdParamSchema>;
      const existingRows = await queryRows<ExamRow[]>('SELECT id, title, is_published FROM Exams WHERE id = ? LIMIT 1', [examId]);
      const exam = existingRows[0];
      if (!exam) {
        throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
      }

      if (exam.is_published) {
        throw new AppError(409, 'EXAM_PUBLISHED', 'Cannot delete a published exam. Unpublish it first or archive it.');
      }

      const sessionCountRows = await queryRows<RowDataPacket[]>(
        'SELECT COUNT(*) AS count FROM Exam_Sessions WHERE exam_id = ?',
        [examId]
      );
      const sessionCount = Number(sessionCountRows[0]?.count ?? 0);
      if (sessionCount > 0) {
        throw new AppError(
          409,
          'AUDIT_DATA_EXISTS',
          'This exam cannot be deleted because audit records and exam sessions exist in the system. The forensic audit trail must remain intact.'
        );
      }

      await executeSql('DELETE FROM Questions WHERE exam_id = ?', [examId]);
      const result = await executeSql('DELETE FROM Exams WHERE id = ?', [examId]);
      if (result.affectedRows === 0) {
        throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
      }
      sendSuccess(res, { deleted: true, examId });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/exams/:examId/start (STUDENT)
examsRouter.post(
  '/:examId/start',
  requireAuth,
  requireRole('STUDENT'),
  validate({ params: examIdParamSchema, body: startExamBodySchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { examId } = req.params as unknown as z.infer<typeof examIdParamSchema>;
      const body = req.body as z.infer<typeof startExamBodySchema>;
      const fingerprint =
        body.deviceFingerprint ||
        (typeof req.headers['x-device-fingerprint'] === 'string'
          ? req.headers['x-device-fingerprint'].slice(0, 255)
          : (req.headers['user-agent'] ?? 'unknown-device').slice(0, 255));
      const tokenHeader =
        typeof req.headers['x-session-token'] === 'string'
          ? req.headers['x-session-token']
          : undefined;

      const { session, created } = await startOrResumeExamSession({
        examId,
        studentId: req.user!.sub,
        studentName: req.user!.fullName,
        ipAddress: extractClientIp(req),
        deviceFingerprint: fingerprint,
        sessionToken: body.sessionToken ?? tokenHeader,
      });

      if (created) {
        emitSessionUpdate(
          session.student_id,
          session.id,
          {
            sessionId: session.id,
            examId: session.exam_id,
            studentId: session.student_id,
            studentName: req.user!.fullName,
            trust_score: session.trust_score,
            status: session.status,
          },
          {
            sessionId: session.id,
            trust_score: session.trust_score,
            status: session.status,
          }
        );
      }

      sendSuccess(res, session, created ? 201 : 200);
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/exams/:examId/questions (ADMIN / PROCTOR)
examsRouter.get(
  '/:examId/questions',
  requireAuth,
  requireRole('ADMIN', 'PROCTOR'),
  validate({ params: examIdParamSchema }),
  async (req, res, next) => {
    try {
      const { examId } = req.params as unknown as z.infer<typeof examIdParamSchema>;
      const questions = await queryRows<QuestionRow[]>(
        `SELECT id, exam_id, question_text, option_a, option_b, option_c, option_d,
                correct_option, marks, order_index
           FROM Questions
          WHERE exam_id = ?
          ORDER BY order_index ASC, id ASC`,
        [examId]
      );
      sendSuccess(res, questions);
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/exams/:examId/questions (ADMIN)
examsRouter.post(
  '/:examId/questions',
  requireAuth,
  requireRole('ADMIN'),
  validate({ params: examIdParamSchema, body: createQuestionSchema }),
  async (req, res, next) => {
    try {
      const { examId } = req.params as unknown as z.infer<typeof examIdParamSchema>;
      const body = req.body as z.infer<typeof createQuestionSchema>;

      const exams = await queryRows<ExamRow[]>('SELECT id, is_published FROM Exams WHERE id = ? LIMIT 1', [
        examId,
      ]);
      if (!exams[0]) {
        throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
      }
      if (exams[0].is_published) {
        throw new AppError(409, 'EXAM_PUBLISHED', 'Cannot modify questions of a published exam. Unpublish the exam first.');
      }

      const orderRows = await queryRows<RowDataPacket[]>(
        'SELECT COALESCE(MAX(order_index), 0) + 1 AS next_order FROM Questions WHERE exam_id = ?',
        [examId]
      );
      const nextOrder = body.orderIndex ?? Number(orderRows[0]?.next_order ?? 1);

      const result = await executeSql(
        `INSERT INTO Questions
          (exam_id, question_text, option_a, option_b, option_c, option_d, correct_option, marks, order_index)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          examId,
          body.questionText,
          body.optionA,
          body.optionB,
          body.optionC || 'N/A',
          body.optionD || 'N/A',
          body.correctOption,
          body.marks,
          nextOrder,
        ]
      );

      const created = await queryRows<QuestionRow[]>(
        'SELECT * FROM Questions WHERE id = ? LIMIT 1',
        [result.insertId]
      );
      sendSuccess(res, created[0], 201);
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/exams/:examId/questions/bulk (ADMIN) — bulk CSV question import
examsRouter.post(
  '/:examId/questions/bulk',
  requireAuth,
  requireRole('ADMIN'),
  validate({ params: examIdParamSchema }),
  async (req, res, next) => {
    try {
      const { examId } = req.params as unknown as z.infer<typeof examIdParamSchema>;
      const { questions } = req.body as {
        questions: Array<{
          questionText: string;
          optionA: string;
          optionB: string;
          optionC: string;
          optionD: string;
          correctOption: 'A' | 'B' | 'C' | 'D';
          marks?: number;
        }>;
      };

      if (!Array.isArray(questions) || questions.length === 0) {
        throw new AppError(400, 'INVALID_BODY', 'Array of questions is required');
      }

      const exams = await queryRows<ExamRow[]>('SELECT id, is_published FROM Exams WHERE id = ? LIMIT 1', [examId]);
      if (!exams[0]) {
        throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
      }
      if (exams[0].is_published) {
        throw new AppError(409, 'EXAM_PUBLISHED', 'Cannot modify questions of a published exam. Unpublish the exam first.');
      }

      const orderRows = await queryRows<RowDataPacket[]>(
        'SELECT COALESCE(MAX(order_index), 0) AS max_order FROM Questions WHERE exam_id = ?',
        [examId]
      );
      let nextOrder = Number(orderRows[0]?.max_order ?? 0) + 1;

      const insertedIds: number[] = [];
      const qList = questions as Array<Record<string, unknown>>;
      if (qList.length > 0) {
        const valuesClause: string[] = [];
        const params: (string | number)[] = [];

        for (const q of qList) {
          const text = String(q.questionText || q.question_text || '');
          const optA = String(q.optionA || q.option_a || '');
          const optB = String(q.optionB || q.option_b || '');
          const optC = String(q.optionC || q.option_c || '');
          const optD = String(q.optionD || q.option_d || '');
          const correct = String(q.correctOption || q.correct_option || 'A').toUpperCase();
          const marks = Number(q.marks ?? 1);

          valuesClause.push('(?, ?, ?, ?, ?, ?, ?, ?, ?)');
          params.push(examId, text, optA, optB, optC, optD, correct, marks, nextOrder++);
        }

        const res = await executeSql(
          `INSERT INTO Questions
            (exam_id, question_text, option_a, option_b, option_c, option_d, correct_option, marks, order_index)
           VALUES ${valuesClause.join(', ')}`,
          params
        );

        for (let i = 0; i < qList.length; i++) {
          insertedIds.push(res.insertId + i);
        }
      }

      sendSuccess(res, {
        examId,
        count: insertedIds.length,
        importedCount: insertedIds.length,
        questionIds: insertedIds,
      }, 201);
    } catch (err) {
      next(err);
    }
  }
);

const reorderQuestionsSchema = z.object({
  questionIds: z.array(z.coerce.number().int().positive()).min(1),
});

// PUT /api/exams/:examId/questions/reorder (ADMIN)
examsRouter.put(
  '/:examId/questions/reorder',
  requireAuth,
  requireRole('ADMIN'),
  validate({ params: examIdParamSchema, body: reorderQuestionsSchema }),
  async (req, res, next) => {
    try {
      const { examId } = req.params as unknown as z.infer<typeof examIdParamSchema>;
      const { questionIds } = req.body as z.infer<typeof reorderQuestionsSchema>;

      const exams = await queryRows<ExamRow[]>('SELECT id, is_published FROM Exams WHERE id = ? LIMIT 1', [examId]);
      if (!exams[0]) {
        throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
      }
      if (exams[0].is_published) {
        throw new AppError(409, 'EXAM_PUBLISHED', 'Cannot modify questions of a published exam. Unpublish the exam first.');
      }

      await withConnection(async (conn) => {
        await conn.beginTransaction();
        try {
          for (let i = 0; i < questionIds.length; i++) {
            await conn.execute(
              'UPDATE Questions SET order_index = ? WHERE id = ? AND exam_id = ?',
              [i + 1, questionIds[i], examId]
            );
          }
          await conn.commit();
        } catch (e) {
          await conn.rollback();
          throw e;
        }
      });

      const updated = await queryRows<QuestionRow[]>(
        'SELECT * FROM Questions WHERE exam_id = ? ORDER BY order_index ASC, id ASC',
        [examId]
      );
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

async function handleUpdateQuestion(
  req: AuthenticatedRequest,
  res: Parameters<typeof sendSuccess>[0],
  next: (e?: unknown) => void
) {
  try {
    const { examId, questionId } = req.params as unknown as z.infer<typeof questionIdParamSchema>;
    const body = req.body as z.infer<typeof updateQuestionSchema>;

    const exams = await queryRows<ExamRow[]>('SELECT id, is_published FROM Exams WHERE id = ? LIMIT 1', [examId]);
    if (!exams[0]) {
      throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
    }
    if (exams[0].is_published) {
      throw new AppError(409, 'EXAM_PUBLISHED', 'Cannot modify questions of a published exam. Unpublish the exam first.');
    }

    const rows = await queryRows<QuestionRow[]>(
      'SELECT * FROM Questions WHERE id = ? AND exam_id = ? LIMIT 1',
      [questionId, examId]
    );
    const existing = rows[0];
    if (!existing) {
      throw new AppError(404, 'QUESTION_NOT_FOUND', 'Question not found for this exam.');
    }

    await executeSql(
      `UPDATE Questions
          SET question_text = ?,
              option_a = ?,
              option_b = ?,
              option_c = ?,
              option_d = ?,
              correct_option = ?,
              marks = ?,
              order_index = ?
        WHERE id = ? AND exam_id = ?`,
      [
        body.questionText ?? existing.question_text,
        body.optionA ?? existing.option_a,
        body.optionB ?? existing.option_b,
        body.optionC ?? existing.option_c,
        body.optionD ?? existing.option_d,
        body.correctOption ?? existing.correct_option,
        body.marks ?? existing.marks,
        body.orderIndex ?? existing.order_index,
        questionId,
        examId,
      ]
    );

    const updated = await queryRows<QuestionRow[]>(
      'SELECT * FROM Questions WHERE id = ? LIMIT 1',
      [questionId]
    );
    sendSuccess(res, updated[0]);
  } catch (err) {
    next(err);
  }
}

examsRouter.put(
  '/:examId/questions/:questionId',
  requireAuth,
  requireRole('ADMIN'),
  validate({ params: questionIdParamSchema, body: updateQuestionSchema }),
  handleUpdateQuestion
);

examsRouter.patch(
  '/:examId/questions/:questionId',
  requireAuth,
  requireRole('ADMIN'),
  validate({ params: questionIdParamSchema, body: updateQuestionSchema }),
  handleUpdateQuestion
);

const bulkDeleteQuestionsSchema = z.object({
  questionIds: z.array(z.coerce.number().int().positive()).min(1, 'At least 1 question ID is required'),
});

async function handleBulkDeleteQuestions(
  req: AuthenticatedRequest,
  res: Parameters<typeof sendSuccess>[0],
  next: (e?: unknown) => void
) {
  try {
    const { examId } = req.params as unknown as z.infer<typeof examIdParamSchema>;
    const { questionIds } = req.body as z.infer<typeof bulkDeleteQuestionsSchema>;

    const exams = await queryRows<ExamRow[]>('SELECT id, is_published FROM Exams WHERE id = ? LIMIT 1', [examId]);
    if (!exams[0]) {
      throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
    }
    if (exams[0].is_published) {
      throw new AppError(409, 'EXAM_PUBLISHED', 'Cannot modify questions of a published exam. Unpublish the exam first.');
    }

    const placeholders = questionIds.map(() => '?').join(', ');
    const result = await executeSql(
      `DELETE FROM Questions WHERE exam_id = ? AND id IN (${placeholders})`,
      [examId, ...questionIds]
    );

    sendSuccess(res, { deleted: true, count: result.affectedRows, questionIds });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/exams/:examId/questions (ADMIN) - Bulk Delete
examsRouter.delete(
  '/:examId/questions',
  requireAuth,
  requireRole('ADMIN'),
  validate({ params: examIdParamSchema, body: bulkDeleteQuestionsSchema }),
  handleBulkDeleteQuestions
);

// POST /api/exams/:examId/questions/bulk-delete (ADMIN) - Alternative for clients without DELETE body support
examsRouter.post(
  '/:examId/questions/bulk-delete',
  requireAuth,
  requireRole('ADMIN'),
  validate({ params: examIdParamSchema, body: bulkDeleteQuestionsSchema }),
  handleBulkDeleteQuestions
);

// DELETE /api/exams/:examId/questions/:questionId (ADMIN)
examsRouter.delete(
  '/:examId/questions/:questionId',
  requireAuth,
  requireRole('ADMIN'),
  validate({ params: questionIdParamSchema }),
  async (req, res, next) => {
    try {
      const { examId, questionId } = req.params as unknown as z.infer<typeof questionIdParamSchema>;

      const exams = await queryRows<ExamRow[]>('SELECT id, is_published FROM Exams WHERE id = ? LIMIT 1', [examId]);
      if (!exams[0]) {
        throw new AppError(404, 'EXAM_NOT_FOUND', 'Exam not found.');
      }
      if (exams[0].is_published) {
        throw new AppError(409, 'EXAM_PUBLISHED', 'Cannot modify questions of a published exam. Unpublish the exam first.');
      }

      const result = await executeSql('DELETE FROM Questions WHERE id = ? AND exam_id = ?', [
        questionId,
        examId,
      ]);
      if (result.affectedRows === 0) {
        throw new AppError(404, 'QUESTION_NOT_FOUND', 'Question not found for this exam.');
      }
      sendSuccess(res, { deleted: true, questionId });
    } catch (err) {
      next(err);
    }
  }
);

const accommodationBodySchema = z.object({
  studentId: z.coerce.number().int().positive(),
  mode: z.enum(['STANDARD', 'ADVISORY_ONLY']).default('ADVISORY_ONLY'),
  reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(500),
});

// GET /api/exams/:examId/accommodations (ADMIN | PROCTOR)
examsRouter.get(
  '/:examId/accommodations',
  requireAuth,
  requireRole('ADMIN', 'PROCTOR'),
  validate({ params: examIdParamSchema }),
  async (req, res, next) => {
    try {
      const { examId } = req.params as unknown as z.infer<typeof examIdParamSchema>;
      const rows = await queryRows<RowDataPacket[]>(
        `SELECT ea.*, u.full_name AS student_name, u.email AS student_email, g.full_name AS granted_by_name
           FROM Exam_Accommodations ea
           JOIN Users u ON u.id = ea.student_id
           JOIN Users g ON g.id = ea.granted_by
          WHERE ea.exam_id = ?
          ORDER BY ea.updated_at DESC`,
        [examId]
      );
      sendSuccess(res, rows);
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/exams/:examId/accommodations (ADMIN | PROCTOR)
examsRouter.post(
  '/:examId/accommodations',
  requireAuth,
  requireRole('ADMIN', 'PROCTOR'),
  validate({ params: examIdParamSchema, body: accommodationBodySchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { examId } = req.params as unknown as z.infer<typeof examIdParamSchema>;
      const body = req.body as z.infer<typeof accommodationBodySchema>;

      await executeSql(
        `INSERT INTO Exam_Accommodations (exam_id, student_id, mode, reason, granted_by)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE mode = VALUES(mode), reason = VALUES(reason), granted_by = VALUES(granted_by)`,
        [examId, body.studentId, body.mode, body.reason, req.user!.sub]
      );

      void notifyProctorsAndAdmins({
        type: 'INFO',
        severity: 'INFO',
        title: 'Exam Accommodation Granted',
        message: `Student #${body.studentId} granted ${body.mode} accommodation on exam #${examId}: ${body.reason}`,
        examTitle: `Exam #${examId}`,
        payload: { examId, studentId: body.studentId, mode: body.mode, reason: body.reason, grantedBy: req.user!.sub },
      });

      const rows = await queryRows<RowDataPacket[]>(
        `SELECT ea.*, u.full_name AS student_name, u.email AS student_email, g.full_name AS granted_by_name
           FROM Exam_Accommodations ea
           JOIN Users u ON u.id = ea.student_id
           JOIN Users g ON g.id = ea.granted_by
          WHERE ea.exam_id = ? AND ea.student_id = ?
          LIMIT 1`,
        [examId, body.studentId]
      );
      sendSuccess(res, rows[0], 201);
    } catch (err) {
      next(err);
    }
  }
);

// DELETE /api/exams/:examId/accommodations/:studentId (ADMIN | PROCTOR)
examsRouter.delete(
  '/:examId/accommodations/:studentId',
  requireAuth,
  requireRole('ADMIN', 'PROCTOR'),
  validate({
    params: z.object({
      examId: z.coerce.number().int().positive(),
      studentId: z.coerce.number().int().positive(),
    }),
  }),
  async (req, res, next) => {
    try {
      const { examId, studentId } = req.params as unknown as { examId: number; studentId: number };
      await executeSql('DELETE FROM Exam_Accommodations WHERE exam_id = ? AND student_id = ?', [
        examId,
        studentId,
      ]);
      sendSuccess(res, { deleted: true, examId, studentId });
    } catch (err) {
      next(err);
    }
  }
);
