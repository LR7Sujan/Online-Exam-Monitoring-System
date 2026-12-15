import { describe, expect, it } from 'vitest';
import {
  COCO_CELL_PHONE_CLASS_ID,
  decodeYoloxPhoneOutput,
  PhoneTemporalConfirm,
  YOLOX_INPUT_SIZE,
} from '../src/proctoring/yoloxPostprocess';

describe('decodeYoloxPhoneOutput', () => {
  const stride = 85;

  function makeTensor(numAnchors: number): Float32Array {
    return new Float32Array(numAnchors * stride);
  }

  it('decodes COCO class 67 cell phone and un-letterboxes 416x416 coordinates to video pixels', () => {
    const data = makeTensor(2);
    // Video 1280x720 -> scale = 416 / 1280 = 0.325
    // Anchor 1: cx=208, cy=117, w=65, h=130 -> x=(208-32.5)/0.325=540, y=(117-65)/0.325=160, boxW=200, boxH=400
    const base = stride * 1;
    data[base + 0] = 208;
    data[base + 1] = 117;
    data[base + 2] = 65;
    data[base + 3] = 130;
    data[base + 4] = 0.8; // objectness
    data[base + 5 + COCO_CELL_PHONE_CLASS_ID] = 0.75; // score = 0.6

    const res = decodeYoloxPhoneOutput(data, 2, stride, 1280, 720, 0.45, YOLOX_INPUT_SIZE);
    expect(res.detected).toBe(true);
    expect(res.score).toBeCloseTo(0.6, 4);
    expect(res.box).toEqual({
      x: 540,
      y: 160,
      width: 200,
      height: 400,
      score: 0.6,
    });
  });

  it('ignores non-cell-phone COCO classes even with high scores', () => {
    const data = makeTensor(1);
    data[0] = 208;
    data[1] = 208;
    data[2] = 100;
    data[3] = 100;
    data[4] = 0.95;
    data[5 + 0] = 0.99; // person (class 0)
    data[5 + 65] = 0.99; // remote (class 65)
    data[5 + COCO_CELL_PHONE_CLASS_ID] = 0.1; // cell phone score = 0.095 < 0.45

    const res = decodeYoloxPhoneOutput(data, 1, stride, 640, 480, 0.45);
    expect(res.detected).toBe(false);
    expect(res.box).toBeUndefined();
  });

  it('returns the highest-scoring cell phone detection above threshold', () => {
    const data = makeTensor(2);
    // Anchor 0: score = 0.50
    data[0] = 100;
    data[1] = 100;
    data[2] = 40;
    data[3] = 80;
    data[4] = 0.8;
    data[5 + COCO_CELL_PHONE_CLASS_ID] = 0.625;

    // Anchor 1: score = 0.72
    const b1 = stride;
    data[b1 + 0] = 200;
    data[b1 + 1] = 200;
    data[b1 + 2] = 50;
    data[b1 + 3] = 90;
    data[b1 + 4] = 0.9;
    data[b1 + 5 + COCO_CELL_PHONE_CLASS_ID] = 0.8;

    const res = decodeYoloxPhoneOutput(data, 2, stride, 416, 416, 0.45);
    expect(res.detected).toBe(true);
    expect(res.score).toBeCloseTo(0.72, 4);
    expect(res.box?.x).toBe(175);
    expect(res.box?.y).toBe(155);
  });

  it('handles invalid inputs and tiny boxes safely', () => {
    expect(decodeYoloxPhoneOutput(new Float32Array(0), 0, stride, 640, 480).detected).toBe(false);
    expect(decodeYoloxPhoneOutput(new Float32Array(10), 1, 10, 640, 480).detected).toBe(false);

    const tiny = makeTensor(1);
    tiny[0] = 10;
    tiny[1] = 10;
    tiny[2] = 0.2;
    tiny[3] = 0.2;
    tiny[4] = 0.9;
    tiny[5 + COCO_CELL_PHONE_CLASS_ID] = 0.9;
    expect(decodeYoloxPhoneOutput(tiny, 1, stride, 416, 416, 0.45).detected).toBe(false);
  });

  it('decodes raw 3549-anchor YOLOX grid offsets (strides [8, 16, 32]) to pixel coordinates', () => {
    const numAnchors = 3549;
    const data = makeTensor(numAnchors);
    // Stride-32 starts at index 2704 + 676 = 3380; grid (gx=6, gy=3) -> index 3380 + 3*13 + 6 = 3425
    const idx = 3425;
    const b = idx * stride;
    data[b + 0] = 0.5; // cx = (0.5 + 6) * 32 = 208
    data[b + 1] = 0.5; // cy = (0.5 + 3) * 32 = 112
    data[b + 2] = Math.log(4); // w = 4 * 32 = 128
    data[b + 3] = Math.log(6); // h = 6 * 32 = 192
    data[b + 4] = 0.9;
    data[b + 5 + COCO_CELL_PHONE_CLASS_ID] = 0.9;

    const res = decodeYoloxPhoneOutput(data, numAnchors, stride, 416, 416, 0.45, YOLOX_INPUT_SIZE);
    expect(res.detected).toBe(true);
    expect(res.box?.x).toBeCloseTo(144, 0);
    expect(res.box?.y).toBeCloseTo(16, 0);
    expect(res.box?.width).toBeCloseTo(128, 0);
    expect(res.box?.height).toBeCloseTo(192, 0);
  });
});

describe('PhoneTemporalConfirm', () => {
  it('triggers immediately on 1 frame when score >= instantThreshold (0.55)', () => {
    const confirm = new PhoneTemporalConfirm();
    expect(confirm.record(true, 0.55, 0.55, 1000)).toEqual({ shouldReport: true });
    // Subsequent frames while still detected do not duplicate report
    expect(confirm.record(true, 0.80, 0.55, 1200)).toEqual({ shouldReport: false });
  });

  it('requires 2 consecutive frames for borderline detections (< 0.55)', () => {
    const confirm = new PhoneTemporalConfirm();
    expect(confirm.record(true, 0.48, 0.55, 1000)).toEqual({ shouldReport: false });
    expect(confirm.record(true, 0.49, 0.55, 1200)).toEqual({ shouldReport: true });
    expect(confirm.record(true, 0.50, 0.55, 1400)).toEqual({ shouldReport: false });
  });

  it('resets streak when detection drops', () => {
    const confirm = new PhoneTemporalConfirm();
    expect(confirm.record(true, 0.47, 0.55, 1000)).toEqual({ shouldReport: false });
    expect(confirm.record(false, 0, 0.55, 1200)).toEqual({ shouldReport: false });
    expect(confirm.record(true, 0.47, 0.55, 1400)).toEqual({ shouldReport: false });
    expect(confirm.record(true, 0.47, 0.55, 1600)).toEqual({ shouldReport: true });
  });

  it('respects cooldown and reset()', () => {
    const confirm = new PhoneTemporalConfirm();
    confirm.setCooldown(3, 1000);
    expect(confirm.record(true, 0.9, 0.55, 2500)).toEqual({ shouldReport: false });
    expect(confirm.record(true, 0.9, 0.55, 4000)).toEqual({ shouldReport: true });

    confirm.reset();
    expect(confirm.record(true, 0.9, 0.55, 4200)).toEqual({ shouldReport: true });
  });
});
