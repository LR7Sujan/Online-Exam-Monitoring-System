import { describe, expect, it } from 'vitest';
import {
  applyPhoneFalsePositiveGuards,
  computeAdaptiveIntervalMs,
  DEFAULT_PHONE_DETECTOR_CONFIG,
  PhoneCandidateTracker,
} from '../src/proctoring/phoneDetectorV2';
import { nonMaxSuppression } from '../src/proctoring/yoloxPostprocess';

describe('PhoneCandidateTracker', () => {
  const boxA = { x: 200, y: 300, width: 120, height: 220, score: 0.75 };

  it('reports immediately on 1 frame when score >= highThreshold (0.70)', () => {
    const tracker = new PhoneCandidateTracker();
    const res = tracker.recordFrame([boxA], DEFAULT_PHONE_DETECTOR_CONFIG, 1000);
    expect(res.shouldReport).toBe(true);
    expect(res.consecutiveFrames).toBe(1);
    expect(res.score).toBe(0.75);
  });

  it('requires 2 consecutive IoU-matched frames for moderate scores (0.40..0.70)', () => {
    const tracker = new PhoneCandidateTracker();
    const mod1 = { x: 200, y: 300, width: 120, height: 220, score: 0.52 };
    const mod2 = { x: 205, y: 304, width: 120, height: 220, score: 0.54 };

    const r1 = tracker.recordFrame([mod1], DEFAULT_PHONE_DETECTOR_CONFIG, 1000);
    expect(r1.shouldReport).toBe(false);
    expect(r1.consecutiveFrames).toBe(1);

    const r2 = tracker.recordFrame([mod2], DEFAULT_PHONE_DETECTOR_CONFIG, 1100);
    expect(r2.shouldReport).toBe(true);
    expect(r2.consecutiveFrames).toBe(2);
    expect(r2.matchedTrackId).toBe(r1.matchedTrackId);
  });

  it('does not confirm if moderate detection jumps to an unrelated box', () => {
    const tracker = new PhoneCandidateTracker();
    const modLeft = { x: 50, y: 300, width: 100, height: 180, score: 0.5 };
    const modRight = { x: 800, y: 300, width: 100, height: 180, score: 0.5 };

    const r1 = tracker.recordFrame([modLeft], DEFAULT_PHONE_DETECTOR_CONFIG, 1000);
    expect(r1.shouldReport).toBe(false);

    const r2 = tracker.recordFrame([modRight], DEFAULT_PHONE_DETECTOR_CONFIG, 1100);
    expect(r2.shouldReport).toBe(false);
    expect(r2.consecutiveFrames).toBe(1);
    expect(r2.matchedTrackId).not.toBe(r1.matchedTrackId);
  });

  it('ignores scores below moderateThreshold (0.40)', () => {
    const tracker = new PhoneCandidateTracker();
    const low = { x: 200, y: 300, width: 120, height: 220, score: 0.35 };
    expect(tracker.recordFrame([low], DEFAULT_PHONE_DETECTOR_CONFIG, 1000).shouldReport).toBe(false);
    expect(tracker.recordFrame([low], DEFAULT_PHONE_DETECTOR_CONFIG, 1100).shouldReport).toBe(false);
  });

  it('suppresses repeated penalties for static desk objects and emits one info note', () => {
    const tracker = new PhoneCandidateTracker();
    const staticBox = { x: 100, y: 500, width: 90, height: 150, score: 0.55 };

    let notes = 0;
    let reports = 0;
    for (let i = 0; i < 30; i++) {
      const dec = tracker.recordFrame([staticBox], DEFAULT_PHONE_DETECTOR_CONFIG, 1000 + i * 100);
      if (dec.isStaticObjectNote) notes += 1;
      if (dec.shouldReport) {
        reports += 1;
        tracker.setCooldown(0.1, 1000 + i * 100);
      }
    }

    expect(notes).toBe(1);
    expect(reports).toBeGreaterThan(0);
    // After frame 25, shouldReport must stay false
    const late = tracker.recordFrame([staticBox], DEFAULT_PHONE_DETECTOR_CONFIG, 5000);
    expect(late.shouldReport).toBe(false);
    expect(late.isStaticObjectNote).toBe(false);
  });
});

describe('applyPhoneFalsePositiveGuards', () => {
  const ctx = { frameWidth: 1280, frameHeight: 720 };

  it('rejects boxes that are too large, too small, or have implausible aspect ratio', () => {
    const tooLarge = { x: 0, y: 0, width: 1200, height: 650, score: 0.9 };
    expect(applyPhoneFalsePositiveGuards(tooLarge, ctx).rejectedReason).toBe('box_too_large');

    const tooSmall = { x: 100, y: 100, width: 15, height: 20, score: 0.9 };
    expect(applyPhoneFalsePositiveGuards(tooSmall, ctx).rejectedReason).toBe('box_too_small');

    const tooThin = { x: 100, y: 100, width: 400, height: 40, score: 0.9 };
    expect(applyPhoneFalsePositiveGuards(tooThin, ctx).rejectedReason).toBe('implausible_aspect_ratio');
  });

  it('rejects boxes overlapping the student face > 45%', () => {
    const faceBox = { x: 480, y: 140, width: 220, height: 260 };
    const onFace = { x: 500, y: 160, width: 120, height: 180, score: 0.85 };
    expect(
      applyPhoneFalsePositiveGuards(onFace, { ...ctx, faceBox }).rejectedReason
    ).toBe('overlaps_face');

    const besideFace = { x: 180, y: 380, width: 110, height: 200, score: 0.85 };
    expect(
      applyPhoneFalsePositiveGuards(besideFace, { ...ctx, faceBox }).rejectedReason
    ).toBeUndefined();
  });

  it('attenuates confidence when glareScore > 0.75', () => {
    const glareCand = { x: 200, y: 300, width: 110, height: 200, score: 0.8 };
    const res = applyPhoneFalsePositiveGuards(glareCand, { ...ctx, glareScore: 0.9 });
    expect(res.rejectedReason).toBeUndefined();
    expect(res.box.score).toBeCloseTo(0.52, 2);
  });
});

describe('computeAdaptiveIntervalMs & nonMaxSuppression', () => {
  it('targets 10-15 fps when fast and backs off smoothly when slow', () => {
    expect(computeAdaptiveIntervalMs(null)).toBe(80);
    expect(computeAdaptiveIntervalMs(30)).toBe(67);
    expect(computeAdaptiveIntervalMs(80)).toBe(120);
    expect(computeAdaptiveIntervalMs(500)).toBe(400);
  });

  it('merges overlapping boxes with NMS keeping highest score', () => {
    const kept = nonMaxSuppression([
      { x: 100, y: 100, width: 80, height: 160, score: 0.55 },
      { x: 104, y: 102, width: 78, height: 158, score: 0.72 },
      { x: 500, y: 300, width: 90, height: 170, score: 0.61 },
    ]);
    expect(kept).toHaveLength(2);
    expect(kept[0].score).toBe(0.72);
    expect(kept[1].score).toBe(0.61);
  });
});
