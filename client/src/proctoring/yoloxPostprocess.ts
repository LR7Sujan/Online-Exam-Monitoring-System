import type { PhoneBoundingBox, PhoneCheckResult } from '../utils/phoneDetector';

export const YOLOX_INPUT_SIZE = 416;
export const COCO_CELL_PHONE_CLASS_ID = 67;

export interface YoloxRoi {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Computes Intersection-over-Union (IoU) between two bounding boxes.
 */
export function computeIoU(a: PhoneBoundingBox, b: PhoneBoundingBox): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const interArea = interW * interH;
  if (interArea <= 0) return 0;
  const unionArea = a.width * a.height + b.width * b.height - interArea;
  return unionArea > 0 ? interArea / unionArea : 0;
}

/**
 * Non-Maximum Suppression over candidate phone boxes sorted by descending score.
 */
export function nonMaxSuppression(
  boxes: PhoneBoundingBox[],
  iouThreshold = 0.45
): PhoneBoundingBox[] {
  if (boxes.length === 0) return [];
  const sorted = [...boxes].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const kept: PhoneBoundingBox[] = [];

  for (const cand of sorted) {
    let suppressed = false;
    for (const k of kept) {
      if (computeIoU(cand, k) >= iouThreshold) {
        suppressed = true;
        break;
      }
    }
    if (!suppressed) {
      kept.push(cand);
    }
  }
  return kept;
}

/**
 * Decodes all raw YOLOX [1, numAnchors, 85] candidates for COCO class 67 ('cell phone')
 * above `threshold`, mapping letterboxed coordinates back to full video pixels (plus optional ROI offset).
 */
export function decodeYoloxPhoneCandidates(
  data: Float32Array | number[],
  numAnchors: number,
  stride: number,
  regionWidth: number,
  regionHeight: number,
  threshold = 0.4,
  inputSize = YOLOX_INPUT_SIZE,
  roiOffset?: { x: number; y: number; fullWidth: number; fullHeight: number }
): PhoneBoundingBox[] {
  if (!data || numAnchors <= 0 || stride < 5 + COCO_CELL_PHONE_CLASS_ID + 1) {
    return [];
  }

  const scale = Math.min(inputSize / Math.max(1, regionWidth), inputSize / Math.max(1, regionHeight));
  const offsetX = roiOffset?.x ?? 0;
  const offsetY = roiOffset?.y ?? 0;
  const maxW = roiOffset?.fullWidth ?? regionWidth;
  const maxH = roiOffset?.fullHeight ?? regionHeight;

  // Megvii YOLOX ONNX outputs raw grid offsets for strides [8, 16, 32] when numAnchors matches the 3-level FPN grid
  const strides = [8, 16, 32];
  const gridMeta: Array<{ gx: number; gy: number; s: number }> | null = (() => {
    let total = 0;
    for (const s of strides) {
      const g = Math.floor(inputSize / s);
      total += g * g;
    }
    if (numAnchors !== total) return null;
    const meta: Array<{ gx: number; gy: number; s: number }> = new Array(total);
    let idx = 0;
    for (const s of strides) {
      const g = Math.floor(inputSize / s);
      for (let gy = 0; gy < g; gy++) {
        for (let gx = 0; gx < g; gx++) {
          meta[idx++] = { gx, gy, s };
        }
      }
    }
    return meta;
  })();

  const candidates: PhoneBoundingBox[] = [];

  for (let i = 0; i < numAnchors; i++) {
    const base = i * stride;
    const obj = data[base + 4];
    if (obj < 0.15) continue;

    const clsScore = data[base + 5 + COCO_CELL_PHONE_CLASS_ID];
    const score = obj * clsScore;
    if (score < threshold) continue;

    let cx = data[base];
    let cy = data[base + 1];
    let w = data[base + 2];
    let h = data[base + 3];

    if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(w) || !Number.isFinite(h)) continue;

    if (gridMeta) {
      const { gx, gy, s } = gridMeta[i];
      cx = (cx + gx) * s;
      cy = (cy + gy) * s;
      w = Math.exp(Math.min(10, w)) * s;
      h = Math.exp(Math.min(10, h)) * s;
    }

    if (w <= 0 || h <= 0) continue;

    const x = Math.max(0, offsetX + (cx - w / 2) / scale);
    const y = Math.max(0, offsetY + (cy - h / 2) / scale);
    const boxW = Math.min(maxW - x, w / scale);
    const boxH = Math.min(maxH - y, h / scale);

    if (boxW <= 1 || boxH <= 1) continue;

    candidates.push({
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      width: Number(boxW.toFixed(1)),
      height: Number(boxH.toFixed(1)),
      score: Number(score.toFixed(4)),
    });
  }

  return nonMaxSuppression(candidates, 0.45);
}

/**
 * Decodes raw YOLOX [1, numAnchors, 85] output for COCO class 67 ('cell phone'),
 * maps letterboxed 416x416 coordinates back to original video pixel dimensions,
 * and returns the highest-scoring detection >= threshold.
 */
export function decodeYoloxPhoneOutput(
  data: Float32Array | number[],
  numAnchors: number,
  stride: number,
  videoWidth: number,
  videoHeight: number,
  threshold = 0.45,
  inputSize = YOLOX_INPUT_SIZE
): PhoneCheckResult {
  const candidates = decodeYoloxPhoneCandidates(
    data,
    numAnchors,
    stride,
    videoWidth,
    videoHeight,
    threshold,
    inputSize
  );
  if (candidates.length === 0) {
    return { detected: false };
  }
  const best = candidates[0];
  return {
    detected: true,
    score: best.score,
    box: best,
  };
}

/**
 * Dual-mode phone confirmation (simple frame streak fallback).
 */
export class PhoneTemporalConfirm {
  private streak = 0;
  private cooldownUntil = 0;
  private reported = false;

  public record(
    detected: boolean,
    score = 0,
    instantThreshold = 0.7,
    now = Date.now(),
    confirmationFrames = 2
  ): { shouldReport: boolean } {
    if (now < this.cooldownUntil) {
      return { shouldReport: false };
    }

    if (!detected) {
      this.streak = 0;
      this.reported = false;
      return { shouldReport: false };
    }

    this.streak += 1;
    const confirmed = score >= instantThreshold || this.streak >= Math.max(1, confirmationFrames);
    if (confirmed && !this.reported) {
      this.reported = true;
      return { shouldReport: true };
    }

    return { shouldReport: false };
  }

  public setCooldown(seconds = 3, now = Date.now()): void {
    this.cooldownUntil = now + seconds * 1000;
    this.streak = 0;
    this.reported = false;
  }

  public reset(): void {
    this.streak = 0;
    this.reported = false;
  }
}
