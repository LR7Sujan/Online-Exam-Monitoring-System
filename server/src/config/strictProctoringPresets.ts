import { z } from 'zod';

export type StrictnessPreset = 'STANDARD' | 'STRICT' | 'VERY_STRICT' | 'CUSTOM';
export type LipMovementMode = 'LIP_ONLY' | 'LIP_AND_AUDIO';
export type AccommodationMode = 'NONE' | 'STANDARD' | 'ADVISORY_ONLY';

export interface BehaviorThresholds {
  yawDeg: number;
  pitchUpDeg: number;
  pitchDownDeg: number;
  lipApertureDelta: number;
  jawOpenDelta: number;
  consecutiveFrames: number;
}

export const STRICTNESS_PRESETS: Record<Exclude<StrictnessPreset, 'CUSTOM'>, BehaviorThresholds> = {
  STANDARD: {
    yawDeg: 25,
    pitchUpDeg: 22,
    pitchDownDeg: 25,
    lipApertureDelta: 0.055,
    jawOpenDelta: 0.12,
    consecutiveFrames: 4,
  },
  STRICT: {
    yawDeg: 18,
    pitchUpDeg: 15,
    pitchDownDeg: 18,
    lipApertureDelta: 0.035,
    jawOpenDelta: 0.08,
    consecutiveFrames: 3,
  },
  VERY_STRICT: {
    yawDeg: 12,
    pitchUpDeg: 10,
    pitchDownDeg: 12,
    lipApertureDelta: 0.025,
    jawOpenDelta: 0.06,
    consecutiveFrames: 2,
  },
};

export const behaviorThresholdsSchema = z.object({
  yawDeg: z.coerce.number().min(5, 'Yaw must be between 5 and 45°').max(45, 'Yaw must be between 5 and 45°'),
  pitchUpDeg: z.coerce.number().min(5, 'Pitch up must be between 5 and 45°').max(45, 'Pitch up must be between 5 and 45°'),
  pitchDownDeg: z.coerce.number().min(5, 'Pitch down must be between 5 and 45°').max(45, 'Pitch down must be between 5 and 45°'),
  lipApertureDelta: z.coerce.number().min(0.01, 'Lip aperture delta must be between 0.01 and 0.25').max(0.25),
  jawOpenDelta: z.coerce.number().min(0.02, 'Jaw open delta must be between 0.02 and 0.50').max(0.5),
  consecutiveFrames: z.coerce.number().int().min(1, 'Confirmation frames must be between 1 and 15').max(15),
});

export function resolveBehaviorThresholds(
  preset: StrictnessPreset | null | undefined,
  rawJson: unknown
): BehaviorThresholds {
  const base =
    preset && preset !== 'CUSTOM' && STRICTNESS_PRESETS[preset]
      ? STRICTNESS_PRESETS[preset]
      : STRICTNESS_PRESETS.STRICT;

  if (!rawJson) return { ...base };
  try {
    const parsedObj = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    const validated = behaviorThresholdsSchema.partial().safeParse(parsedObj);
    if (!validated.success) return { ...base };
    return {
      ...base,
      ...validated.data,
    };
  } catch {
    return { ...base };
  }
}
