import { Router } from 'express';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { executeSql, queryRows } from '../config/db.js';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { emitSessionUpdate, emitSnapshotReady } from '../realtime/index.js';
import { notifyStudent } from '../services/notificationService.js';
import { generateSignedSnapshotUrl } from '../services/snapshotSigner.js';
import { saveSnapshotImage } from './sessions.routes.js';
import { AppError } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';

export const logsRouter = Router();

const logIdParamSchema = z.object({
  logId: z.coerce.number().int().positive(),
});

const snapshotStatusEnum = z.enum([
  'CAPTURED',
  'CAMERA_UNAVAILABLE',
  'CAPTURE_FAILED',
  'UPLOAD_FAILED',
  'NOT_APPLICABLE',
]);

const snapshotBodySchema = z
  .object({
    snapshot: z.string().trim().min(1, 'Snapshot content cannot be empty').optional(),
    snapshotStatus: snapshotStatusEnum.optional(),
    snapshot_status: snapshotStatusEnum.optional(),
  })
  .refine((v) => Boolean(v.snapshot || v.snapshotStatus || v.snapshot_status), {
    message: 'Either snapshot or snapshotStatus is required.',
  });

// PATCH /api/logs/:logId/snapshot (STUDENT owner or PROCTOR/ADMIN)
logsRouter.patch(
  '/:logId/snapshot',
  requireAuth,
  validate({ params: logIdParamSchema, body: snapshotBodySchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { logId } = req.params as unknown as z.infer<typeof logIdParamSchema>;
      const { snapshot, snapshotStatus, snapshot_status } = req.body as z.infer<typeof snapshotBodySchema>;
      const requestedStatus = snapshotStatus ?? snapshot_status ?? null;

      const rows = await queryRows<RowDataPacket[]>(
        `SELECT pl.id, pl.session_id, pl.snapshot_url, pl.snapshot_status, es.student_id, es.status
           FROM Proctoring_Logs pl
           JOIN Exam_Sessions es ON es.id = pl.session_id
          WHERE pl.id = ?
          LIMIT 1`,
        [logId]
      );
      const log = rows[0];
      if (!log) {
        throw new AppError(404, 'LOG_NOT_FOUND', 'Proctoring log record not found.');
      }

      // IDOR check: Student can only attach snapshot to their own exam session
      if (req.user!.role === 'STUDENT' && Number(log.student_id) !== Number(req.user!.sub)) {
        throw new AppError(403, 'FORBIDDEN', 'You can only upload snapshots for your own session logs.');
      }

      // Idempotent guard: if snapshot_url is already attached, return it cleanly
      if (log.snapshot_url) {
        const existingSigned = generateSignedSnapshotUrl(String(log.snapshot_url), logId);
        sendSuccess(res, {
          logId,
          sessionId: Number(log.session_id),
          snapshotUrl: existingSigned ?? String(log.snapshot_url),
          snapshot_url: existingSigned ?? String(log.snapshot_url),
          snapshotStatus: (log.snapshot_status as string | null) ?? 'CAPTURED',
        });
        return;
      }

      let savedUrl: string | null = null;
      let finalStatus = requestedStatus;

      if (snapshot) {
        savedUrl = await saveSnapshotImage(Number(log.session_id), snapshot);
        if (!savedUrl) {
          throw new AppError(500, 'SNAPSHOT_STORAGE_FAILED', 'Failed to persist snapshot image to storage.');
        }
        finalStatus = 'CAPTURED';
        await executeSql(
          'UPDATE Proctoring_Logs SET snapshot_url = ?, snapshot_status = ? WHERE id = ?',
          [savedUrl, finalStatus, logId]
        );
      } else if (finalStatus) {
        await executeSql(
          'UPDATE Proctoring_Logs SET snapshot_status = ? WHERE id = ?',
          [finalStatus, logId]
        );
      }

      const signedUrl = savedUrl ? generateSignedSnapshotUrl(savedUrl, logId) : null;

      // Emit event so student warning screen and proctor live feed update immediately
      emitSnapshotReady(Number(log.student_id), Number(log.session_id), {
        logId,
        sessionId: Number(log.session_id),
        snapshotUrl: signedUrl ?? savedUrl,
        snapshot_url: signedUrl ?? savedUrl,
        snapshotStatus: finalStatus,
      });

      sendSuccess(res, {
        logId,
        sessionId: Number(log.session_id),
        snapshotUrl: signedUrl ?? savedUrl,
        snapshot_url: signedUrl ?? savedUrl,
        snapshotStatus: finalStatus,
      });
    } catch (err) {
      next(err);
    }
  }
);

logsRouter.use(requireAuth, requireRole('PROCTOR', 'ADMIN'));

