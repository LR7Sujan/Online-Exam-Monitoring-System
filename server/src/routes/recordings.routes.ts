import { Router, type Response } from 'express';
import express from 'express';
import type { RowDataPacket } from 'mysql2';
import { z } from 'zod';
import { queryRows } from '../config/db.js';
import { requireAuth, requireRole, verifyJwtToken, type AuthenticatedRequest } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  addRecordingNote,
  canStartRecording,
  cleanupExpiredRecordings,
  deleteRecording,
  deleteRecordingNote,
  finishRecording,
  getRecordingById,
  getRecordingBySessionId,
  getRecordingNotes,
  getRecordingReviewDetails,
  getRecordingStorageStats,
  logRecordingAccess,
  saveRecordingChunk,
  saveCompleteRecording,
  setLegalHold,
  signRecordingStreamUrl,
  verifyRecordingStreamSignature,
} from '../services/recordingService.js';
import { getStorageAdapter } from '../storage/index.js';
import { emitRecordingDeleted } from '../realtime/publisher.js';
import { AppError } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';
import type { ExamSessionRow, JwtUserPayload } from '../types/api.js';

export const recordingsRouter = Router();

const sessionIdParamSchema = z.object({
  sessionId: z.coerce.number().int().positive(),
});

const chunkParamSchema = z.object({
  sessionId: z.coerce.number().int().positive(),
  index: z.coerce.number().int().min(0),
});

const recordingIdParamSchema = z.object({
  recordingId: z.coerce.number().int().positive(),
});

const finishRecordingSchema = z.object({
  durationMs: z.number().nonnegative().optional(),
});

const legalHoldSchema = z.object({
  legalHold: z.boolean(),
});

const createNoteSchema = z.object({
  timeMs: z.number().int().nonnegative(),
  text: z.string().min(1).max(2000),
});

const noteIdParamSchema = z.object({
  recordingId: z.coerce.number().int().positive(),
  noteId: z.coerce.number().int().positive(),
});

// Helper to check session ownership
async function assertSessionAccess(req: AuthenticatedRequest, sessionId: number): Promise<ExamSessionRow> {
  const rows = await queryRows<ExamSessionRow[]>(
    'SELECT * FROM Exam_Sessions WHERE id = ?',
    [sessionId]
  );
  const session = rows[0];
  if (!session) {
    throw new AppError(404, 'SESSION_NOT_FOUND', 'Exam session not found');
  }

  if (req.user!.role === 'STUDENT' && Number(session.student_id) !== Number(req.user!.sub)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have access to this exam session');
  }

  return session;
}

/**
 * POST /api/sessions/:sessionId/recording/upload
 * Option (b): Uploads a complete finalized video directly into object storage.
 */
