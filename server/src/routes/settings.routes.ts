import { Router } from 'express';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { env } from '../config/env.js';
import { executeSql, queryRows } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { sendSuccess } from '../utils/response.js';

export const settingsRouter = Router();

let cachedBehaviorGraceSeconds: { value: number; expiresAt: number } | null = null;

export async function getBehaviorWarningGraceSeconds(): Promise<number> {
  if (cachedBehaviorGraceSeconds && Date.now() < cachedBehaviorGraceSeconds.expiresAt) {
    return cachedBehaviorGraceSeconds.value;
  }
  const fallback = env.BEHAVIOR_WARNING_GRACE_SECONDS ?? 2;
  try {
    const rows = await queryRows<(RowDataPacket & { setting_value: string })[]>(
      "SELECT setting_value FROM System_Settings WHERE setting_key = 'behavior_warning_grace_seconds' LIMIT 1"
    );
    const parsed = rows[0] ? Number.parseInt(rows[0].setting_value, 10) : NaN;
    const val = Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
    cachedBehaviorGraceSeconds = { value: val, expiresAt: Date.now() + 60_000 };
    return val;
  } catch {
    return fallback;
  }
}

const updateSettingsSchema = z.object({
  phoneConfidenceThreshold: z.coerce.number().min(0.40, 'Minimum threshold is 0.40').max(0.90, 'Maximum threshold is 0.90').optional(),
  phone_confidence_threshold: z.coerce.number().min(0.40, 'Minimum threshold is 0.40').max(0.90, 'Maximum threshold is 0.90').optional(),
  behaviorWarningGraceSeconds: z.coerce.number().int().min(0).max(60).optional(),
  behavior_warning_grace_seconds: z.coerce.number().int().min(0).max(60).optional(),
});

// GET /api/settings - Public or authenticated
settingsRouter.get('/', async (_req, res, next) => {
  try {
    const rows = await queryRows<(RowDataPacket & { setting_key: string; setting_value: string })[]>(
      'SELECT setting_key, setting_value FROM System_Settings'
    );
    const defaultGrace = env.BEHAVIOR_WARNING_GRACE_SECONDS ?? 2;
    const settings: Record<string, unknown> = {
      phoneConfidenceThreshold: 0.60,
      phone_confidence_threshold: 0.60,
      behaviorWarningGraceSeconds: defaultGrace,
      behavior_warning_grace_seconds: defaultGrace,
    };
    for (const r of rows) {
      if (r.setting_key === 'phone_confidence_threshold') {
        const val = parseFloat(r.setting_value) || 0.60;
        settings.phoneConfidenceThreshold = val;
        settings.phone_confidence_threshold = val;
      } else if (r.setting_key === 'behavior_warning_grace_seconds') {
        const val = Number.parseInt(r.setting_value, 10);
        const resolved = Number.isFinite(val) && val >= 0 ? val : defaultGrace;
        settings.behaviorWarningGraceSeconds = resolved;
        settings.behavior_warning_grace_seconds = resolved;
      } else {
        settings[r.setting_key] = r.setting_value;
      }
    }
    sendSuccess(res, settings);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/settings - ADMIN only
settingsRouter.patch(
  '/',
  requireAuth,
  requireRole('ADMIN'),
  validate({ body: updateSettingsSchema }),
  async (req, res, next) => {
    try {
      const body = req.body as z.infer<typeof updateSettingsSchema>;
      const phoneThreshold = body.phoneConfidenceThreshold ?? body.phone_confidence_threshold;
      const behaviorGrace = body.behaviorWarningGraceSeconds ?? body.behavior_warning_grace_seconds;

      if (phoneThreshold !== undefined) {
        await executeSql(
          `INSERT INTO System_Settings (setting_key, setting_value)
           VALUES ('phone_confidence_threshold', ?)
           ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
          [phoneThreshold.toFixed(2)]
        );
      }

      if (behaviorGrace !== undefined) {
        await executeSql(
          `INSERT INTO System_Settings (setting_key, setting_value)
           VALUES ('behavior_warning_grace_seconds', ?)
           ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
          [String(behaviorGrace)]
        );
        cachedBehaviorGraceSeconds = { value: behaviorGrace, expiresAt: Date.now() + 60_000 };
      }

      const resolvedGrace = behaviorGrace ?? (await getBehaviorWarningGraceSeconds());

      sendSuccess(res, {
        phoneConfidenceThreshold: phoneThreshold ?? 0.60,
        phone_confidence_threshold: phoneThreshold ?? 0.60,
        behaviorWarningGraceSeconds: resolvedGrace,
        behavior_warning_grace_seconds: resolvedGrace,
      });
    } catch (err) {
      next(err);
    }
  }
);
