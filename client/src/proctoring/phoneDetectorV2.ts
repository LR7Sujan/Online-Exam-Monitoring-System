import type { PhoneBoundingBox } from '../utils/phoneDetector';
import { computeIoU } from './yoloxPostprocess';

export interface PhoneDetectorConfig {
  /** High-confidence threshold: triggers immediately in 1 frame (default 0.70). */
  highThreshold: number;
  /** Moderate-confidence threshold: requires confirmationFrames on same tracked box (default 0.40). */
  moderateThreshold: number;
  /** Consecutive frames required for moderate-confidence candidates (default 2). */
  confirmationFrames: number;
  /** Ignore boxes that remain stationary at the exact same position/size (default true). */
  ignoreStaticObjects: boolean;
}

export const DEFAULT_PHONE_DETECTOR_CONFIG: PhoneDetectorConfig = {
  highThreshold: 0.7,
  moderateThreshold: 0.4,
  confirmationFrames: 2,
  ignoreStaticObjects: true,
};

export interface RectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GuardContext {
  frameWidth: number;
  frameHeight: number;
  /** Optional face bounding box in video pixels to suppress face-overlap false positives. */
  faceBox?: RectBox | null;
  /** Optional normalized glare score [0..1] computed on the candidate region. */
  glareScore?: number;
}

export interface GuardedCandidate {
  box: PhoneBoundingBox;
  rejectedReason?: string;
}

/**
 * Checks whether the legacy MediaPipe phone detector flag is enabled.
 */
export function isLegacyPhoneDetectorEnabled(): boolean {
  if (import.meta.env.VITE_PHONE_DETECTOR_ENGINE === 'legacy') {
    return true;
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('proctoriq:phoneDetectorEngine') === 'legacy';
    }
  } catch {
    // ignore storage errors
  }
  return false;
}

/**
 * Computes adaptive polling delay (ms) aiming for 10-15 fps (67-100 ms)
 * and backing off smoothly if inference takes longer.
 */
export function computeAdaptiveIntervalMs(lastInferenceMs: number | null): number {
  if (lastInferenceMs === null || !Number.isFinite(lastInferenceMs) || lastInferenceMs <= 0) {
    return 80; // ~12.5 fps default
  }
  // Never run tighter than 67ms (~15 fps); back off to 1.5x inference time up to 400ms
  return Math.max(67, Math.min(400, Math.round(lastInferenceMs * 1.5)));
}

function intersectionArea(a: RectBox, b: RectBox): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  return Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
}

/**
 * Applies cheap false-positive guards to a candidate phone bounding box:
 * 1. Plausible size (0.15% to 45% of frame area) and aspect ratio (<= 4.5).
 * 2. Face-overlap guard (rejects boxes overlapping the student's face > 45%).
 * 3. Screen-glare attenuation (reduces confidence if glareScore > 0.75).
 */
export function applyPhoneFalsePositiveGuards(
  candidate: PhoneBoundingBox,
  ctx: GuardContext
): GuardedCandidate {
  const frameArea = Math.max(1, ctx.frameWidth * ctx.frameHeight);
  const boxArea = Math.max(1, candidate.width * candidate.height);
  const areaRatio = boxArea / frameArea;

  if (areaRatio > 0.80) {
    return { box: candidate, rejectedReason: 'box_too_large' };
  }
  if (areaRatio < 0.0015) {
    return { box: candidate, rejectedReason: 'box_too_small' };
  }

  const aspect = Math.max(
    candidate.width / Math.max(1, candidate.height),
    candidate.height / Math.max(1, candidate.width)
  );
  if (aspect > 4.5) {
    return { box: candidate, rejectedReason: 'implausible_aspect_ratio' };
  }

  if (ctx.faceBox) {
    const overlap = intersectionArea(candidate, ctx.faceBox) / boxArea;
    if (overlap > 0.45) {
      return { box: candidate, rejectedReason: 'overlaps_face' };
    }
  }

  if (typeof ctx.glareScore === 'number' && ctx.glareScore > 0.75) {
    const attenuated = Number(((candidate.score ?? 0) * 0.65).toFixed(4));
    return {
      box: { ...candidate, score: attenuated },
    };
  }

  return { box: candidate };
}