recordingsRouter.post(
  '/sessions/:sessionId/recording/upload',
  requireAuth,
  validate({ params: sessionIdParamSchema }),
  express.raw({ type: () => true, limit: '100mb' }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { sessionId } = req.params as unknown as z.infer<typeof sessionIdParamSchema>;
      const session = await assertSessionAccess(req, sessionId);

      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        throw new AppError(400, 'EMPTY_RECORDING', 'Recording payload is empty or invalid');
      }
      const buffer = req.body;

      const durationMs = Number(req.query.durationMs || req.headers['x-duration-ms'] || 0);

      const recording = await saveCompleteRecording({
        sessionId,
        examId: session.exam_id,
        buffer,
        durationMs,
      });

      sendSuccess(
        res,
        {
          recordingId: recording.recording_id,
          sessionId: recording.session_id,
          status: recording.status,
          durationMs: recording.duration_ms,
          sizeBytes: recording.size_bytes,
        },
        200
      );
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PUT /api/sessions/:sessionId/recording/chunks/:index
 * Uploads an individual video chunk (approx 10s timeslice).
 */
recordingsRouter.put(
  '/sessions/:sessionId/recording/chunks/:index',
  requireAuth,
  validate({ params: chunkParamSchema }),
  express.raw({ type: () => true, limit: '30mb' }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { sessionId, index } = req.params as unknown as z.infer<typeof chunkParamSchema>;
      const session = await assertSessionAccess(req, sessionId);

      // Check disk safety guard on initial chunk
      if (index === 0) {
        const canStart = await canStartRecording();
        if (!canStart.allowed) {
          throw new AppError(507, 'INSUFFICIENT_STORAGE', canStart.reason ?? 'Storage limit reached');
        }
      }

      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        throw new AppError(400, 'EMPTY_CHUNK', 'Chunk payload is empty or invalid');
      }
      const buffer = req.body;

      const result = await saveRecordingChunk({
        sessionId,
        examId: session.exam_id,
        chunkIndex: index,
        buffer,
      });

      sendSuccess(res, {
        uploaded: true,
        chunkIndex: result.chunkIndex,
        bytes: result.size,
      }, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/sessions/:sessionId/recording/finish
 * Assembles chunks, remuxes with ffmpeg, and finalizes recording.
 */
recordingsRouter.post(
  '/sessions/:sessionId/recording/finish',
  requireAuth,
  validate({ params: sessionIdParamSchema, body: finishRecordingSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { sessionId } = req.params as unknown as z.infer<typeof sessionIdParamSchema>;
      const body = req.body as z.infer<typeof finishRecordingSchema>;
      const session = await assertSessionAccess(req, sessionId);

      const recording = await finishRecording({
        sessionId,
        examId: session.exam_id,
        clientDurationMs: body.durationMs,
      });

      sendSuccess(res, {
        recordingId: recording.recording_id,
        sessionId: recording.session_id,
        status: recording.status,
        durationMs: recording.duration_ms,
        sizeBytes: recording.size_bytes,
        expiresAt: recording.expires_at,
      }, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Helper for authenticated video streaming (supports Range requests & query token).
 */
const recentViewLog = new Map<string, number>();

function authenticateStreamRequest(req: AuthenticatedRequest, recordingId: number): { sub: number; role: string } {
  // 1. Short-lived signed stream URL (10-min expiry bound to recordingId, userId, role)
  if (req.query.sig || req.query.expires) {
    const verified = verifyRecordingStreamSignature(recordingId, {
      expires: typeof req.query.expires === 'string' ? req.query.expires : undefined,
      uid: typeof req.query.uid === 'string' ? req.query.uid : undefined,
      role: typeof req.query.role === 'string' ? req.query.role : undefined,
      sig: typeof req.query.sig === 'string' ? req.query.sig : undefined,
    });
    if (!verified.valid) {
      throw new AppError(401, verified.code, verified.message);
    }
    return { sub: verified.userId, role: verified.role };
  }

  // 2. Bearer header token
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const payload: JwtUserPayload = verifyJwtToken(token);
    return { sub: Number(payload.sub), role: payload.role };
  }

  // 3. Query parameter token fallback
  const queryToken = req.query.token as string | undefined;
  if (queryToken && queryToken.trim()) {
    const payload: JwtUserPayload = verifyJwtToken(queryToken.trim());
    return { sub: Number(payload.sub), role: payload.role };
  }

  throw new AppError(401, 'UNAUTHORIZED', 'Authentication token required to stream recording');
}

/**
 * GET /api/recordings/:recordingId/stream-url
 * Issues a 10-minute signed stream URL bound to recordingId, user, and role.
 */
recordingsRouter.get(
  '/recordings/:recordingId/stream-url',
  requireAuth,
  requireRole('ADMIN', 'PROCTOR'),
  validate({ params: recordingIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { recordingId } = req.params as unknown as z.infer<typeof recordingIdParamSchema>;
      const recording = await getRecordingById(recordingId);
      if (!recording) {
        throw new AppError(404, 'RECORDING_NOT_FOUND', 'Recording not found');
      }
      const signed = signRecordingStreamUrl(recordingId, Number(req.user!.sub), req.user!.role, 600);
      sendSuccess(res, signed);
    } catch (err) {
      next(err);
    }
  }
);

async function handleRecordingStream(req: AuthenticatedRequest, res: Response, next: (err?: unknown) => void) {
  try {
    const recordingId = Number(req.params.recordingId);
    if (!recordingId || isNaN(recordingId)) {
      throw new AppError(400, 'INVALID_RECORDING_ID', 'Invalid recording ID parameter');
    }

    const user = authenticateStreamRequest(req, recordingId);
    if (user.role !== 'ADMIN' && user.role !== 'PROCTOR') {
      throw new AppError(403, 'FORBIDDEN', 'Recordings can only be viewed by authorized staff');
    }

    const recording = await getRecordingById(recordingId);
    if (!recording) {
      throw new AppError(404, 'RECORDING_NOT_FOUND', 'Recording not found');
    }
    if (recording.status === 'RECORDING') {
      throw new AppError(409, 'STILL_PROCESSING', 'Recording is still processing');
    }
    if (
      recording.expires_at &&
      new Date(recording.expires_at).getTime() < Date.now() &&
      !recording.legal_hold
    ) {
      throw new AppError(410, 'EXPIRED', 'Recording has expired');
    }
    if (recording.status === 'FAILED' || !recording.file_path) {
      throw new AppError(404, 'FILE_MISSING', 'Recording file is missing or failed to finalize');
    }

    const adapter = getStorageAdapter();
    const storageKey = recording.file_path;
    const exists = await adapter.exists(storageKey);
    if (!exists) {
      throw new AppError(404, 'FILE_MISSING', 'Recording video file missing in storage');
    }

    if (recording.mime_type && !recording.mime_type.startsWith('video/')) {
      throw new AppError(422, 'UNSUPPORTED_FORMAT', 'Recording format is not a supported video stream');
    }

    const fileSize = Number(recording.size_bytes);

    // Debounce access log per (recordingId, userId) within 60s so Range seeks don't flood audit rows
    if (req.method === 'GET') {
      const logKey = `${recordingId}:${user.sub}`;
      const now = Date.now();
      const lastLogged = recentViewLog.get(logKey) ?? 0;
      if (now - lastLogged > 60_000) {
        recentViewLog.set(logKey, now);
        const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || null;
        const ua = req.headers['user-agent'] || null;
        await logRecordingAccess({
          recordingId,
          userId: Number(user.sub),
          ipAddress: ip,
          userAgent: ua,
        });
      }
    }

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', recording.mime_type || 'video/webm');
    res.setHeader('Cache-Control', 'private, max-age=300, no-transform');

    if (req.method === 'HEAD') {
      res.setHeader('Content-Length', fileSize);
      res.status(200).end();
      return;
    }

    const range = req.headers.range;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (!match) {
        res.setHeader('Content-Range', `bytes */${fileSize}`);
        res.status(416).end();
        return;
      }
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? parseInt(match[2], 10) : fileSize - 1;

      if (isNaN(start) || isNaN(end) || start < 0 || start >= fileSize || end >= fileSize || start > end) {
        res.setHeader('Content-Range', `bytes */${fileSize}`);
        res.status(416).end();
        return;
      }

      const chunksize = end - start + 1;
      const result = await adapter.get(storageKey, { start, end });
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Content-Length': chunksize,
      });
      result.stream.pipe(res);
    } else {
      const result = await adapter.get(storageKey);
      res.setHeader('Content-Length', result.size || fileSize);
      res.status(200);
      result.stream.pipe(res);
    }
  } catch (err) {
    next(err);
  }
}

/**
 * GET & HEAD /api/recordings/:recordingId/stream
 * Serves video recording with HTTP 206 Partial Content Range support.
 * Restricted to ADMIN and PROCTOR only.
 */
recordingsRouter.get('/recordings/:recordingId/stream', handleRecordingStream);
recordingsRouter.head('/recordings/:recordingId/stream', handleRecordingStream);

/**
 * GET /api/recordings/:recordingId
 * Metadata for single recording.
 */
recordingsRouter.get(
  '/recordings/:recordingId',
  requireAuth,
  requireRole('ADMIN', 'PROCTOR'),
  validate({ params: recordingIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { recordingId } = req.params as unknown as z.infer<typeof recordingIdParamSchema>;
      const recording = await getRecordingById(recordingId);
      if (!recording) {
        throw new AppError(404, 'RECORDING_NOT_FOUND', 'Recording not found');
      }
      sendSuccess(res, recording);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/recordings/:recordingId/review
 * Full review metadata: session info, timeline events (violations/warnings), notes.
 */
recordingsRouter.get(
  '/recordings/:recordingId/review',
  requireAuth,
  requireRole('ADMIN', 'PROCTOR'),
  validate({ params: recordingIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { recordingId } = req.params as unknown as z.infer<typeof recordingIdParamSchema>;
      const details = await getRecordingReviewDetails(recordingId);
      if (!details) {
        throw new AppError(404, 'RECORDING_NOT_FOUND', 'Recording not found for review');
      }
      sendSuccess(res, details);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/recordings/:recordingId/notes
 * List proctor/admin timestamped notes.
 */
recordingsRouter.get(
  '/recordings/:recordingId/notes',
  requireAuth,
  requireRole('ADMIN', 'PROCTOR'),
  validate({ params: recordingIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { recordingId } = req.params as unknown as z.infer<typeof recordingIdParamSchema>;
      const notes = await getRecordingNotes(recordingId);
      sendSuccess(res, notes);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/recordings/:recordingId/notes
 * Add a timestamped note.
 */
recordingsRouter.post(
  '/recordings/:recordingId/notes',
  requireAuth,
  requireRole('ADMIN', 'PROCTOR'),
  validate({ params: recordingIdParamSchema, body: createNoteSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { recordingId } = req.params as unknown as z.infer<typeof recordingIdParamSchema>;
      const { timeMs, text } = req.body as z.infer<typeof createNoteSchema>;
      const authorId = Number(req.user!.sub);
      const note = await addRecordingNote({
        recordingId,
        authorId,
        timeMs,
        text,
      });
      sendSuccess(res, note, 201);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * DELETE /api/recordings/:recordingId/notes/:noteId
 * Delete a note (author or Admin).
 */
recordingsRouter.delete(
  '/recordings/:recordingId/notes/:noteId',
  requireAuth,
  requireRole('ADMIN', 'PROCTOR'),
  validate({ params: noteIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { noteId } = req.params as unknown as z.infer<typeof noteIdParamSchema>;
      const authorId = Number(req.user!.sub);
      const isAdmin = req.user!.role === 'ADMIN';
      const deleted = await deleteRecordingNote(noteId, authorId, isAdmin);
      if (!deleted) {
        throw new AppError(404, 'NOTE_NOT_FOUND', 'Note not found or permission denied');
      }
      sendSuccess(res, { deleted: true, noteId });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/recordings/:recordingId/view
 * Explicitly log playback start event.
 */
recordingsRouter.post(
  '/recordings/:recordingId/view',
  requireAuth,
  requireRole('ADMIN', 'PROCTOR'),
  validate({ params: recordingIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { recordingId } = req.params as unknown as z.infer<typeof recordingIdParamSchema>;
      const ip = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress;
      const ua = req.headers['user-agent'];
      await logRecordingAccess({
        recordingId,
        userId: Number(req.user!.sub),
        action: 'VIEW',
        ipAddress: ip,
        userAgent: ua,
      });
      sendSuccess(res, { logged: true });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/recordings/:recordingId/download
 * Admin download with audit log entry.
 */
recordingsRouter.get(
  '/recordings/:recordingId/download',
  requireAuth,
  requireRole('ADMIN'),
  validate({ params: recordingIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { recordingId } = req.params as unknown as z.infer<typeof recordingIdParamSchema>;
      const rec = await getRecordingById(recordingId);
      if (!rec) {
        throw new AppError(404, 'RECORDING_NOT_FOUND', 'Recording not found');
      }

      const adapter = getStorageAdapter();
      const storageKey = rec.file_path;
      const exists = await adapter.exists(storageKey);
      if (!exists) {
        throw new AppError(404, 'FILE_NOT_FOUND', 'Physical video file is missing');
      }

      const ip = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress;
      const ua = req.headers['user-agent'];
      await logRecordingAccess({
        recordingId,
        userId: Number(req.user!.sub),
        action: 'DOWNLOAD',
        ipAddress: ip,
        userAgent: ua,
      });

      const filename = `recording-session-${rec.session_id}.webm`;
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Type', rec.mime_type || 'video/webm');
      const result = await adapter.get(storageKey);
      result.stream.pipe(res);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/recordings/session/:sessionId
 * Metadata for recording linked to session.
 */
recordingsRouter.get(
  '/recordings/session/:sessionId',
  requireAuth,
  requireRole('ADMIN', 'PROCTOR'),
  validate({ params: sessionIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { sessionId } = req.params as unknown as z.infer<typeof sessionIdParamSchema>;
      const recording = await getRecordingBySessionId(sessionId);
      if (!recording) {
        throw new AppError(404, 'RECORDING_NOT_FOUND', 'No recording found for this session');
      }
      sendSuccess(res, recording);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * DELETE /api/recordings/:recordingId
 * Manually delete recording (Admin only).
 */
recordingsRouter.delete(
  '/recordings/:recordingId',
  requireAuth,
  requireRole('ADMIN'),
  validate({ params: recordingIdParamSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { recordingId } = req.params as unknown as z.infer<typeof recordingIdParamSchema>;
      const actorRows = await queryRows<Array<RowDataPacket & { full_name: string | null }>>(
        'SELECT full_name FROM Users WHERE id = ? LIMIT 1',
        [Number(req.user!.sub)]
      );
      const deletedByName = actorRows[0]?.full_name ?? req.user!.email ?? 'Admin';
      const result = await deleteRecording(recordingId, { deletedByName });

      if (!result.alreadyDeleted) {
        emitRecordingDeleted({
          recordingId: result.recordingId,
          sessionId: result.sessionId,
          examId: result.examId,
          studentId: result.studentId,
          deletedAt: result.deletedAt,
          deletedByName: result.deletedByName,
        });
      }

      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PATCH /api/recordings/:recordingId/legal-hold
 * Toggle legal hold (Admin only).
 */
recordingsRouter.patch(
  '/recordings/:recordingId/legal-hold',
  requireAuth,
  requireRole('ADMIN', 'PROCTOR'),
  validate({ params: recordingIdParamSchema, body: legalHoldSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { recordingId } = req.params as unknown as z.infer<typeof recordingIdParamSchema>;
      const { legalHold } = req.body as z.infer<typeof legalHoldSchema>;
      const updated = await setLegalHold(recordingId, legalHold);
      if (!updated) {
        throw new AppError(404, 'RECORDING_NOT_FOUND', 'Recording not found');
      }
      sendSuccess(res, { recordingId, legalHold });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/admin/recordings/storage
 * Disk safety statistics (Admin only).
 */
recordingsRouter.get(
  '/admin/recordings/storage',
  requireAuth,
  requireRole('ADMIN'),
  async (_req, res, next) => {
    try {
      const stats = await getRecordingStorageStats();
      sendSuccess(res, stats);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/admin/recordings/cleanup
 * Trigger nightly retention cleanup job (Admin only).
 */
recordingsRouter.post(
  '/admin/recordings/cleanup',
  requireAuth,
  requireRole('ADMIN'),
  async (_req, res, next) => {
    try {
      const deletedCount = await cleanupExpiredRecordings();
      sendSuccess(res, { cleaned: true, deletedCount });
    } catch (err) {
      next(err);
    }
  }
);
