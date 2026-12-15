export type HeadDirection = 'left' | 'right' | 'up' | 'down';

export type HeadOrLipViolationCode =
  | 'HEAD_TURN_LEFT'
  | 'HEAD_TURN_RIGHT'
  | 'HEAD_LOOK_UP'
  | 'HEAD_LOOK_DOWN'
  | 'LIP_MOVEMENT';

export interface NormalizedLandmarkPoint {
  x: number;
  y: number;
  z?: number;
}

export interface BlendshapeCategory {
  categoryName: string;
  score: number;
}

export interface CalibrationBaseline {
  yaw: number;
  pitch: number;
  roll: number;
  lipAperture: number;
  mouthWidthRatio: number;
  jawOpen: number;
  mouthFunnel: number;
  mouthPucker: number;
  mouthStretch: number;
  faceSize: number;
  calibratedAt: number;
}

export interface HeadPoseAngles {
  yaw: number;
  pitch: number;
  roll: number;
}

export interface LipMetrics {
  lipAperture: number;
  mouthWidthRatio: number;
  jawOpen: number;
  mouthFunnel: number;
  mouthPucker: number;
  mouthStretch: number;
}

export interface StrictDetectorThresholds {
  yawDeg: number;
  pitchUpDeg: number;
  pitchDownDeg: number;
  consecutiveFrames: number;
  lipApertureDelta: number;
  jawOpenDelta: number;
  mouthBlendshapeDelta: number;
  lipOscillationWindowMs: number;
  lipOscillationMinTransitions: number;
  minFaceSize: number;
  faceLossWindowMs: number;
  faceLossFraction: number;
}

export const DEFAULT_STRICT_THRESHOLDS: StrictDetectorThresholds = {
  yawDeg: 18,
  pitchUpDeg: 15,
  pitchDownDeg: 18,
  consecutiveFrames: 3,
  lipApertureDelta: 0.035,
  jawOpenDelta: 0.08,
  mouthBlendshapeDelta: 0.14,
  lipOscillationWindowMs: 1000,
  lipOscillationMinTransitions: 3,
  minFaceSize: 0.06,
  faceLossWindowMs: 550,
  faceLossFraction: 0.6,
};

export interface FrameEvaluationInput {
  timestampMs: number;
  faceCount: number;
  pose?: HeadPoseAngles | null;
  lip?: LipMetrics | null;
  faceSize?: number;
  confidence?: number;
  isBlurryOrDark?: boolean;
}

export interface FrameEvaluationResult {
  ignored: boolean;
  ignoreReason?: string;
  smoothedPose: HeadPoseAngles | null;
  deltaYaw: number;
  deltaPitch: number;
  deltaLipAperture: number;
  deltaJawOpen: number;
  oscillationCount: number;
  violation: {
    code: HeadOrLipViolationCode;
    direction?: HeadDirection;
    angleDeg?: number;
    faceLossFallback?: boolean;
    oscillationTriggered?: boolean;
  } | null;
}

const RAD_TO_DEG = 180 / Math.PI;

/**
 * Extracts yaw, pitch, and roll (in degrees) from a 4x4 MediaPipe facial transformation matrix (row-major).
 */
export function extractHeadPoseFromMatrix(matrixData: ArrayLike<number>): HeadPoseAngles {
  if (!matrixData || matrixData.length < 12) {
    return { yaw: 0, pitch: 0, roll: 0 };
  }
  const r00 = matrixData[0];
  const r10 = matrixData[4];
  const r20 = matrixData[8];
  const r21 = matrixData[9];
  const r22 = matrixData[10];

  const sy = Math.sqrt(r00 * r00 + r10 * r10);
  const singular = sy < 1e-6;

  let pitch: number;
  let yaw: number;
  let roll: number;

  if (!singular) {
    pitch = Math.atan2(r21, r22) * RAD_TO_DEG;
    yaw = Math.atan2(-r20, sy) * RAD_TO_DEG;
    roll = Math.atan2(r10, r00) * RAD_TO_DEG;
  } else {
    pitch = Math.atan2(-matrixData[6], matrixData[5]) * RAD_TO_DEG;
    yaw = Math.atan2(-r20, sy) * RAD_TO_DEG;
    roll = 0;
  }

  return { yaw, pitch, roll };
}

