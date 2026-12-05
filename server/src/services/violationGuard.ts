import rateLimit from 'express-rate-limit';
import { sendError } from '../utils/response.js';
import { env } from '../config/env.js';

const DEBOUNCE_MS = 3000;
const IDEMPOTENCY_TTL_MS = 10 * 60 * 1000;
const recentViolations = new Map<string, number>();
const idempotencyResults = new Map<string, { status: number; data: unknown; expiresAt: number }>();

export function getCachedIdempotentViolation(
  sessionId: number,
  idempotencyKey?: string
): { status: number; data: unknown } | null {
  if (!idempotencyKey) return null;
  const key = `${sessionId}:${idempotencyKey}`;
  const entry = idempotencyResults.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    idempotencyResults.delete(key);
    return null;
  }
  return { status: entry.status, data: entry.data };
}

export function setCachedIdempotentViolation(
  sessionId: number,
  idempotencyKey: string | undefined,
  status: number,
  data: unknown
): void {
  if (!idempotencyKey) return;
  const now = Date.now();
  const key = `${sessionId}:${idempotencyKey}`;
  idempotencyResults.set(key, { status, data, expiresAt: now + IDEMPOTENCY_TTL_MS });
  if (idempotencyResults.size > 5000) {
    for (const [k, v] of idempotencyResults.entries()) {
      if (now > v.expiresAt) idempotencyResults.delete(k);
    }
  }
}

export function shouldDebounceViolation(
  sessionId: number,
  code: string,
  nowMs = Date.now(),
  windowMs = DEBOUNCE_MS
): boolean {
  const key = `${sessionId}:${code}`;
  const lastSeen = recentViolations.get(key);
  if (lastSeen !== undefined && nowMs - lastSeen < windowMs) {
    return true;
  }

  recentViolations.set(key, nowMs);

  // Opportunistic prune to keep map bounded
  if (recentViolations.size > 2000) {
    for (const [entryKey, ts] of recentViolations.entries()) {
      if (nowMs - ts >= windowMs) {
        recentViolations.delete(entryKey);
      }
    }
  }

  return false;
}

export function clearViolationDebounceCache(): void {
  recentViolations.clear();
}

export const violationRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.NODE_ENV === 'test' ? 500 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    sendError(
      res,
      429,
      'RATE_LIMITED',
      'Too many violation telemetry requests. Maximum 30 events per minute.'
    );
  },
});