const reviewBodySchema = z
  .object({
    status: z
      .string()
      .trim()
      .transform((val) => val.toUpperCase())
      .pipe(z.enum(['CONFIRMED', 'DISMISSED']))
      .optional(),
    reviewStatus: z
      .string()
      .trim()
      .transform((val) => val.toUpperCase())
      .pipe(z.enum(['CONFIRMED', 'DISMISSED']))
      .optional(),
    note: z.string().trim().max(500).optional(),
    reviewNotes: z.string().trim().max(500).optional(),
  })
  .refine((v) => Boolean(v.status || v.reviewStatus), {
    message: 'status (CONFIRMED | DISMISSED) is required.',
    path: ['status'],
  });

// POST /api/logs/bulk-review
logsRouter.post(
  '/bulk-review',
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { logIds, status, reviewStatus, reviewNotes } = req.body as {
        logIds?: number[];
        status?: 'CONFIRMED' | 'DISMISSED';
        reviewStatus?: 'CONFIRMED' | 'DISMISSED';
        reviewNotes?: string;
      };
      const finalStatus = status ?? reviewStatus;
      if (!Array.isArray(logIds) || logIds.length === 0 || !finalStatus) {
        throw new AppError(400, 'INVALID_BODY', 'logIds array and status are required.');
      }

      // Single batched query instead of N+1 roundtrips
      const placeholders = logIds.map(() => '?').join(',');
      await executeSql(
        `UPDATE Proctoring_Logs
            SET proctor_review_status = ?,
                reviewed_by = ?,
                reviewed_at = NOW(),
                review_notes = ?
          WHERE id IN (${placeholders})`,
        [finalStatus, req.user!.sub, reviewNotes ?? `Bulk review: ${finalStatus}`, ...logIds]
      );

      const updatedRows = await queryRows<RowDataPacket[]>(
        `SELECT * FROM vw_ViolationAuditReport WHERE log_id IN (${logIds.map(() => '?').join(',')})`,
        logIds
      );

      for (const row of updatedRows) {
        const studentId = Number(row.student_id);
        const sId = Number(row.session_id);
        const trust = Number(row.current_trust_score);
        emitSessionUpdate(
          studentId,
          sId,
          {
            logId: Number(row.log_id),
            sessionId: sId,
            reviewStatus: finalStatus,
            reviewerName: req.user!.fullName,
            trust_score: trust,
            updatedTrustScore: trust,
            status: row.session_status,
          },
          {
            sessionId: sId,
            trust_score: trust,
            status: String(row.session_status),
          }
        );
      }

      sendSuccess(res, {
        updatedCount: logIds.length,
        status: finalStatus,
        logs: updatedRows,
      });
    } catch (err) {
      next(err);
    }
  }
);

// PATCH /api/logs/:logId/review { status: CONFIRMED | DISMISSED }
logsRouter.patch(
  '/:logId/review',
  validate({ params: logIdParamSchema, body: reviewBodySchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { logId } = req.params as unknown as z.infer<typeof logIdParamSchema>;
      const body = req.body as z.infer<typeof reviewBodySchema>;
      const nextStatus = (body.status ?? body.reviewStatus)!;
      const nextNotes = body.note ?? body.reviewNotes ?? null;

      const existing = await queryRows<RowDataPacket[]>(
        'SELECT id, session_id FROM Proctoring_Logs WHERE id = ? LIMIT 1',
        [logId]
      );
      if (!existing[0]) {
        throw new AppError(404, 'LOG_NOT_FOUND', 'Proctoring log entry not found.');
      }

      const sessionId = Number(existing[0].session_id);

      await executeSql(
        `UPDATE Proctoring_Logs
            SET proctor_review_status = ?,
                reviewed_by = ?,
                reviewed_at = NOW(),
                review_notes = ?
          WHERE id = ?`,
        [nextStatus, req.user!.sub, nextNotes, logId]
      );

      const updated = await queryRows<RowDataPacket[]>(
        'SELECT * FROM vw_ViolationAuditReport WHERE log_id = ? LIMIT 1',
        [logId]
      );
      const row = updated[0];

      if (row) {
        const studentId = Number(row.student_id);
        const examTitle = String(row.exam_title ?? 'Assessment');

        emitSessionUpdate(
          studentId,
          sessionId,
          {
            logId,
            sessionId,
            reviewStatus: nextStatus,
            reviewerName: req.user!.fullName,
            trust_score: Number(row.current_trust_score),
            updatedTrustScore: Number(row.current_trust_score),
            status: row.session_status,
          },
          {
            sessionId,
            trust_score: Number(row.current_trust_score),
            status: String(row.session_status),
          }
        );

        const isDismissed = nextStatus === 'DISMISSED';
        void notifyStudent(studentId, {
          type: 'INFO',
          severity: isDismissed ? 'INFO' : 'HIGH',
          title: 'Review Outcome',
          message: isDismissed
            ? `A flagged event in ${examTitle} was dismissed and your points were restored.`
            : `A flagged event in ${examTitle} was reviewed and confirmed.`,
          sessionId,
          examTitle,
          payload: { logId, status: nextStatus },
        });
      }

      sendSuccess(res, row);
    } catch (err) {
      next(err);
    }
  }
);