/**
 * Computes inter-ocular distance and inner-lip / mouth-width metrics from 468+ FaceLandmarker points + blendshapes.
 */
export function extractLipAndFaceMetrics(
  landmarks: NormalizedLandmarkPoint[],
  blendshapes?: BlendshapeCategory[]
): { lip: LipMetrics; faceSize: number } | null {
  if (!landmarks || landmarks.length < 292) {
    return null;
  }
  const leftEyeOuter = landmarks[33];
  const rightEyeOuter = landmarks[263];
  const upperInnerLip = landmarks[13];
  const lowerInnerLip = landmarks[14];
  const mouthLeft = landmarks[61];
  const mouthRight = landmarks[291];

  if (!leftEyeOuter || !rightEyeOuter || !upperInnerLip || !lowerInnerLip || !mouthLeft || !mouthRight) {
    return null;
  }

  const dxEye = rightEyeOuter.x - leftEyeOuter.x;
  const dyEye = rightEyeOuter.y - leftEyeOuter.y;
  const iod = Math.hypot(dxEye, dyEye);
  if (iod < 1e-4) {
    return null;
  }

  const lipGap = Math.hypot(lowerInnerLip.x - upperInnerLip.x, lowerInnerLip.y - upperInnerLip.y);
  const mouthWidth = Math.hypot(mouthRight.x - mouthLeft.x, mouthRight.y - mouthLeft.y);

  const bsMap = new Map<string, number>();
  if (blendshapes) {
    for (const c of blendshapes) {
      bsMap.set(c.categoryName, c.score);
    }
  }

  const stretchL = bsMap.get('mouthStretchLeft') ?? 0;
  const stretchR = bsMap.get('mouthStretchRight') ?? 0;

  return {
    faceSize: iod,
    lip: {
      lipAperture: lipGap / iod,
      mouthWidthRatio: mouthWidth / iod,
      jawOpen: bsMap.get('jawOpen') ?? 0,
      mouthFunnel: bsMap.get('mouthFunnel') ?? 0,
      mouthPucker: bsMap.get('mouthPucker') ?? 0,
      mouthStretch: Math.max(stretchL, stretchR),
    },
  };
}

export class CalibrationAccumulator {
  private samples: Array<{ pose: HeadPoseAngles; lip: LipMetrics; faceSize: number }> = [];
  private readonly minSamples: number;

  constructor(minSamples = 30) {
    this.minSamples = minSamples;
  }

  public reset(): void {
    this.samples = [];
  }

  public addSample(pose: HeadPoseAngles, lip: LipMetrics, faceSize: number): void {
    if (faceSize <= 0) return;
    this.samples.push({ pose, lip, faceSize });
  }

  public get sampleCount(): number {
    return this.samples.length;
  }

  public get progress(): number {
    return Math.min(1, this.samples.length / this.minSamples);
  }

  public isReady(): boolean {
    return this.samples.length >= this.minSamples;
  }

  public finalize(nowMs = Date.now()): CalibrationBaseline | null {
    if (this.samples.length === 0) return null;
    const n = this.samples.length;
    let yaw = 0;
    let pitch = 0;
    let roll = 0;
    let lipAperture = 0;
    let mouthWidthRatio = 0;
    let jawOpen = 0;
    let mouthFunnel = 0;
    let mouthPucker = 0;
    let mouthStretch = 0;
    let faceSize = 0;

    for (const s of this.samples) {
      yaw += s.pose.yaw;
      pitch += s.pose.pitch;
      roll += s.pose.roll;
      lipAperture += s.lip.lipAperture;
      mouthWidthRatio += s.lip.mouthWidthRatio;
      jawOpen += s.lip.jawOpen;
      mouthFunnel += s.lip.mouthFunnel;
      mouthPucker += s.lip.mouthPucker;
      mouthStretch += s.lip.mouthStretch;
      faceSize += s.faceSize;
    }

    return {
      yaw: yaw / n,
      pitch: pitch / n,
      roll: roll / n,
      lipAperture: lipAperture / n,
      mouthWidthRatio: mouthWidthRatio / n,
      jawOpen: jawOpen / n,
      mouthFunnel: mouthFunnel / n,
      mouthPucker: mouthPucker / n,
      mouthStretch: mouthStretch / n,
      faceSize: faceSize / n,
      calibratedAt: nowMs,
    };
  }
}

