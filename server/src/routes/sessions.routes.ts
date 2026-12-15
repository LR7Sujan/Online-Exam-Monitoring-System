import { Router } from 'express';
import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { z } from 'zod';
import { executeSql, pool, queryRows } from '../config/db.js';
import { env } from '../config/env.js';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  emitExamSubmitted,
  emitExtensionRequested,
  emitSessionTerminated,
  emitSessionUpdate,
  emitViolationNew,
  emitWarningAcked,
  emitWarningIssued,
} from '../realtime/index.js';
import {
  mapDisplayedToOriginalAnswer,
  mapOriginalToDisplayedAnswer,
  mapQuestionForStudent,
} from '../services/paperGenerator.js';
import {
  getCachedIdempotentViolation,
  setCachedIdempotentViolation,
  shouldDebounceViolation,
  violationRateLimiter,
} from '../services/violationGuard.js';
import { generateSignedSnapshotUrl } from '../services/snapshotSigner.js';
import { getSessionScorecard } from '../services/studentAuditService.js';
import { enforceLazyTimeouts } from '../services/timeoutService.js';
import type { AnswerOption, ExamSessionRow, ResultRow, SessionStatus, SessionWarningRow, TimeExtensionRequestRow, ViolationTypeRow } from '../types/api.js';
import { AppError } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';
import { extractClientIp, startOrResumeExamSession } from './exams.routes.js';
import { getBehaviorWarningGraceSeconds } from './settings.routes.js';
import { resolveBehaviorThresholds } from '../config/strictProctoringPresets.js';

export const sessionsRouter = Router();

const warningIdParamSchema = z.object({
  sessionId: z.coerce.number().int().positive(),
  warningId: z.coerce.number().int().positive(),
});

const startSessionSchema = z.object({
  examId: z.coerce.number().int().positive(),
  deviceFingerprint: z.string().trim().min(1).max(255).optional(),
  sessionToken: z.string().trim().min(1).max(128).optional(),
});

const sessionIdParamSchema = z.object({
  sessionId: z.coerce.number().int().positive(),
});

const upsertAnswerSchema = z.object({
  questionId: z.coerce.number().int().positive(),
  selectedOption: z.enum(['A', 'B', 'C', 'D']),
});

import { getStorageAdapter, resolveStorageKey } from '../storage/index.js';

// QA Security Fix (Sub-Phase 11.4): Reject non-images and oversized uploads (> 2MB)
export const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024; // 2MB

export function isValidImageBuffer(buffer: Buffer): boolean {
  if (buffer.length < 4) return false;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return true;
  // PNG: 89 50 4E 47
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return true;
  // WebP: RIFF (bytes 0-3) and WEBP (bytes 8-11)
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46 &&
    buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50
  ) {
    return true;
  }
  return false;
}

export async function saveSnapshotImage(sessionId: number, snapshot: string | null | undefined): Promise<string | null> {
  if (!snapshot) return null;
  const trimmed = snapshot.trim();

  if (
    trimmed.startsWith('/uploads/') ||
    trimmed.startsWith('snapshots/') ||
    trimmed.startsWith('test/snapshots/')
  ) {
    if (trimmed.includes('..') || trimmed.includes('\\')) {
      throw new AppError(400, 'INVALID_SNAPSHOT_PATH', 'Path traversal in snapshot URL is forbidden.');
    }
    return trimmed;
  }
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }

  // Validate data URI prefix if present
  if (trimmed.startsWith('data:')) {
    const isImage =
      trimmed.startsWith('data:image/jpeg') ||
      trimmed.startsWith('data:image/png') ||
      trimmed.startsWith('data:image/webp') ||
      trimmed.startsWith('data:image/jpg');
    if (!isImage) {
      throw new AppError(
        400,
        'INVALID_SNAPSHOT_FORMAT',
        'Snapshot upload must be an image format (JPEG, PNG, or WebP).'
      );
    }
  }

  let base64Data = trimmed;
  if (trimmed.includes('base64,')) {
    base64Data = trimmed.split('base64,')[1];
  }
  const cleanB64 = base64Data.replace(/[^A-Za-z0-9+/=]/g, '');
  const buffer = Buffer.from(cleanB64, 'base64');

  if (buffer.length > MAX_SNAPSHOT_BYTES) {
    throw new AppError(400, 'SNAPSHOT_OVERSIZED', 'Snapshot file exceeds maximum allowed size of 2MB.');
  }

  if (buffer.length >= 32 && !isValidImageBuffer(buffer)) {
    throw new AppError(400, 'INVALID_SNAPSHOT_FORMAT', 'Snapshot content is not a valid JPEG, PNG, or WebP image.');
  }

  try {
    const ext = buffer[0] === 0x89 ? 'png' : buffer[0] === 0x52 ? 'webp' : 'jpg';
    const contentType = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    const storageKey = resolveStorageKey(`snapshots/${sessionId}/${Date.now()}-${Math.floor(Math.random() * 10000)}.${ext}`);
    const adapter = getStorageAdapter();
    await adapter.put(storageKey, buffer, { contentType });
    return storageKey;
  } catch (err) {
    console.warn('[Snapshot] Failed to write snapshot image to storage adapter:', err);
    return null;
  }
}

const reportViolationSchema = z
  .object({
    code: z.string().trim().min(2).max(40).optional(),
    violationCode: z.string().trim().min(2).max(40).optional(),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
    clientTimestamp: z.string().optional(),
    snapshot: z.string().optional().nullable(),
    snapshot_url: z.string().optional().nullable(),
    snapshotUrl: z.string().optional().nullable(),
    snapshotStatus: z.enum(['CAPTURED', 'CAMERA_UNAVAILABLE', 'CAPTURE_FAILED', 'UPLOAD_FAILED', 'NOT_APPLICABLE']).optional().nullable(),
    snapshot_status: z.enum(['CAPTURED', 'CAMERA_UNAVAILABLE', 'CAPTURE_FAILED', 'UPLOAD_FAILED', 'NOT_APPLICABLE']).optional().nullable(),
    evidenceMeta: z.record(z.unknown()).optional(),
  })
  .refine((v) => Boolean(v.code || v.violationCode), {
    message: 'Violation code is required.',
  });

const forceTerminateSchema = z
  .object({
    reason: z.string().trim().min(3).max(500).default('Force-terminated by proctor.'),
  })
  .optional()
  .default({ reason: 'Force-terminated by proctor.' });

async function assertSessionAccess(
  sessionId: number,
  user: AuthenticatedRequest['user']
): Promise<ExamSessionRow> {
  const rows = await queryRows<ExamSessionRow[]>(
    `SELECT es.*, e.title AS exam_title, e.duration_minutes, e.min_trust_score, e.max_extension_mins,
            e.record_video, e.record_audio,
            e.strict_behavior_enabled, e.strictness_preset, e.behavior_thresholds_json,
            e.lip_movement_mode, e.live_guidance_enabled,
            GREATEST(0, TIMESTAMPDIFF(SECOND, NOW(), es.server_deadline)) AS seconds_remaining,
            TIMESTAMPDIFF(SECOND, es.server_deadline, NOW()) AS seconds_overdue,
            TIMESTAMPDIFF(SECOND, es.last_warning_ack_at, NOW()) AS seconds_since_ack
       FROM Exam_Sessions es
       JOIN Exams e ON e.id = es.exam_id
      WHERE es.id = ?
      LIMIT 1`,
    [sessionId]
  );

  const session = rows[0];
  if (!session) {
    throw new AppError(404, 'SESSION_NOT_FOUND', 'Exam session not found.');
  }

  const accMode = session.accommodation_mode ?? 'NONE';
  const effPreset =
    accMode === 'STANDARD'
      ? 'STANDARD'
      : ((session as Record<string, unknown>).strictness_preset as 'STANDARD' | 'STRICT' | 'VERY_STRICT' | 'CUSTOM' | undefined) ?? 'STRICT';
  (session as Record<string, unknown>).behavior_thresholds = resolveBehaviorThresholds(
    effPreset,
    accMode === 'STANDARD' ? null : (session as Record<string, unknown>).behavior_thresholds_json
  );

  if (user!.role === 'STUDENT' && session.student_id !== user!.sub) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have access to this exam session.');
  }

  const graceSeconds = env.EXTENSION_GRACE_SECONDS ?? 180;
  const overdueSecs = Number(session.seconds_overdue ?? 0);
  const inGrace = session.status === 'IN_PROGRESS' &&
    Number(session.max_extension_mins ?? 0) > 0 &&
    overdueSecs >= 0 &&
    overdueSecs <= graceSeconds;

  session.in_grace_window = inGrace;

  // Auto-record time_expired_at if past regular deadline
  if (overdueSecs >= 0 && !session.time_expired_at && session.status === 'IN_PROGRESS') {
    session.time_expired_at = session.server_deadline;
    executeSql(
      'UPDATE Exam_Sessions SET time_expired_at = COALESCE(time_expired_at, server_deadline, NOW()) WHERE id = ? AND time_expired_at IS NULL',
      [sessionId]
    ).catch(() => { });
  }

  const extRows = await queryRows<TimeExtensionRequestRow[]>(
    `SELECT request_id, session_id, requested_minutes, reason, status, granted_minutes,
            decided_by, decided_at, created_at
       FROM Time_Extension_Requests
      WHERE session_id = ?
      ORDER BY request_id DESC
      LIMIT 1`,
    [sessionId]
  );
  session.extension_request = extRows[0] ?? null;

  return session;
}

