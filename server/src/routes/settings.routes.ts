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
  phoneConfidenceThreshold: z.coerce.number().min(0.40, 'Minimum threshold is 0.40').max(0.95, 'Maximum threshold is 0.95').optional(),
  phone_confidence_threshold: z.coerce.number().min(0.40, 'Minimum threshold is 0.40').max(0.95, 'Maximum threshold is 0.95').optional(),
  phoneHighThreshold: z.coerce.number().min(0.50, 'Minimum high threshold is 0.50').max(0.95, 'Maximum high threshold is 0.95').optional(),
  phone_high_threshold: z.coerce.number().min(0.50, 'Minimum high threshold is 0.50').max(0.95, 'Maximum high threshold is 0.95').optional(),
  phoneModerateThreshold: z.coerce.number().min(0.25, 'Minimum moderate threshold is 0.25').max(0.65, 'Maximum moderate threshold is 0.65').optional(),
  phone_moderate_threshold: z.coerce.number().min(0.25, 'Minimum moderate threshold is 0.25').max(0.65, 'Maximum moderate threshold is 0.65').optional(),
  phoneConfirmationFrames: z.coerce.number().int().min(1, 'Minimum 1 frame').max(5, 'Maximum 5 frames').optional(),
  phone_confirmation_frames: z.coerce.number().int().min(1, 'Minimum 1 frame').max(5, 'Maximum 5 frames').optional(),
  phoneIgnoreStaticObjects: z.boolean().optional(),
  phone_ignore_static_objects: z.boolean().optional(),
  phoneAdvancedSignals: z.boolean().optional(),
  phone_advanced_signals: z.boolean().optional(),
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
      phoneConfidenceThreshold: 0.70,
      phone_confidence_threshold: 0.70,
      phoneHighThreshold: 0.70,
      phone_high_threshold: 0.70,
      phoneModerateThreshold: 0.40,
      phone_moderate_threshold: 0.40,
      phoneConfirmationFrames: 2,
      phone_confirmation_frames: 2,
      phoneIgnoreStaticObjects: true,
      phone_ignore_static_objects: true,
      phoneAdvancedSignals: false,
      phone_advanced_signals: false,
      behaviorWarningGraceSeconds: defaultGrace,
      behavior_warning_grace_seconds: defaultGrace,
    };
    for (const r of rows) {
      if (r.setting_key === 'phone_confidence_threshold') {
        const val = parseFloat(r.setting_value) || 0.70;
        settings.phoneConfidenceThreshold = val;
        settings.phone_confidence_threshold = val;
      } else if (r.setting_key === 'phone_high_threshold') {
        const val = parseFloat(r.setting_value) || 0.70;
        settings.phoneHighThreshold = val;
        settings.phone_high_threshold = val;
        settings.phoneConfidenceThreshold = val;
        settings.phone_confidence_threshold = val;
      } else if (r.setting_key === 'phone_moderate_threshold') {
        const val = parseFloat(r.setting_value) || 0.40;
        settings.phoneModerateThreshold = val;
        settings.phone_moderate_threshold = val;
      } else if (r.setting_key === 'phone_confirmation_frames') {
        const val = Number.parseInt(r.setting_value, 10);
        const resolved = Number.isFinite(val) && val >= 1 ? val : 2;
        settings.phoneConfirmationFrames = resolved;
        settings.phone_confirmation_frames = resolved;
      } else if (r.setting_key === 'phone_ignore_static_objects') {
        const resolved = r.setting_value !== 'false' && r.setting_value !== '0';
        settings.phoneIgnoreStaticObjects = resolved;
        settings.phone_ignore_static_objects = resolved;
      } else if (r.setting_key === 'phone_advanced_signals') {
        const resolved = r.setting_value === 'true' || r.setting_value === '1';
        settings.phoneAdvancedSignals = resolved;
        settings.phone_advanced_signals = resolved;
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
      const phoneHigh =
        body.phoneHighThreshold ??
        body.phone_high_threshold ??
        body.phoneConfidenceThreshold ??
        body.phone_confidence_threshold;
      const phoneModerate = body.phoneModerateThreshold ?? body.phone_moderate_threshold;
      const phoneConfirmFrames = body.phoneConfirmationFrames ?? body.phone_confirmation_frames;
      const phoneIgnoreStatic = body.phoneIgnoreStaticObjects ?? body.phone_ignore_static_objects;
      const phoneAdvSignals = body.phoneAdvancedSignals ?? body.phone_advanced_signals;
      const behaviorGrace = body.behaviorWarningGraceSeconds ?? body.behavior_warning_grace_seconds;

      const upsertSetting = async (key: string, value: string) => {
        await executeSql(
          `INSERT INTO System_Settings (setting_key, setting_value)
           VALUES (?, ?)
           ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
          [key, value]
        );
      };

      if (phoneHigh !== undefined) {
        await upsertSetting('phone_high_threshold', phoneHigh.toFixed(2));
        await upsertSetting('phone_confidence_threshold', phoneHigh.toFixed(2));
      }

      if (phoneModerate !== undefined) {
        await upsertSetting('phone_moderate_threshold', phoneModerate.toFixed(2));
      }

      if (phoneConfirmFrames !== undefined) {
        await upsertSetting('phone_confirmation_frames', String(phoneConfirmFrames));
      }

      if (phoneIgnoreStatic !== undefined) {
        await upsertSetting('phone_ignore_static_objects', phoneIgnoreStatic ? 'true' : 'false');
      }

      if (phoneAdvSignals !== undefined) {
        await upsertSetting('phone_advanced_signals', phoneAdvSignals ? 'true' : 'false');
      }

      if (behaviorGrace !== undefined) {
        await upsertSetting('behavior_warning_grace_seconds', String(behaviorGrace));
        cachedBehaviorGraceSeconds = { value: behaviorGrace, expiresAt: Date.now() + 60_000 };
      }

      const resolvedGrace = behaviorGrace ?? (await getBehaviorWarningGraceSeconds());

      sendSuccess(res, {
        phoneConfidenceThreshold: phoneHigh ?? 0.70,
        phone_confidence_threshold: phoneHigh ?? 0.70,
        phoneHighThreshold: phoneHigh ?? 0.70,
        phone_high_threshold: phoneHigh ?? 0.70,
        phoneModerateThreshold: phoneModerate ?? 0.40,
        phone_moderate_threshold: phoneModerate ?? 0.40,
        phoneConfirmationFrames: phoneConfirmFrames ?? 2,
        phone_confirmation_frames: phoneConfirmFrames ?? 2,
        phoneIgnoreStaticObjects: phoneIgnoreStatic ?? true,
        phone_ignore_static_objects: phoneIgnoreStatic ?? true,
        phoneAdvancedSignals: phoneAdvSignals ?? false,
        phone_advanced_signals: phoneAdvSignals ?? false,
        behaviorWarningGraceSeconds: resolvedGrace,
        behavior_warning_grace_seconds: resolvedGrace,
      });
    } catch (err) {
      next(err);
    }
  }
);