/**
 * Stateful evaluator for head pose (EMA smoothed, 3-frame confirmation, face-loss fallback)
 * and lip movement (relative aperture/blendshapes + 1s oscillation window + slow adaptive baseline).
 */
export class HeadAndLipEvaluator {
  private baseline: CalibrationBaseline;
  private readonly thresholds: StrictDetectorThresholds;
  private smoothedPose: HeadPoseAngles | null = null;
  private readonly emaAlpha = 0.45;
  private readonly baselineAdaptAlpha = 0.004;

  private activeHeadDir: HeadDirection | null = null;
  private headStreak = 0;
  private lipStreak = 0;

  private lastSignificantHead: {
    direction: HeadDirection;
    angleDeg: number;
    timestampMs: number;
  } | null = null;
  private faceLossTriggered = false;

  private prevLipSign: -1 | 0 | 1 = 0;
  private prevLipAperture: number | null = null;
  private oscillationTimestamps: number[] = [];

  constructor(baseline: CalibrationBaseline, thresholds: Partial<StrictDetectorThresholds> = {}) {
    this.baseline = { ...baseline };
    this.thresholds = { ...DEFAULT_STRICT_THRESHOLDS, ...thresholds };
  }

  public getBaseline(): CalibrationBaseline {
    return { ...this.baseline };
  }

  public resetTrackers(): void {
    this.activeHeadDir = null;
    this.headStreak = 0;
    this.lipStreak = 0;
    this.lastSignificantHead = null;
    this.faceLossTriggered = false;
    this.prevLipSign = 0;
    this.prevLipAperture = null;
    this.oscillationTimestamps = [];
  }