// POST /api/sessions/start (compatibility alias for POST /api/exams/:id/start)
sessionsRouter.post(
  '/start',
  requireAuth,
  requireRole('STUDENT'),
  validate({ body: startSessionSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { examId, deviceFingerprint, sessionToken } = req.body as z.infer<
        typeof startSessionSchema
      >;
      const fp =
        deviceFingerprint ||
        (typeof req.headers['x-device-fingerprint'] === 'string'
          ? req.headers['x-device-fingerprint'].slice(0, 255)
          : (req.headers['user-agent'] ?? 'unknown-device').slice(0, 255));

      const { session, created } = await startOrResumeExamSession({
        examId,
        studentId: req.user!.sub,
        studentName: req.user!.fullName,
        ipAddress: extractClientIp(req),
        deviceFingerprint: fp,
        sessionToken,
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

// GET /api/sessions/:sessionId
sessionsRouter.get(
  '/:sessionId',
  requireAuth,
  validate({ params: sessionIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { sessionId } = req.params as unknown as z.infer<typeof sessionIdParamSchema>;
      await enforceLazyTimeouts({ sessionId });
      const session = await assertSessionAccess(sessionId, req.user);

      // Never expose correct_option in student exam payload
      const questions = await queryRows<RowDataPacket[]>(
        `SELECT id, exam_id, question_text, option_a, option_b, option_c, option_d,
                marks, order_index
           FROM Questions
          WHERE exam_id = ?
          ORDER BY order_index ASC, id ASC`,
        [session.exam_id]
      );

      const responses = await queryRows<RowDataPacket[]>(
        `SELECT question_id, selected_option, answered_at
           FROM Student_Responses
          WHERE session_id = ?`,
        [sessionId]
      );

      const recentLogs = await queryRows<RowDataPacket[]>(
        `SELECT pl.id, pl.penalty_applied, pl.occurred_at, pl.proctor_review_status,
                pl.snapshot_url, pl.snapshot_status, pl.evidence_meta,
                vt.code AS violation_code, vt.label AS violation_label, vt.severity
           FROM Proctoring_Logs pl
           JOIN Violation_Types vt ON vt.id = pl.violation_type_id
          WHERE pl.session_id = ?
          ORDER BY pl.occurred_at DESC
          LIMIT 25`,
        [sessionId]
      );

      let pendingWarning = null;
      if (session.pending_warning_log_id) {
        const pwRows = await queryRows<SessionWarningRow[]>(
          `SELECT sw.*, pl.snapshot_url, pl.snapshot_status, pl.evidence_meta, vt.label AS violation_label
             FROM Session_Warnings sw
             LEFT JOIN Proctoring_Logs pl ON pl.id = sw.log_id
             LEFT JOIN Violation_Types vt ON vt.code = sw.violation_code
            WHERE sw.session_id = ? AND sw.acknowledged_at IS NULL
            ORDER BY sw.warning_id DESC LIMIT 1`,
          [sessionId]
        );
        if (pwRows[0]) {
          pendingWarning = {
            warningId: pwRows[0].warning_id,
            sessionId: pwRows[0].session_id,
            logId: pwRows[0].log_id,
            violationCode: pwRows[0].violation_code,
            violationLabel: (pwRows[0] as unknown as { violation_label?: string }).violation_label,
            message: pwRows[0].message,
            penaltyPoints: pwRows[0].penalty_points,
            trustScoreAfter: pwRows[0].trust_score_after,
            warningCount: session.warning_count,
            issuedAt: pwRows[0].issued_at,
            snapshotUrl: generateSignedSnapshotUrl(
              (pwRows[0] as unknown as { snapshot_url?: string | null }).snapshot_url ?? null,
              pwRows[0].log_id
            ),
            evidenceMeta: (pwRows[0] as unknown as { evidence_meta?: unknown }).evidence_meta ?? null,
          };
        }
      }

      // Map questions and options to student's unique paper layout
      let questionOrder: number[] = [];
      let optionMaps: Record<string, AnswerOption[]> = {};
      if (session.question_order) {
        questionOrder = typeof session.question_order === 'string'
          ? JSON.parse(session.question_order)
          : session.question_order;
      }
      if (session.option_maps) {
        optionMaps = typeof session.option_maps === 'string'
          ? JSON.parse(session.option_maps)
          : session.option_maps;
      }

      const qMap = new Map<number, RowDataPacket>(questions.map((q) => [Number(q.id), q]));
      const orderedQuestions = (questionOrder.length > 0
        ? questionOrder.map((id) => qMap.get(id)).filter(Boolean)
        : questions) as RowDataPacket[];

      const mappedQuestions = orderedQuestions.map((q, idx) => {
        const oMap = optionMaps[String(q.id)];
        return mapQuestionForStudent(q as unknown as Parameters<typeof mapQuestionForStudent>[0], oMap, idx + 1);
      });

      const mappedResponses = responses.map((r) => {
        const oMap = optionMaps[String(r.question_id)];
        return {
          ...r,
          selected_option: r.selected_option ? mapOriginalToDisplayedAnswer(r.selected_option, oMap) : null,
        };
      });

      // Strip secret option_maps and paper_hash from student session payload
      const {
        option_maps: _stripMaps,
        paper_hash: _stripHash,
        ...safeSession
      } = session;
      void _stripMaps;
      void _stripHash;

      sendSuccess(res, {
        session: safeSession,
        questions: mappedQuestions,
        responses: mappedResponses,
        recentLogs,
        extensionRequest: session.extension_request ?? null,
        pendingWarning,
      });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/sessions/:sessionId/questions — never returns correct_option
sessionsRouter.get(
  '/:sessionId/questions',
  requireAuth,
  validate({ params: sessionIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { sessionId } = req.params as unknown as z.infer<typeof sessionIdParamSchema>;
      await enforceLazyTimeouts({ sessionId });
      const session = await assertSessionAccess(sessionId, req.user);

      const questions = await queryRows<RowDataPacket[]>(
        `SELECT id, exam_id, question_text, option_a, option_b, option_c, option_d,
                marks, order_index
           FROM Questions
          WHERE exam_id = ?
          ORDER BY order_index ASC, id ASC`,
        [session.exam_id]
      );

      const responses = await queryRows<RowDataPacket[]>(
        `SELECT question_id, selected_option, answered_at
           FROM Student_Responses
          WHERE session_id = ?`,
        [sessionId]
      );

      let pendingWarning = null;
      if (session.pending_warning_log_id) {
        const pwRows = await queryRows<SessionWarningRow[]>(
          `SELECT sw.*, pl.snapshot_url, pl.snapshot_status, pl.evidence_meta, vt.label AS violation_label
             FROM Session_Warnings sw
             LEFT JOIN Proctoring_Logs pl ON pl.id = sw.log_id
             LEFT JOIN Violation_Types vt ON vt.code = sw.violation_code
            WHERE sw.session_id = ? AND sw.acknowledged_at IS NULL
            ORDER BY sw.warning_id DESC LIMIT 1`,
          [sessionId]
        );
        if (pwRows[0]) {
          pendingWarning = {
            warningId: pwRows[0].warning_id,
            sessionId: pwRows[0].session_id,
            logId: pwRows[0].log_id,
            violationCode: pwRows[0].violation_code,
            violationLabel: (pwRows[0] as unknown as { violation_label?: string }).violation_label,
            message: pwRows[0].message,
            penaltyPoints: pwRows[0].penalty_points,
            trustScoreAfter: pwRows[0].trust_score_after,
            warningCount: session.warning_count,
            issuedAt: pwRows[0].issued_at,
            snapshotUrl: generateSignedSnapshotUrl(
              (pwRows[0] as unknown as { snapshot_url?: string | null }).snapshot_url ?? null,
              pwRows[0].log_id
            ),
            evidenceMeta: (pwRows[0] as unknown as { evidence_meta?: unknown }).evidence_meta ?? null,
          };
        }
      }

      // Map questions and options to student's unique paper layout
      let questionOrder: number[] = [];
      let optionMaps: Record<string, AnswerOption[]> = {};
      if (session.question_order) {
        questionOrder = typeof session.question_order === 'string'
          ? JSON.parse(session.question_order)
          : session.question_order;
      }
      if (session.option_maps) {
        optionMaps = typeof session.option_maps === 'string'
          ? JSON.parse(session.option_maps)
          : session.option_maps;
      }

      const qMap = new Map<number, RowDataPacket>(questions.map((q) => [Number(q.id), q]));
      const orderedQuestions = (questionOrder.length > 0
        ? questionOrder.map((id) => qMap.get(id)).filter(Boolean)
        : questions) as RowDataPacket[];

      const mappedQuestions = orderedQuestions.map((q, idx) => {
        const oMap = optionMaps[String(q.id)];
        return mapQuestionForStudent(q as unknown as Parameters<typeof mapQuestionForStudent>[0], oMap, idx + 1);
      });

      const mappedResponses = responses.map((r) => {
        const oMap = optionMaps[String(r.question_id)];
        return {
          ...r,
          selected_option: r.selected_option ? mapOriginalToDisplayedAnswer(r.selected_option, oMap) : null,
        };
      });

      sendSuccess(res, {
        sessionId: session.id,
        examId: session.exam_id,
        status: session.status,
        paperCode: session.paper_code,
        questions: mappedQuestions,
        responses: mappedResponses,
        pendingWarning,
      });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/sessions/:sessionId/time-left — server-authoritative remaining seconds
sessionsRouter.get(
  '/:sessionId/time-left',
  requireAuth,
  validate({ params: sessionIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { sessionId } = req.params as unknown as z.infer<typeof sessionIdParamSchema>;
      await enforceLazyTimeouts({ sessionId });
      const session = await assertSessionAccess(sessionId, req.user);

      const rows = await queryRows<RowDataPacket[]>(
        `SELECT UTC_TIMESTAMP() AS server_now,
                es.started_at,
                e.duration_minutes,
                es.extra_minutes_granted,
                COALESCE(
                  es.server_deadline,
                  LEAST(e.end_window, DATE_ADD(es.started_at, INTERVAL (e.duration_minutes + COALESCE(es.extra_minutes_granted, 0)) MINUTE))
                ) AS server_deadline,
                es.status,
                es.trust_score,
                GREATEST(
                  0,
                  TIMESTAMPDIFF(
                    SECOND,
                    UTC_TIMESTAMP(),
                    COALESCE(
                      es.server_deadline,
                      LEAST(e.end_window, DATE_ADD(es.started_at, INTERVAL (e.duration_minutes + COALESCE(es.extra_minutes_granted, 0)) MINUTE))
                    )
                  )
                ) AS seconds_left
           FROM Exam_Sessions es
           JOIN Exams e ON e.id = es.exam_id
          WHERE es.id = ?
          LIMIT 1`,
        [session.id]
      );

      const row = rows[0];
      const graceSeconds = env.EXTENSION_GRACE_SECONDS ?? 180;
      const overdueSecs = Number(session.seconds_overdue ?? 0);
      const inGrace = Boolean(session.in_grace_window);
      const remainingSecs = row.status === 'IN_PROGRESS' ? Number(row.seconds_left) : 0;
      const maxExt = Number(session.max_extension_mins ?? 30);
      const isEligible = row.status === 'IN_PROGRESS' &&
        maxExt > 0 &&
        (remainingSecs <= 600 || inGrace) &&
        !session.extension_request;

      // QA Fix (Sub-Phase 11.3): Expose both camelCase and snake_case aliases for clock & remaining seconds
      sendSuccess(res, {
        sessionId: session.id,
        status: row.status,
        trustScore: Number(row.trust_score),
        secondsLeft: remainingSecs,
        secondsRemaining: remainingSecs,
        serverDeadline: row.server_deadline,
        serverNow: row.server_now,
        serverTime: row.server_now,
        timeExpiredAt: session.time_expired_at ?? null,
        inGraceWindow: inGrace,
        graceSecondsRemaining: inGrace ? Math.max(0, graceSeconds - overdueSecs) : 0,
        extensionEligible: isEligible,
        maxExtensionMins: maxExt,
        extraMinutesGranted: Number(row.extra_minutes_granted ?? session.extra_minutes_granted ?? 0),
        extensionRequest: session.extension_request ?? null,
      });
    } catch (err) {
      next(err);
    }
  }
);

async function handleUpsertAnswer(
  req: AuthenticatedRequest,
  res: Parameters<typeof sendSuccess>[0],
  next: (e?: unknown) => void
) {
  try {
    const { sessionId } = req.params as unknown as z.infer<typeof sessionIdParamSchema>;
    const { questionId, selectedOption } = req.body as z.infer<typeof upsertAnswerSchema>;

    const session = await assertSessionAccess(sessionId, req.user);
    if (session.status !== 'IN_PROGRESS') {
      throw new AppError(409, 'SESSION_ALREADY_CLOSED', 'Exam session is not in progress.');
    }

    if (session.extension_request?.status === 'PENDING') {
      throw new AppError(
        403,
        'EXTENSION_PENDING_ANSWERS_LOCKED',
        'Answers are locked while your time extension request is pending proctor review.'
      );
    }

    // Map displayed option choice to canonical database option letter
    let optionMaps: Record<string, AnswerOption[]> = {};
    if (session.option_maps) {
      optionMaps = typeof session.option_maps === 'string'
        ? JSON.parse(session.option_maps)
        : session.option_maps;
    }
    const oMap = optionMaps[String(questionId)];
    const originalLetter = mapDisplayedToOriginalAnswer(selectedOption, oMap);

    await executeSql(
      `INSERT INTO Student_Responses (session_id, question_id, selected_option)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE
         selected_option = VALUES(selected_option),
         answered_at = CURRENT_TIMESTAMP`,
      [sessionId, questionId, originalLetter]
    );

    sendSuccess(res, {
      sessionId,
      questionId,
      selectedOption,
      savedAt: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
}

// PUT /api/sessions/:sessionId/answer (and /responses alias)
sessionsRouter.put(
  '/:sessionId/answer',
  requireAuth,
  requireRole('STUDENT'),
  validate({ params: sessionIdParamSchema, body: upsertAnswerSchema }),
  handleUpsertAnswer
);

sessionsRouter.put(
  '/:sessionId/responses',
  requireAuth,
  requireRole('STUDENT'),
  validate({ params: sessionIdParamSchema, body: upsertAnswerSchema }),
  handleUpsertAnswer
);

// QA Fix (Sub-Phase 11.3): Support POST aliases for answer and response submission
sessionsRouter.post(
  '/:sessionId/answer',
  requireAuth,
  requireRole('STUDENT'),
  validate({ params: sessionIdParamSchema, body: upsertAnswerSchema }),
  handleUpsertAnswer
);

sessionsRouter.post(
  '/:sessionId/response',
  requireAuth,
  requireRole('STUDENT'),
  validate({ params: sessionIdParamSchema, body: upsertAnswerSchema }),
  handleUpsertAnswer
);

sessionsRouter.post(
  '/:sessionId/responses',
  requireAuth,
  requireRole('STUDENT'),
  validate({ params: sessionIdParamSchema, body: upsertAnswerSchema }),
  handleUpsertAnswer
);

// In-memory cache for static Violation_Types
let violationTypesCache: Map<string, ViolationTypeRow> | null = null;

export async function getCachedViolationType(code: string): Promise<ViolationTypeRow | undefined> {
  if (!violationTypesCache) {
    const rows = await queryRows<ViolationTypeRow[]>(
      'SELECT id, code, label, penalty_points, severity, counts_toward_warning_limit FROM Violation_Types'
    );
    violationTypesCache = new Map(rows.map((r) => [r.code.toUpperCase(), r]));
  }
  return violationTypesCache.get(code.toUpperCase());
}

export function invalidateViolationTypesCache(): void {
  violationTypesCache = null;
}

interface CachedExam {
  id: number;
  min_trust_score: number;
  title: string;
}
const examCache = new Map<number, { data: CachedExam; cachedAt: number }>();

export async function getCachedExam(examId: number): Promise<CachedExam | null> {
  const cached = examCache.get(examId);
  if (cached && Date.now() - cached.cachedAt < 60000) {
    return cached.data;
  }
  const rows = await queryRows<(RowDataPacket & CachedExam)[]>(
    'SELECT id, min_trust_score, title FROM Exams WHERE id = ?',
    [examId]
  );
  if (!rows[0]) return null;
  examCache.set(examId, { data: rows[0], cachedAt: Date.now() });
  return rows[0];
}

// POST /api/sessions/:sessionId/violation — rate-limited + 3s debounced + trigger-enforced + warning gated
sessionsRouter.post(
  '/:sessionId/violation',
  requireAuth,
  requireRole('STUDENT'),
  violationRateLimiter,
  validate({ params: sessionIdParamSchema, body: reportViolationSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    const startHr = process.hrtime.bigint();
    const receivedAtIso = new Date().toISOString();
    const timingDebug =
      process.env.DEBUG_PROCTORING === '1' ||
      process.env.DEBUG_VIOLATION_TIMING === '1' ||
      process.env.PROCTOR_TIMING_DEBUG === '1';
    let connection: Awaited<ReturnType<typeof pool.getConnection>> | null = null;
    try {
      const { sessionId } = req.params as unknown as z.infer<typeof sessionIdParamSchema>;
      const body = req.body as z.infer<typeof reportViolationSchema>;
      const code = (body.code ?? body.violationCode ?? '').toUpperCase();
      const headerIdem = req.header('idempotency-key');
      const idempotencyKey = (body.idempotencyKey ?? headerIdem ?? '').trim() || undefined;

      const cachedIdem = getCachedIdempotentViolation(sessionId, idempotencyKey);
      if (cachedIdem) {
        sendSuccess(
          res,
          { ...(cachedIdem.data as Record<string, unknown>), deduplicated: true },
          cachedIdem.status
        );
        return;
      }

      const vType = await getCachedViolationType(code);
      if (!vType) {
        throw new AppError(400, 'INVALID_VIOLATION_CODE', `Unknown violation code: ${code}`);
      }

      const meta = body.evidenceMeta as Record<string, unknown> | undefined;
      const rawSnapshot = body.snapshot || (typeof meta?.snapshot === 'string' ? meta.snapshot : undefined);
      const explicitUrl =
        body.snapshot_url ||
        body.snapshotUrl ||
        (typeof meta?.snapshot_url === 'string' ? meta.snapshot_url : undefined) ||
        (typeof meta?.snapshotUrl === 'string' ? meta.snapshotUrl : undefined);

      // Validate and save snapshot if provided synchronously in request (throws 400 if invalid/oversized)
      const savedSnapshotUrl = explicitUrl
        ? await saveSnapshotImage(sessionId, explicitUrl)
        : rawSnapshot
          ? await saveSnapshotImage(sessionId, rawSnapshot)
          : null;

      if (shouldDebounceViolation(sessionId, code)) {
        const rows = await queryRows<(RowDataPacket & { trust_score: number; status: SessionStatus })[]>(
          `SELECT trust_score, status FROM Exam_Sessions WHERE id = ? LIMIT 1`,
          [sessionId]
        );
        const currScore = rows[0]?.trust_score ?? 100;
        const currStatus = rows[0]?.status ?? 'IN_PROGRESS';
        sendSuccess(res, {
          sessionId,
          code,
          debounced: true,
          trust_score: currScore,
          trustScore: currScore,
          status: currStatus,
        });
        return;
      }

      connection = await pool.getConnection();
      await connection.beginTransaction();

      // Row-lock only the examinee's session row using primary key (no join, no cross-table lock contention)
      const [lockedRows] = await connection.execute<ExamSessionRow[]>(
        `SELECT id, exam_id, student_id, trust_score, status, pending_warning_log_id,
                warning_count, max_behavior_warnings, behavior_warning_count, termination_reason,
                accommodation_mode, last_warning_ack_at,
                TIMESTAMPDIFF(SECOND, last_warning_ack_at, NOW()) AS seconds_since_ack
           FROM Exam_Sessions
          WHERE id = ?
          FOR UPDATE`,
        [sessionId]
      );
      const lockedSession = lockedRows[0];
      if (!lockedSession) {
        await connection.rollback();
        throw new AppError(404, 'SESSION_NOT_FOUND', 'Exam session not found.');
      }

      if (req.user!.role === 'STUDENT' && Number(lockedSession.student_id) !== Number(req.user!.sub)) {
        await connection.rollback();
        throw new AppError(403, 'FORBIDDEN', 'You do not have access to this exam session.');
      }

      if (lockedSession.status !== 'IN_PROGRESS') {
        await connection.rollback();
        sendSuccess(res, {
          ignored: true,
          reason: 'SESSION_NOT_IN_PROGRESS',
          sessionId,
          status: lockedSession.status,
          trust_score: lockedSession.trust_score,
        });
        return;
      }

      // Concurrency check on warning gate
      if (lockedSession.pending_warning_log_id !== null && lockedSession.pending_warning_log_id !== undefined) {
        await connection.rollback();
        sendSuccess(res, {
          ignored: true,
          reason: 'WARNING_PENDING',
          sessionId,
          code: vType.code,
          trust_score: lockedSession.trust_score,
          status: lockedSession.status,
          pendingWarningLogId: lockedSession.pending_warning_log_id,
        });
        return;
      }

      const countsTowardLimit = Boolean(vType.counts_toward_warning_limit);
      const graceSeconds = countsTowardLimit
        ? await getBehaviorWarningGraceSeconds()
        : (env.WARNING_GRACE_SECONDS ?? 5);
      const lockedSinceAck =
        lockedSession.seconds_since_ack !== null && lockedSession.seconds_since_ack !== undefined
          ? Number(lockedSession.seconds_since_ack)
          : lockedSession.last_warning_ack_at
            ? (Date.now() - new Date(lockedSession.last_warning_ack_at).getTime()) / 1000
            : null;

      if (lockedSinceAck !== null && lockedSinceAck >= 0 && lockedSinceAck < graceSeconds) {
        await connection.rollback();
        sendSuccess(res, {
          ignored: true,
          reason: 'WARNING_GRACE',
          sessionId,
          code: vType.code,
          trust_score: lockedSession.trust_score,
          status: lockedSession.status,
          graceSecondsRemaining: Math.max(0, Math.ceil(graceSeconds - lockedSinceAck)),
        });
        return;
      }

      // Fetch static exam metadata from in-memory cache
      const exam = await getCachedExam(lockedSession.exam_id);
      const minTrustScore = exam?.min_trust_score ?? 50;

      const evidencePayload = JSON.stringify({
        ...(body.evidenceMeta ?? {}),
        ...(savedSnapshotUrl ? { snapshot_url: savedSnapshotUrl, snapshotUrl: savedSnapshotUrl } : {}),
      });

      const initialSnapshotStatus =
        savedSnapshotUrl
          ? 'CAPTURED'
          : (body.snapshotStatus ?? body.snapshot_status ?? null);

      // Insert proctoring log (triggers ACID deduction on Exam_Sessions)
      const [insertResult] = await connection.execute<ResultSetHeader>(
        `INSERT INTO Proctoring_Logs (session_id, violation_type_id, evidence_meta, snapshot_url, snapshot_status)
         VALUES (?, ?, ?, ?, ?)`,
        [sessionId, vType.id, evidencePayload, savedSnapshotUrl, initialSnapshotStatus]
      );
      const logId = insertResult.insertId;

      // Advisory-only accommodation: log event for proctor visibility, but restore score/status (no warning, no termination)
      if (lockedSession.accommodation_mode === 'ADVISORY_ONLY' && countsTowardLimit) {
        await connection.execute(
          `UPDATE Exam_Sessions
              SET trust_score = ?,
                  status = ?
            WHERE id = ?`,
          [lockedSession.trust_score, lockedSession.status, sessionId]
        );
        await connection.commit();
        connection.release();
        connection = null;

        const advisoryPayload = {
          logId,
          code: vType.code,
          advisoryOnly: true,
          penaltyApplied: 0,
          trust_score: lockedSession.trust_score,
          trustScore: lockedSession.trust_score,
          minTrustScore,
          status: lockedSession.status,
          max_behavior_warnings: null,
          behavior_warning_count: Number(lockedSession.behavior_warning_count ?? 0),
          debounced: false,
        };
        setCachedIdempotentViolation(sessionId, idempotencyKey, 201, advisoryPayload);
        sendSuccess(res, advisoryPayload, 201);
        return;
      }

      // Deterministically derive updated trust score, behavior warning budget, and status
      const newTrustScore = Math.max(0, lockedSession.trust_score - vType.penalty_points);
      const maxBehaviorWarnings =
        lockedSession.max_behavior_warnings !== null && lockedSession.max_behavior_warnings !== undefined
          ? Number(lockedSession.max_behavior_warnings)
          : null;
      const currentBehaviorCount = Number(lockedSession.behavior_warning_count ?? 0);
      const behaviorLimitReached =
        countsTowardLimit && maxBehaviorWarnings !== null && currentBehaviorCount >= maxBehaviorWarnings;
      const nextBehaviorCount =
        countsTowardLimit && !behaviorLimitReached ? currentBehaviorCount + 1 : currentBehaviorCount;
      const warningText =
        countsTowardLimit && maxBehaviorWarnings !== null && !behaviorLimitReached
          ? `Warning ${nextBehaviorCount} of ${maxBehaviorWarnings}`
          : null;

      const isTrustTerminated = newTrustScore < minTrustScore;
      const isTerminated = isTrustTerminated || behaviorLimitReached;
      const terminationReason = behaviorLimitReached
        ? 'BEHAVIOR_WARNING_LIMIT'
        : isTrustTerminated
          ? 'TRUST_SCORE_BELOW_MIN'
          : null;
      const newStatus: SessionStatus = isTerminated ? 'TERMINATED_CHEATING' : lockedSession.status;

      const signedSnapshotUrl = savedSnapshotUrl ? generateSignedSnapshotUrl(savedSnapshotUrl, logId) : null;

      const basePayload = {
        logId,
        sessionId,
        examId: lockedSession.exam_id,
        examTitle: exam?.title,
        studentId: lockedSession.student_id,
        studentName: req.user!.fullName,
        violationCode: vType.code,
        violationLabel: vType.label,
        severity: vType.severity,
        penaltyApplied: vType.penalty_points,
        trust_score: newTrustScore,
        trustScore: newTrustScore,
        minTrustScore,
        status: newStatus,
        sessionStatus: newStatus,
        max_behavior_warnings: maxBehaviorWarnings,
        maxBehaviorWarnings,
        behavior_warning_count: nextBehaviorCount,
        behaviorWarningCount: nextBehaviorCount,
        termination_reason: terminationReason,
        terminationReason,
        warningText,
        snapshot_url: signedSnapshotUrl ?? savedSnapshotUrl,
        snapshotUrl: signedSnapshotUrl ?? savedSnapshotUrl,
        snapshotStatus: initialSnapshotStatus,
        snapshot_status: initialSnapshotStatus,
        occurredAt: new Date().toISOString(),
      };

      if (newStatus === 'TERMINATED_CHEATING') {
        await connection.execute(
          `UPDATE Exam_Sessions
              SET status = 'TERMINATED_CHEATING',
                  termination_reason = ?,
                  ended_at = COALESCE(ended_at, NOW()),
                  pending_warning_log_id = NULL
            WHERE id = ?`,
          [terminationReason, sessionId]
        );

        await connection.commit();
        connection.release();
        connection = null;

        const [resultSets] = await pool.query<RowDataPacket[][]>(
          'CALL sp_SubmitAndGradeExam(?, ?)',
          [sessionId, 'AUTO_TERMINATED']
        );
        const gradedResult = resultSets[0]?.[0] ?? null;

        const termResponseData = {
          logId,
          code: vType.code,
          penaltyApplied: vType.penalty_points,
          trust_score: newTrustScore,
          trustScore: newTrustScore,
          minTrustScore,
          status: newStatus,
          max_behavior_warnings: maxBehaviorWarnings,
          maxBehaviorWarnings,
          behavior_warning_count: nextBehaviorCount,
          behaviorWarningCount: nextBehaviorCount,
          termination_reason: terminationReason,
          terminationReason,
          snapshot_url: signedSnapshotUrl ?? savedSnapshotUrl,
          snapshotUrl: signedSnapshotUrl ?? savedSnapshotUrl,
          debounced: false,
          result: gradedResult,
        };
        setCachedIdempotentViolation(sessionId, idempotencyKey, 201, termResponseData);

        sendSuccess(res, termResponseData, 201);

        // Async socket broadcast via setImmediate
        setImmediate(() => {
          emitViolationNew(lockedSession.student_id, sessionId, basePayload, {
            sessionId,
            trust_score: newTrustScore,
            status: newStatus,
          });

          emitSessionTerminated(
            lockedSession.student_id,
            sessionId,
            { ...basePayload, reason: terminationReason ?? vType.code, result: gradedResult },
            {
              sessionId,
              trust_score: newTrustScore,
              status: newStatus,
              reason: terminationReason ?? vType.code,
            }
          );
          if (timingDebug) {
            const publishedMs = Number(process.hrtime.bigint() - startHr) / 1e6;
            console.info('[ViolationTiming]', {
              sessionId,
              code: vType.code,
              idempotencyKey,
              terminated: true,
              terminationReason,
              publishedMs: Number(publishedMs.toFixed(2)),
            });
          }
        });
        return;
      }

      // Generate human-friendly warning message
      const warningMessages: Record<string, string> = {
        PHONE_DETECTED: 'Mobile phone visible in camera frame. Keep all mobile devices out of view.',
        VOICE_DETECTED: 'Sustained speech detected on microphone. Maintain a quiet testing environment.',
        MULTIPLE_FACES: 'Multiple faces detected in camera feed. Ensure you are alone during the assessment.',
        NO_FACE: 'No face detected in camera view. Ensure your camera is centered and unobstructed.',
        TAB_SWITCH: 'Tab or window switch detected. Please remain on the exam screen.',
        FULLSCREEN_EXIT: 'Full-screen mode exited. Return to full-screen mode immediately.',
        COPY_PASTE: 'Clipboard copy or paste attempt intercepted. External copying is prohibited.',
        DEVTOOLS_OPEN: 'Developer tools detected. Close inspect and devtools immediately.',
        HEAD_TURN_LEFT: 'Head turned left away from the screen. Keep your eyes focused on the exam.',
        HEAD_TURN_RIGHT: 'Head turned right away from the screen. Keep your eyes focused on the exam.',
        HEAD_LOOK_UP: 'Head tilted upward away from the screen. Keep your eyes focused on the exam.',
        HEAD_LOOK_DOWN: 'Head tilted downward away from the screen. Keep your eyes focused on the exam.',
        LIP_MOVEMENT: 'Lip movement detected. Do not speak or mouth answers during the exam.',
      };
      const baseWarningMessage =
        warningMessages[vType.code] ?? `${vType.label}: Violation detected. Please adhere to proctoring guidelines.`;
      const warningMessage = warningText ? `${warningText}: ${baseWarningMessage}` : baseWarningMessage;

      const [warningInsert] = await connection.execute<ResultSetHeader>(
        `INSERT INTO Session_Warnings (session_id, log_id, violation_code, message, penalty_points, trust_score_after, issued_at)
         VALUES (?, ?, ?, ?, ?, ?, NOW())`,
        [sessionId, logId, vType.code, warningMessage, vType.penalty_points, newTrustScore]
      );
      const warningId = warningInsert.insertId;

      await connection.execute(
        `UPDATE Exam_Sessions
            SET pending_warning_log_id = ?,
                warning_count = warning_count + 1,
                behavior_warning_count = behavior_warning_count + ?
          WHERE id = ?`,
        [logId, countsTowardLimit ? 1 : 0, sessionId]
      );

      await connection.commit();
      connection.release();
      connection = null;
      const committedMs = Number(process.hrtime.bigint() - startHr) / 1e6;

      const newWarningCount = (lockedSession.warning_count ?? 0) + 1;
      const warningPayload = {
        warningId,
        sessionId,
        logId,
        violationCode: vType.code,
        violationLabel: vType.label,
        message: warningMessage,
        warningText,
        penaltyPoints: vType.penalty_points,
        trustScoreAfter: newTrustScore,
        warningCount: newWarningCount,
        maxBehaviorWarnings,
        behaviorWarningCount: nextBehaviorCount,
        issuedAt: new Date().toISOString(),
        snapshot_url: signedSnapshotUrl ?? savedSnapshotUrl,
        snapshotUrl: signedSnapshotUrl ?? savedSnapshotUrl,
      };

      const elapsedMs = Number(process.hrtime.bigint() - startHr) / 1e6;
      res.setHeader('X-Response-Time-Ms', elapsedMs.toFixed(2));

      const responseData = {
        logId,
        code: vType.code,
        penaltyApplied: vType.penalty_points,
        trust_score: newTrustScore,
        trustScore: newTrustScore,
        minTrustScore,
        status: newStatus,
        max_behavior_warnings: maxBehaviorWarnings,
        maxBehaviorWarnings,
        behavior_warning_count: nextBehaviorCount,
        behaviorWarningCount: nextBehaviorCount,
        termination_reason: terminationReason,
        terminationReason,
        warningText,
        snapshot_url: signedSnapshotUrl ?? savedSnapshotUrl,
        snapshotUrl: signedSnapshotUrl ?? savedSnapshotUrl,
        debounced: false,
        serverElapsedMs: elapsedMs,
        warning: warningPayload,
      };
      setCachedIdempotentViolation(sessionId, idempotencyKey, 201, responseData);

      // Respond before emitting to sockets
      sendSuccess(res, responseData, 201);

      // Async broadcast via setImmediate
      setImmediate(() => {
        emitViolationNew(lockedSession.student_id, sessionId, basePayload, {
          sessionId,
          trust_score: newTrustScore,
          status: newStatus,
        });

        emitWarningIssued(lockedSession.student_id, sessionId, warningPayload);
        if (timingDebug) {
          const publishedMs = Number(process.hrtime.bigint() - startHr) / 1e6;
          console.info('[ViolationTiming]', {
            sessionId,
            code: vType.code,
            idempotencyKey,
            eventTime: body.clientTimestamp ?? (meta?.timestamp as string | undefined) ?? null,
            receivedAt: receivedAtIso,
            committedMs: Number(committedMs.toFixed(2)),
            publishedMs: Number(publishedMs.toFixed(2)),
          });
        }
      });
    } catch (err) {
      if (connection) {
        await connection.rollback().catch(() => { });
      }
      next(err);
    } finally {
      if (connection) {
        connection.release();
      }
    }
  }
);

// POST /api/sessions/:sessionId/warnings/:warningId/ack — student acknowledgment
sessionsRouter.post(
  '/:sessionId/warnings/:warningId/ack',
  requireAuth,
  requireRole('STUDENT'),
  validate({ params: warningIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    let connection: Awaited<ReturnType<typeof pool.getConnection>> | null = null;
    try {
      const { sessionId, warningId } = req.params as unknown as z.infer<typeof warningIdParamSchema>;
      const session = await assertSessionAccess(sessionId, req.user);

      connection = await pool.getConnection();
      await connection.beginTransaction();

      const [warnings] = await connection.query<SessionWarningRow[]>(
        'SELECT * FROM Session_Warnings WHERE warning_id = ? AND session_id = ? FOR UPDATE',
        [warningId, sessionId]
      );
      const warning = warnings[0];
      if (!warning) {
        await connection.rollback();
        throw new AppError(404, 'WARNING_NOT_FOUND', 'Warning not found for this exam session.');
      }

      const ackViolationType = warning.violation_code
        ? await getCachedViolationType(String(warning.violation_code))
        : undefined;
      const countsTowardLimit = Boolean(ackViolationType?.counts_toward_warning_limit);
      const graceSeconds = countsTowardLimit
        ? await getBehaviorWarningGraceSeconds()
        : (env.WARNING_GRACE_SECONDS ?? 5);

      if (warning.acknowledged_at) {
        await connection.rollback();
        sendSuccess(res, {
          acknowledged: true,
          alreadyAcknowledged: true,
          warningId: warning.warning_id,
          acknowledgedAt: warning.acknowledged_at,
          graceSeconds,
        });
        return;
      }

      await connection.query(
        'UPDATE Session_Warnings SET acknowledged_at = NOW() WHERE warning_id = ?',
        [warningId]
      );

      await connection.query(
        `UPDATE Exam_Sessions
            SET pending_warning_log_id = NULL,
                last_warning_ack_at = NOW()
          WHERE id = ?`,
        [sessionId]
      );

      await connection.commit();

      const ackedAt = new Date().toISOString();
      const ackPayload = {
        warningId,
        sessionId,
        acknowledgedAt: ackedAt,
        graceSeconds,
      };

      emitWarningAcked(session.student_id, sessionId, ackPayload);

      sendSuccess(res, {
        acknowledged: true,
        warningId,
        acknowledgedAt: ackedAt,
        graceSeconds,
      });
    } catch (err) {
      if (connection) {
        await connection.rollback().catch(() => { });
      }
      next(err);
    } finally {
      if (connection) {
        connection.release();
      }
    }
  }
);

// GET /api/sessions/:sessionId/warnings — list session warning history
sessionsRouter.get(
  '/:sessionId/warnings',
  requireAuth,
  validate({ params: sessionIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { sessionId } = req.params as unknown as z.infer<typeof sessionIdParamSchema>;
      await assertSessionAccess(sessionId, req.user);

      const rows = await queryRows<SessionWarningRow[]>(
        `SELECT sw.warning_id, sw.session_id, sw.log_id, sw.violation_code, sw.message,
                sw.penalty_points, sw.trust_score_after, sw.issued_at, sw.acknowledged_at,
                pl.snapshot_url, pl.snapshot_status
           FROM Session_Warnings sw
           LEFT JOIN Proctoring_Logs pl ON pl.id = sw.log_id
          WHERE sw.session_id = ?
          ORDER BY sw.warning_id ASC`,
        [sessionId]
      );

      const mapped = rows.map((w) => {
        const rawSnap = (w as unknown as { snapshot_url?: string | null }).snapshot_url;
        const signedSnap = generateSignedSnapshotUrl(rawSnap, w.log_id);
        return {
          ...w,
          snapshot_url: signedSnap ?? rawSnap ?? null,
          snapshotUrl: signedSnap ?? rawSnap ?? null,
        };
      });

      sendSuccess(res, mapped);
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/sessions/:sessionId/heartbeat
sessionsRouter.post(
  '/:sessionId/heartbeat',
  requireAuth,
  requireRole('STUDENT'),
  validate({ params: sessionIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { sessionId } = req.params as unknown as z.infer<typeof sessionIdParamSchema>;
      await enforceLazyTimeouts({ sessionId });
      const session = await assertSessionAccess(sessionId, req.user);

      if (session.status !== 'IN_PROGRESS') {
        sendSuccess(res, {
          sessionId: session.id,
          status: session.status,
          trustScore: session.trust_score,
          secondsRemaining: 0,
          extensionRequest: session.extension_request ?? null,
        });
        return;
      }

      await executeSql('UPDATE Exam_Sessions SET last_heartbeat_at = NOW(), last_seen_at = NOW() WHERE id = ?', [
        sessionId,
      ]);

      const refreshed = await assertSessionAccess(sessionId, req.user);
      const remaining = Number(refreshed.seconds_remaining ?? 0);

      if (remaining <= 0 && refreshed.status === 'IN_PROGRESS') {
        const maxExt = Number(refreshed.max_extension_mins ?? 0);
        const extReq = refreshed.extension_request;

        // If an extension request is pending:
        if (extReq && extReq.status === 'PENDING') {
          const [ageRows] = await queryRows<RowDataPacket[]>(
            `SELECT TIMESTAMPDIFF(SECOND, created_at, NOW()) AS age_secs
               FROM Time_Extension_Requests
              WHERE request_id = ? LIMIT 1`,
            [extReq.request_id]
          );
          const ageSecs = Number(ageRows[0]?.age_secs ?? 0);
          if (ageSecs < 180) {
            // Still pending and unexpired: answers locked, don't auto-timeout
            sendSuccess(res, {
              sessionId,
              status: refreshed.status,
              trustScore: refreshed.trust_score,
              secondsRemaining: 0,
              extensionPending: true,
              extensionRequest: extReq,
            });
            return;
          }
          // Expired (>= 180s): mark expired
          await executeSql(
            "UPDATE Time_Extension_Requests SET status = 'EXPIRED' WHERE request_id = ?",
            [extReq.request_id]
          );
        } else if (maxExt > 0 && !extReq) {
          // No extension request made yet and extensions are permitted:
          // Give grace window from deadline for student to interact with modal
          const graceSecs = env.EXTENSION_GRACE_SECONDS ?? 180;
          const [overdueRows] = await queryRows<RowDataPacket[]>(
            `SELECT TIMESTAMPDIFF(SECOND, server_deadline, NOW()) AS overdue_secs
               FROM Exam_Sessions WHERE id = ? LIMIT 1`,
            [sessionId]
          );
          const overdueSecs = Number(overdueRows[0]?.overdue_secs ?? 0);
          if (overdueSecs <= graceSecs) {
            sendSuccess(res, {
              sessionId,
              status: refreshed.status,
              trustScore: refreshed.trust_score,
              secondsRemaining: 0,
              inGraceWindow: true,
              graceSecondsRemaining: Math.max(0, graceSecs - overdueSecs),
              extensionEligible: true,
              extensionRequest: null,
            });
            return;
          }
        }

        const [resultSets] = await pool.query<RowDataPacket[][]>(
          'CALL sp_SubmitAndGradeExam(?, ?)',
          [sessionId, 'TIMEOUT']
        );
        const graded = resultSets[0]?.[0];

        emitExamSubmitted(
          refreshed.student_id,
          sessionId,
          { sessionId, status: 'TIMED_OUT', trust_score: refreshed.trust_score, result: graded },
          { sessionId, trust_score: refreshed.trust_score, status: 'TIMED_OUT', result: graded }
        );

        sendSuccess(res, {
          sessionId,
          status: 'TIMED_OUT',
          trustScore: refreshed.trust_score,
          secondsRemaining: 0,
          result: graded,
        });
        return;
      }

      sendSuccess(res, {
        sessionId,
        status: refreshed.status,
        trustScore: refreshed.trust_score,
        secondsRemaining: remaining,
        secondsLeft: remaining,
        maxExtensionMins: Number(refreshed.max_extension_mins ?? 0),
        inGraceWindow: Boolean(refreshed.in_grace_window),
        extensionRequest: refreshed.extension_request ?? null,
      });
    } catch (err) {
      next(err);
    }
  }
);

const requestExtensionSchema = z.object({
  requestedMinutes: z.coerce.number().int().min(1, 'Requested minutes must be at least 1').max(120, 'Requested minutes cannot exceed 120'),
  reason: z.string().trim().max(255, 'Reason cannot exceed 255 characters').optional().nullable(),
});

// POST /api/sessions/:sessionId/extension (STUDENT)
sessionsRouter.post(
  ['/:sessionId/extension', '/:sessionId/extensions'],
  requireAuth,
  requireRole('STUDENT'),
  validate({ params: sessionIdParamSchema, body: requestExtensionSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    const connection = await pool.getConnection();
    try {
      const { sessionId } = req.params as unknown as z.infer<typeof sessionIdParamSchema>;
      const body = req.body as z.infer<typeof requestExtensionSchema>;
      const graceSeconds = env.EXTENSION_GRACE_SECONDS ?? 180;

      await connection.beginTransaction();

      // Row-lock session to prevent race condition with cron or submit
      const [sessRows] = await connection.query<ExamSessionRow[]>(
        `SELECT es.*, e.title AS exam_title, e.duration_minutes, e.min_trust_score, e.max_extension_mins,
                GREATEST(0, TIMESTAMPDIFF(SECOND, NOW(), es.server_deadline)) AS seconds_remaining,
                TIMESTAMPDIFF(SECOND, es.server_deadline, NOW()) AS seconds_overdue
           FROM Exam_Sessions es
           JOIN Exams e ON e.id = es.exam_id
          WHERE es.id = ?
          FOR UPDATE`,
        [sessionId]
      );

      const session = sessRows[0];
      if (!session) {
        await connection.rollback();
        throw new AppError(404, 'SESSION_NOT_FOUND', 'Exam session not found.');
      }

      if (req.user!.role === 'STUDENT' && session.student_id !== req.user!.sub) {
        await connection.rollback();
        throw new AppError(403, 'FORBIDDEN', 'You do not have access to this exam session.');
      }

      // Specific terminal/non-in-progress status error handling
      if (session.status === 'TIMED_OUT') {
        await connection.rollback();
        throw new AppError(
          400,
          'SESSION_TIMED_OUT',
          'Your exam session has already timed out. Time extensions can no longer be requested.'
        );
      }
      if (session.status === 'SUBMITTED') {
        await connection.rollback();
        throw new AppError(
          400,
          'SESSION_ALREADY_SUBMITTED',
          'Your exam session has already been submitted.'
        );
      }
      if (session.status === 'TERMINATED_CHEATING') {
        await connection.rollback();
        throw new AppError(
          400,
          'SESSION_TERMINATED',
          'Exam session terminated due to proctoring violation. Extensions are prohibited.'
        );
      }
      if (session.status !== 'IN_PROGRESS') {
        await connection.rollback();
        throw new AppError(
          400,
          'SESSION_NOT_IN_PROGRESS',
          `Cannot request time extension for an exam that is not in progress (current status: ${session.status}).`
        );
      }

      const maxExt = Number(session.max_extension_mins ?? 30);
      if (maxExt <= 0) {
        await connection.rollback();
        throw new AppError(400, 'EXTENSIONS_DISABLED', 'Time extensions are not permitted for this examination.');
      }

      if (body.requestedMinutes > maxExt) {
        await connection.rollback();
        throw new AppError(
          400,
          'EXCEEDS_MAX_EXTENSION',
          `Requested extension (${body.requestedMinutes}m) exceeds the maximum allowed extension of ${maxExt}m.`
        );
      }

      // Extension window check: remaining <= 10 mins (600s) OR within grace window (overdue <= graceSeconds)
      const remainingSecs = Number(session.seconds_remaining ?? 0);
      const overdueSecs = Number(session.seconds_overdue ?? 0);
      const inGrace = overdueSecs >= 0 && overdueSecs <= graceSeconds;
      const eligibleByTime = remainingSecs <= 600 || inGrace;

      if (!eligibleByTime) {
        await connection.rollback();
        throw new AppError(
          400,
          'NOT_ELIGIBLE_FOR_EXTENSION',
          'Time extension can only be requested when 10 minutes or less remain, or during the grace window.'
        );
      }

      // Check existing extension request row-locked
      const [extRows] = await connection.query<TimeExtensionRequestRow[]>(
        `SELECT request_id, status FROM Time_Extension_Requests WHERE session_id = ? FOR UPDATE`,
        [sessionId]
      );
      if (extRows.length > 0) {
        await connection.rollback();
        throw new AppError(
          409,
          'EXTENSION_ALREADY_REQUESTED',
          'An extension request has already been submitted for this exam session.'
        );
      }

      const reasonText = body.reason?.trim() || null;
      const [insertRes] = await connection.query<ResultSetHeader>(
        `INSERT INTO Time_Extension_Requests (session_id, requested_minutes, reason, status)
         VALUES (?, ?, ?, 'PENDING')`,
        [sessionId, body.requestedMinutes, reasonText]
      );
      const requestId = insertRes.insertId;

      if (overdueSecs >= 0 && !session.time_expired_at) {
        await connection.query(
          `UPDATE Exam_Sessions SET time_expired_at = COALESCE(time_expired_at, server_deadline, NOW()) WHERE id = ?`,
          [sessionId]
        );
      }

      await connection.commit();

      const userEmail = req.user!.email;
      const userName = req.user!.fullName;

      emitExtensionRequested({
        requestId,
        sessionId,
        studentId: session.student_id,
        studentName: userName,
        studentEmail: userEmail,
        examId: session.exam_id,
        examTitle: session.exam_title,
        trustScore: session.trust_score,
        requestedMinutes: body.requestedMinutes,
        reason: reasonText,
        createdAt: new Date().toISOString(),
        inGraceWindow: inGrace,
      });

      sendSuccess(
        res,
        {
          requestId,
          sessionId,
          requestedMinutes: body.requestedMinutes,
          reason: reasonText,
          status: 'PENDING',
          createdAt: new Date().toISOString(),
          inGraceWindow: inGrace,
        },
        201
      );
    } catch (err) {
      await connection.rollback().catch(() => { });
      next(err);
    } finally {
      connection.release();
    }
  }
);

// POST /api/sessions/:sessionId/submit — transactional grading via sp_SubmitAndGradeExam
sessionsRouter.post(
  '/:sessionId/submit',
  requireAuth,
  requireRole('STUDENT'),
  validate({ params: sessionIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { sessionId } = req.params as unknown as z.infer<typeof sessionIdParamSchema>;
      await enforceLazyTimeouts({ sessionId });
      const session = await assertSessionAccess(sessionId, req.user);

      // Expire pending extension request if submitting
      await executeSql(
        "UPDATE Time_Extension_Requests SET status = 'EXPIRED' WHERE session_id = ? AND status = 'PENDING'",
        [sessionId]
      );

      const [resultSets] = await pool.query<RowDataPacket[][]>(
        'CALL sp_SubmitAndGradeExam(?, ?)',
        [sessionId, 'STUDENT_SUBMIT']
      );
      const result = resultSets[0]?.[0];
      const finalStatus = String(result?.session_status ?? 'SUBMITTED');
      const finalTrust = Number(result?.final_trust_score ?? session.trust_score);

      emitExamSubmitted(
        session.student_id,
        sessionId,
        {
          sessionId,
          examId: session.exam_id,
          examTitle: session.exam_title,
          studentId: session.student_id,
          studentName: req.user?.fullName,
          status: finalStatus,
          trust_score: finalTrust,
          result,
        },
        {
          sessionId,
          examTitle: session.exam_title,
          studentName: req.user?.fullName,
          trust_score: finalTrust,
          status: finalStatus,
          result,
        }
      );

      // QA Fix (Sub-Phase 11.3): Return result payload directly and with result property alias
      sendSuccess(res, { ...(result ?? {}), result });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/sessions/:sessionId/result
sessionsRouter.get(
  '/:sessionId/result',
  requireAuth,
  validate({ params: sessionIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { sessionId } = req.params as unknown as z.infer<typeof sessionIdParamSchema>;
      await enforceLazyTimeouts({ sessionId });
      const session = await assertSessionAccess(sessionId, req.user);

      const results = await queryRows<ResultRow[]>(
        `SELECT r.*, e.title AS exam_title, e.min_trust_score, u.full_name AS student_name, u.email AS student_email
           FROM Results r
           JOIN Exam_Sessions es ON es.id = r.session_id
           JOIN Exams e ON e.id = es.exam_id
           JOIN Users u ON u.id = es.student_id
          WHERE r.session_id = ?
          LIMIT 1`,
        [sessionId]
      );

      if (!results[0]) {
        throw new AppError(404, 'RESULT_NOT_READY', 'Exam result has not been graded yet.');
      }

      const violations = await queryRows<RowDataPacket[]>(
        `SELECT log_id, violation_code, violation_label, severity, penalty_applied,
                occurred_at, proctor_review_status, review_notes, snapshot_url, snapshot_status
           FROM vw_ViolationAuditReport
          WHERE session_id = ?
          ORDER BY occurred_at DESC`,
        [sessionId]
      );

      const mappedViolations = violations.map((v) => {
        const rawSnap = v.snapshot_url as string | null | undefined;
        const signedSnap = generateSignedSnapshotUrl(rawSnap, v.log_id as number);
        return {
          ...v,
          snapshot_url: signedSnap ?? rawSnap ?? null,
          snapshotUrl: signedSnap ?? rawSnap ?? null,
        };
      });

      sendSuccess(res, {
        session,
        result: results[0],
        violations: mappedViolations,
      });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/sessions/:sessionId/scorecard (PROCTOR | ADMIN)
sessionsRouter.get(
  '/:sessionId/scorecard',
  requireAuth,
  requireRole('PROCTOR', 'ADMIN'),
  validate({ params: sessionIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { sessionId } = req.params as unknown as z.infer<typeof sessionIdParamSchema>;
      const scorecard = await getSessionScorecard(sessionId);
      if (!scorecard) {
        throw new AppError(404, 'SESSION_NOT_FOUND', 'Exam session not found.');
      }
      sendSuccess(res, scorecard);
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/sessions/:sessionId/timeline (PROCTOR | ADMIN)
sessionsRouter.get(
  '/:sessionId/timeline',
  requireAuth,
  requireRole('PROCTOR', 'ADMIN'),
  validate({ params: sessionIdParamSchema }),
  async (req, res, next) => {
    try {
      const { sessionId } = req.params as unknown as z.infer<typeof sessionIdParamSchema>;
      const monitors = await queryRows<RowDataPacket[]>(
        'SELECT * FROM vw_ProctorLiveMonitor WHERE session_id = ? LIMIT 1',
        [sessionId]
      );
      if (!monitors[0]) {
        throw new AppError(404, 'SESSION_NOT_FOUND', 'Exam session not found.');
      }

      const logs = await queryRows<RowDataPacket[]>(
        `SELECT *
           FROM vw_ViolationAuditReport
          WHERE session_id = ?
          ORDER BY occurred_at ASC, log_id ASC`,
        [sessionId]
      );

      const extensions = await queryRows<RowDataPacket[]>(
        `SELECT ter.*, u.full_name AS decided_by_name
           FROM Time_Extension_Requests ter
           LEFT JOIN Users u ON u.id = ter.decided_by
          WHERE ter.session_id = ?
          ORDER BY ter.created_at ASC`,
        [sessionId]
      );

      sendSuccess(res, {
        session: monitors[0],
        timeline: logs,
        extensions,
      });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/sessions/:sessionId/force-terminate (PROCTOR | ADMIN)
sessionsRouter.post(
  '/:sessionId/force-terminate',
  requireAuth,
  requireRole('PROCTOR', 'ADMIN'),
  validate({ params: sessionIdParamSchema, body: forceTerminateSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { sessionId } = req.params as unknown as z.infer<typeof sessionIdParamSchema>;
      const { reason } = req.body as z.infer<typeof forceTerminateSchema>;

      const sessions = await queryRows<ExamSessionRow[]>(
        'SELECT * FROM Exam_Sessions WHERE id = ? LIMIT 1',
        [sessionId]
      );
      const session = sessions[0];
      if (!session) {
        throw new AppError(404, 'SESSION_NOT_FOUND', 'Exam session not found.');
      }
      if (session.status !== 'IN_PROGRESS') {
        throw new AppError(409, 'SESSION_ALREADY_CLOSED', 'Session is already closed.');
      }

      await executeSql(
        `UPDATE Exam_Sessions
            SET status = 'TERMINATED_CHEATING',
                ended_at = NOW()
          WHERE id = ? AND status = 'IN_PROGRESS'`,
        [sessionId]
      );

      const [resultSets] = await pool.query<RowDataPacket[][]>(
        'CALL sp_SubmitAndGradeExam(?, ?)',
        [sessionId, 'PROCTOR_FORCE_TERMINATE']
      );
      const graded = resultSets[0]?.[0] ?? null;

      emitSessionTerminated(
        session.student_id,
        sessionId,
        {
          sessionId,
          examId: session.exam_id,
          studentId: session.student_id,
          trust_score: session.trust_score,
          status: 'TERMINATED_CHEATING',
          reason,
          terminatedBy: req.user!.fullName,
          result: graded,
        },
        {
          sessionId,
          trust_score: session.trust_score,
          status: 'TERMINATED_CHEATING',
          reason,
        }
      );

      sendSuccess(res, {
        sessionId,
        status: 'TERMINATED_CHEATING',
        reason,
        result: graded,
      });
    } catch (err) {
      next(err);
    }
  }
);
