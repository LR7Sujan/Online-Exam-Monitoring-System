import { describe, it, expect } from 'vitest';
import {
  CalibrationAccumulator,
  HeadAndLipEvaluator,
  extractHeadPoseFromMatrix,
  type CalibrationBaseline,
  type LipMetrics,
} from '../src/proctoring/headAndLipMath';

function neutralLip(overrides: Partial<LipMetrics> = {}): LipMetrics {
  return {
    lipAperture: 0.02,
    mouthWidthRatio: 0.72,
    jawOpen: 0.02,
    mouthFunnel: 0.01,
    mouthPucker: 0.01,
    mouthStretch: 0.01,
    ...overrides,
  };
}

function makeBaseline(overrides: Partial<CalibrationBaseline> = {}): CalibrationBaseline {
  return {
    yaw: 0,
    pitch: 0,
    roll: 0,
    lipAperture: 0.02,
    mouthWidthRatio: 0.72,
    jawOpen: 0.02,
    mouthFunnel: 0.01,
    mouthPucker: 0.01,
    mouthStretch: 0.01,
    faceSize: 0.18,
    calibratedAt: 1000,
    ...overrides,
  };
}

describe('headAndLipMath', () => {
  it('extracts near-zero yaw/pitch/roll from an identity 4x4 transformation matrix', () => {
    const identity = [
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ];
    const pose = extractHeadPoseFromMatrix(identity);
    expect(pose.yaw).toBeCloseTo(0, 4);
    expect(pose.pitch).toBeCloseTo(0, 4);
    expect(pose.roll).toBeCloseTo(0, 4);
  });

  it('computes a calibrated baseline from neutral samples', () => {
    const acc = new CalibrationAccumulator(3);
    acc.addSample({ yaw: 4, pitch: -2, roll: 1 }, neutralLip({ lipAperture: 0.03 }), 0.2);
    acc.addSample({ yaw: 6, pitch: -4, roll: 1 }, neutralLip({ lipAperture: 0.05 }), 0.22);
    acc.addSample({ yaw: 5, pitch: -3, roll: 1 }, neutralLip({ lipAperture: 0.04 }), 0.21);

    expect(acc.isReady()).toBe(true);
    const baseline = acc.finalize(5000);
    expect(baseline).not.toBeNull();
    expect(baseline!.yaw).toBeCloseTo(5, 4);
    expect(baseline!.pitch).toBeCloseTo(-3, 4);
    expect(baseline!.lipAperture).toBeCloseTo(0.04, 4);
    expect(baseline!.faceSize).toBeCloseTo(0.21, 4);
  });

  it('requires 3 consecutive frames for HEAD_TURN_LEFT, HEAD_TURN_RIGHT, HEAD_LOOK_UP, HEAD_LOOK_DOWN relative to baseline', () => {
    const scenarios: Array<{
      code: 'HEAD_TURN_LEFT' | 'HEAD_TURN_RIGHT' | 'HEAD_LOOK_UP' | 'HEAD_LOOK_DOWN';
      direction: 'left' | 'right' | 'up' | 'down';
      yaw: number;
      pitch: number;
    }> = [
      { code: 'HEAD_TURN_LEFT', direction: 'left', yaw: -35, pitch: 0 },
      { code: 'HEAD_TURN_RIGHT', direction: 'right', yaw: 35, pitch: 0 },
      { code: 'HEAD_LOOK_UP', direction: 'up', yaw: 0, pitch: -30 },
      { code: 'HEAD_LOOK_DOWN', direction: 'down', yaw: 0, pitch: 35 },
    ];

    for (const s of scenarios) {
      // Non-zero baseline to prove thresholds are relative
      const evaluator = new HeadAndLipEvaluator(makeBaseline({ yaw: 5, pitch: 2 }), {
        consecutiveFrames: 3,
      });

      const pose = { yaw: 5 + s.yaw, pitch: 2 + s.pitch, roll: 0 };
      const r1 = evaluator.evaluate({ timestampMs: 100, faceCount: 1, pose, lip: neutralLip(), faceSize: 0.18 });
      const r2 = evaluator.evaluate({ timestampMs: 136, faceCount: 1, pose, lip: neutralLip(), faceSize: 0.18 });
      expect(r1.violation).toBeNull();
      expect(r2.violation).toBeNull();

      const r3 = evaluator.evaluate({ timestampMs: 172, faceCount: 1, pose, lip: neutralLip(), faceSize: 0.18 });
      expect(r3.violation).not.toBeNull();
      expect(r3.violation!.code).toBe(s.code);
      expect(r3.violation!.direction).toBe(s.direction);
      expect(r3.violation!.angleDeg).toBeGreaterThan(15);
    }
  });

  it('triggers face-loss fallback when tracking drops right after a fast yaw/pitch movement', () => {
    const evaluator = new HeadAndLipEvaluator(makeBaseline(), { consecutiveFrames: 3 });

    // 1 frame of fast rightward turn (not yet 3 frames)
    const r1 = evaluator.evaluate({
      timestampMs: 200,
      faceCount: 1,
      pose: { yaw: 28, pitch: 0, roll: 0 },
      lip: neutralLip(),
      faceSize: 0.18,
    });
    expect(r1.violation).toBeNull();

    // Face lost on next frame within faceLossWindowMs
    const r2 = evaluator.evaluate({
      timestampMs: 240,
      faceCount: 0,
      pose: null,
      lip: null,
    });
    expect(r2.violation).not.toBeNull();
    expect(r2.violation!.code).toBe('HEAD_TURN_RIGHT');
    expect(r2.violation!.faceLossFallback).toBe(true);
  });

  it('triggers LIP_MOVEMENT after 3 frames of relative lip opening or via 1s oscillation window', () => {
    // 1. 3 consecutive frames of slight lip opening
    const evalConsec = new HeadAndLipEvaluator(makeBaseline(), { consecutiveFrames: 3 });
    const openLip = neutralLip({ lipAperture: 0.08, jawOpen: 0.14 });
    expect(
      evalConsec.evaluate({ timestampMs: 100, faceCount: 1, pose: { yaw: 0, pitch: 0, roll: 0 }, lip: openLip, faceSize: 0.18 }).violation
    ).toBeNull();
    expect(
      evalConsec.evaluate({ timestampMs: 136, faceCount: 1, pose: { yaw: 0, pitch: 0, roll: 0 }, lip: openLip, faceSize: 0.18 }).violation
    ).toBeNull();
    const res3 = evalConsec.evaluate({
      timestampMs: 172,
      faceCount: 1,
      pose: { yaw: 0, pitch: 0, roll: 0 },
      lip: openLip,
      faceSize: 0.18,
    });
    expect(res3.violation?.code).toBe('LIP_MOVEMENT');

    // 2. Oscillation window: repeated small open/close reversals within 1s
    const evalOsc = new HeadAndLipEvaluator(makeBaseline(), {
      consecutiveFrames: 3,
      lipApertureDelta: 0.05,
      jawOpenDelta: 0.12,
      lipOscillationMinTransitions: 3,
    });
    const seq = [0.02, 0.045, 0.02, 0.045, 0.02, 0.045];
    let triggered = false;
    seq.forEach((ap, idx) => {
      const r = evalOsc.evaluate({
        timestampMs: 1000 + idx * 80,
        faceCount: 1,
        pose: { yaw: 0, pitch: 0, roll: 0 },
        lip: neutralLip({ lipAperture: ap }),
        faceSize: 0.18,
      });
      if (r.violation?.code === 'LIP_MOVEMENT') {
        triggered = true;
      }
    });
    expect(triggered).toBe(true);
  });

  it('ignores tiny faces, low confidence, and blurry/dark frames', () => {
    const evaluator = new HeadAndLipEvaluator(makeBaseline());
    const pose = { yaw: 40, pitch: 0, roll: 0 };

    expect(
      evaluator.evaluate({ timestampMs: 100, faceCount: 1, pose, lip: neutralLip(), faceSize: 0.02 }).ignoreReason
    ).toBe('TINY_FACE');
    expect(
      evaluator.evaluate({ timestampMs: 136, faceCount: 1, pose, lip: neutralLip(), faceSize: 0.18, confidence: 0.2 }).ignoreReason
    ).toBe('LOW_CONFIDENCE');
    expect(
      evaluator.evaluate({ timestampMs: 172, faceCount: 1, pose, lip: neutralLip(), faceSize: 0.18, isBlurryOrDark: true }).ignoreReason
    ).toBe('BLURRY_OR_DARK');
  });
});