  public evaluate(input: FrameEvaluationInput): FrameEvaluationResult {
    const { timestampMs, faceCount, pose, lip, faceSize = 0, confidence = 1, isBlurryOrDark = false } = input;

    // Face-loss fallback: if face disappears right after a fast yaw or pitch movement, report that head direction immediately
    if (faceCount === 0 || !pose || !lip) {
      this.headStreak = 0;
      this.lipStreak = 0;
      if (
        !this.faceLossTriggered &&
        this.lastSignificantHead &&
        timestampMs - this.lastSignificantHead.timestampMs <= this.thresholds.faceLossWindowMs
      ) {
        this.faceLossTriggered = true;
        const dir = this.lastSignificantHead.direction;
        return {
          ignored: false,
          smoothedPose: this.smoothedPose,
          deltaYaw: 0,
          deltaPitch: 0,
          deltaLipAperture: 0,
          deltaJawOpen: 0,
          oscillationCount: 0,
          violation: {
            code: directionToViolationCode(dir),
            direction: dir,
            angleDeg: this.lastSignificantHead.angleDeg,
            faceLossFallback: true,
          },
        };
      }

      return {
        ignored: true,
        ignoreReason: faceCount === 0 ? 'NO_FACE' : 'MISSING_DATA',
        smoothedPose: this.smoothedPose,
        deltaYaw: 0,
        deltaPitch: 0,
        deltaLipAperture: 0,
        deltaJawOpen: 0,
        oscillationCount: 0,
        violation: null,
      };
    }

    this.faceLossTriggered = false;

    // Cheap robustness checks: low confidence, tiny face, or extreme blur/darkness
    if (isBlurryOrDark) {
      return this.ignoredResult('BLURRY_OR_DARK');
    }
    if (confidence < 0.45) {
      return this.ignoredResult('LOW_CONFIDENCE');
    }
    if (faceSize < this.thresholds.minFaceSize) {
      return this.ignoredResult('TINY_FACE');
    }

    // Short EMA smoothing without visible lag
    if (!this.smoothedPose) {
      this.smoothedPose = { ...pose };
    } else {
      this.smoothedPose = {
        yaw: this.emaAlpha * pose.yaw + (1 - this.emaAlpha) * this.smoothedPose.yaw,
        pitch: this.emaAlpha * pose.pitch + (1 - this.emaAlpha) * this.smoothedPose.pitch,
        roll: this.emaAlpha * pose.roll + (1 - this.emaAlpha) * this.smoothedPose.roll,
      };
    }

    const deltaYaw = this.smoothedPose.yaw - this.baseline.yaw;
    const deltaPitch = this.smoothedPose.pitch - this.baseline.pitch;

    // Track fast/significant head angle for face-loss fallback
    const yawFrac = Math.abs(deltaYaw) / this.thresholds.yawDeg;
    const upFrac = deltaPitch < 0 ? Math.abs(deltaPitch) / this.thresholds.pitchUpDeg : 0;
    const downFrac = deltaPitch > 0 ? deltaPitch / this.thresholds.pitchDownDeg : 0;
    const maxFrac = Math.max(yawFrac, upFrac, downFrac);

    if (maxFrac >= this.thresholds.faceLossFraction) {
      let sigDir: HeadDirection;
      let sigAngle: number;
      if (yawFrac >= upFrac && yawFrac >= downFrac) {
        sigDir = deltaYaw < 0 ? 'left' : 'right';
        sigAngle = Math.abs(deltaYaw);
      } else if (upFrac >= downFrac) {
        sigDir = 'up';
        sigAngle = Math.abs(deltaPitch);
      } else {
        sigDir = 'down';
        sigAngle = Math.abs(deltaPitch);
      }
      this.lastSignificantHead = { direction: sigDir, angleDeg: sigAngle, timestampMs };
    } else if (
      this.lastSignificantHead &&
      timestampMs - this.lastSignificantHead.timestampMs > this.thresholds.faceLossWindowMs
    ) {
      this.lastSignificantHead = null;
    }

    // Head pose threshold check
    let headDir: HeadDirection | null = null;
    let headAngle = 0;
    if (Math.abs(deltaYaw) >= this.thresholds.yawDeg) {
      headDir = deltaYaw < 0 ? 'left' : 'right';
      headAngle = Math.abs(deltaYaw);
    } else if (deltaPitch <= -this.thresholds.pitchUpDeg) {
      headDir = 'up';
      headAngle = Math.abs(deltaPitch);
    } else if (deltaPitch >= this.thresholds.pitchDownDeg) {
      headDir = 'down';
      headAngle = Math.abs(deltaPitch);
    }

    if (headDir) {
      if (this.activeHeadDir === headDir) {
        this.headStreak += 1;
      } else {
        this.activeHeadDir = headDir;
        this.headStreak = 1;
      }

      if (this.headStreak >= this.thresholds.consecutiveFrames) {
        this.headStreak = 0;
        return {
          ignored: false,
          smoothedPose: this.smoothedPose,
          deltaYaw,
          deltaPitch,
          deltaLipAperture: lip.lipAperture - this.baseline.lipAperture,
          deltaJawOpen: lip.jawOpen - this.baseline.jawOpen,
          oscillationCount: this.oscillationTimestamps.length,
          violation: {
            code: directionToViolationCode(headDir),
            direction: headDir,
            angleDeg: Number(headAngle.toFixed(1)),
          },
        };
      }
    } else {
      this.activeHeadDir = null;
      this.headStreak = 0;
    }

    // Lip movement check (slightest movement + 1s oscillation window)
    const deltaLipAperture = lip.lipAperture - this.baseline.lipAperture;
    const deltaJawOpen = lip.jawOpen - this.baseline.jawOpen;
    const deltaBlend = Math.max(
      lip.mouthFunnel - this.baseline.mouthFunnel,
      lip.mouthPucker - this.baseline.mouthPucker,
      lip.mouthStretch - this.baseline.mouthStretch
    );

    // Oscillation tracking in 1s sliding window
    if (this.prevLipAperture !== null) {
      const diff = lip.lipAperture - this.prevLipAperture;
      if (Math.abs(diff) >= 0.008) {
        const sign: -1 | 1 = diff > 0 ? 1 : -1;
        if (this.prevLipSign !== 0 && sign !== this.prevLipSign) {
          this.oscillationTimestamps.push(timestampMs);
        }
        this.prevLipSign = sign;
      }
    }
    this.prevLipAperture = lip.lipAperture;
    this.oscillationTimestamps = this.oscillationTimestamps.filter(
      (t) => timestampMs - t <= this.thresholds.lipOscillationWindowMs
    );

    const isLipOpen =
      deltaLipAperture >= this.thresholds.lipApertureDelta ||
      deltaJawOpen >= this.thresholds.jawOpenDelta ||
      deltaBlend >= this.thresholds.mouthBlendshapeDelta;

    if (isLipOpen) {
      this.lipStreak += 1;
    } else {
      this.lipStreak = 0;
    }

    const oscillationTriggered =
      this.oscillationTimestamps.length >= this.thresholds.lipOscillationMinTransitions;

    if (this.lipStreak >= this.thresholds.consecutiveFrames || oscillationTriggered) {
      this.lipStreak = 0;
      if (oscillationTriggered) {
        this.oscillationTimestamps = [];
      }
      return {
        ignored: false,
        smoothedPose: this.smoothedPose,
        deltaYaw,
        deltaPitch,
        deltaLipAperture,
        deltaJawOpen,
        oscillationCount: this.oscillationTimestamps.length,
        violation: {
          code: 'LIP_MOVEMENT',
          oscillationTriggered,
        },
      };
    }

    // Adaptive baseline: slowly absorb natural posture drift ONLY when neutral & no violation is active
    if (
      !headDir &&
      Math.abs(deltaYaw) < 4 &&
      Math.abs(deltaPitch) < 4 &&
      Math.abs(deltaLipAperture) < 0.015 &&
      deltaJawOpen < 0.03
    ) {
      const a = this.baselineAdaptAlpha;
      this.baseline.yaw = a * this.smoothedPose.yaw + (1 - a) * this.baseline.yaw;
      this.baseline.pitch = a * this.smoothedPose.pitch + (1 - a) * this.baseline.pitch;
      this.baseline.roll = a * this.smoothedPose.roll + (1 - a) * this.baseline.roll;
      this.baseline.lipAperture = a * lip.lipAperture + (1 - a) * this.baseline.lipAperture;
      this.baseline.jawOpen = a * lip.jawOpen + (1 - a) * this.baseline.jawOpen;
    }

    return {
      ignored: false,
      smoothedPose: this.smoothedPose,
      deltaYaw,
      deltaPitch,
      deltaLipAperture,
      deltaJawOpen,
      oscillationCount: this.oscillationTimestamps.length,
      violation: null,
    };
  }

  private ignoredResult(reason: string): FrameEvaluationResult {
    return {
      ignored: true,
      ignoreReason: reason,
      smoothedPose: this.smoothedPose,
      deltaYaw: 0,
      deltaPitch: 0,
      deltaLipAperture: 0,
      deltaJawOpen: 0,
      oscillationCount: this.oscillationTimestamps.length,
      violation: null,
    };
  }
}

export function directionToViolationCode(dir: HeadDirection): HeadOrLipViolationCode {
  switch (dir) {
    case 'left':
      return 'HEAD_TURN_LEFT';
    case 'right':
      return 'HEAD_TURN_RIGHT';
    case 'up':
      return 'HEAD_LOOK_UP';
    case 'down':
      return 'HEAD_LOOK_DOWN';
  }
}