interface TrackedCandidate {
  id: number;
  box: PhoneBoundingBox;
  consecutiveFrames: number;
  staticFrames: number;
  lastSeenAt: number;
  staticNotified: boolean;
}

export interface TrackerDecision {
  shouldReport: boolean;
  isStaticObjectNote: boolean;
  staticBox?: PhoneBoundingBox;
  matchedTrackId?: number;
  consecutiveFrames: number;
  score: number;
  box?: PhoneBoundingBox;
}

/**
 * IoU-based candidate tracker with:
 * - Immediate reporting when score >= highThreshold (default 0.70)
 * - N-frame IoU confirmation when moderateThreshold <= score < highThreshold (default 0.40..0.70)
 * - Static-object suppression when a box stays at virtually the exact same position/size
 */
export class PhoneCandidateTracker {
  private tracks: TrackedCandidate[] = [];
  private nextId = 1;
  private cooldownUntil = 0;

  public recordFrame(
    candidates: PhoneBoundingBox[],
    config: PhoneDetectorConfig = DEFAULT_PHONE_DETECTOR_CONFIG,
    now = Date.now()
  ): TrackerDecision {
    const highThreshold = Math.max(0.4, Math.min(0.98, config.highThreshold));
    const moderateThreshold = Math.max(0.2, Math.min(highThreshold, config.moderateThreshold));
    const requiredFrames = Math.max(1, Math.round(config.confirmationFrames));

    // Expire stale tracks (> 1.5s without match)
    this.tracks = this.tracks.filter((t) => now - t.lastSeenAt <= 1500);

    const valid = candidates.filter((c) => (c.score ?? 0) >= moderateThreshold);
    if (valid.length === 0) {
      // Decay non-static tracks on empty frames
      this.tracks = this.tracks.filter((t) => t.staticFrames >= 10);
      return {
        shouldReport: false,
        isStaticObjectNote: false,
        consecutiveFrames: 0,
        score: 0,
      };
    }

    // Pick highest-scoring valid candidate
    const best = [...valid].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
    const bestScore = best.score ?? 0;

    // Match against existing tracks via IoU >= 0.30
    let matched: TrackedCandidate | undefined;
    let bestIoU = 0;
    for (const track of this.tracks) {
      const iou = computeIoU(best, track.box);
      if (iou >= 0.3 && iou > bestIoU) {
        bestIoU = iou;
        matched = track;
      }
    }

    if (matched) {
      const isStationary = computeIoU(best, matched.box) >= 0.85;
      matched.box = best;
      matched.consecutiveFrames += 1;
      matched.staticFrames = isStationary ? matched.staticFrames + 1 : 0;
      matched.lastSeenAt = now;
    } else {
      matched = {
        id: this.nextId++,
        box: best,
        consecutiveFrames: 1,
        staticFrames: 1,
        lastSeenAt: now,
        staticNotified: false,
      };
      this.tracks.push(matched);
    }

    // Static object guard: stationary at exact same spot for >= 25 frames (~3-5s)
    if (config.ignoreStaticObjects && matched.staticFrames >= 25) {
      const shouldEmitNote = !matched.staticNotified;
      matched.staticNotified = true;
      return {
        shouldReport: false,
        isStaticObjectNote: shouldEmitNote,
        staticBox: shouldEmitNote ? best : undefined,
        matchedTrackId: matched.id,
        consecutiveFrames: matched.consecutiveFrames,
        score: bestScore,
        box: best,
      };
    }

    if (now < this.cooldownUntil) {
      return {
        shouldReport: false,
        isStaticObjectNote: false,
        matchedTrackId: matched.id,
        consecutiveFrames: matched.consecutiveFrames,
        score: bestScore,
        box: best,
      };
    }

    const immediate = bestScore >= highThreshold;
    const confirmed = immediate || matched.consecutiveFrames >= requiredFrames;

    return {
      shouldReport: confirmed,
      isStaticObjectNote: false,
      matchedTrackId: matched.id,
      consecutiveFrames: matched.consecutiveFrames,
      score: bestScore,
      box: best,
    };
  }

  public setCooldown(seconds = 3, now = Date.now()): void {
    this.cooldownUntil = now + seconds * 1000;
  }

  public reset(): void {
    this.tracks = [];
    this.cooldownUntil = 0;
  }
}
