import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import * as ort from 'onnxruntime-web';
import {
  extractHeadPoseFromMatrix,
  extractLipAndFaceMetrics,
  type HeadPoseAngles,
  type LipMetrics,
} from '../proctoring/headAndLipMath';
import {
  decodeYoloxPhoneCandidates,
  nonMaxSuppression,
  YOLOX_INPUT_SIZE,
  type YoloxRoi,
} from '../proctoring/yoloxPostprocess';

interface DetectPhoneMessage {
  id: number;
  type: 'DETECT_PHONE';
  bitmap: ImageBitmap;
  threshold?: number;
  highThreshold?: number;
  enableRoiPass?: boolean;
}

interface InitPhoneDetectorMessage {
  id: number;
  type: 'INIT_PHONE_DETECTOR';
}

interface DetectFaceMessage {
  id: number;
  type: 'DETECT_FACE';
  bitmap: ImageBitmap;
}

interface InitFaceLandmarkerMessage {
  id: number;
  type: 'INIT_FACE_LANDMARKER';
}

interface AnalyzeFaceMessage {
  id: number;
  type: 'ANALYZE_FACE';
  bitmap: ImageBitmap;
  timestampMs: number;
}

type WorkerMessage =
  | DetectPhoneMessage
  | InitPhoneDetectorMessage
  | DetectFaceMessage
  | InitFaceLandmarkerMessage
  | AnalyzeFaceMessage;

export interface AnalyzeFaceWorkerResult {
  faceCount: number;
  pose: HeadPoseAngles | null;
  lip: LipMetrics | null;
  faceSize: number;
  confidence: number;
  isBlurryOrDark: boolean;
  averageLuminance: number;
  inferenceMs: number;
}

let visionFilesetPromise: Promise<Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>> | null = null;
let yoloxSession: ort.InferenceSession | null = null;
let yoloxRuntime: 'webgpu' | 'wasm' = 'wasm';
let yoloxInitPromise: Promise<{ session: ort.InferenceSession; runtime: 'webgpu' | 'wasm' }> | null = null;
let yoloxCanvas: OffscreenCanvas | null = null;
let yoloxCtx: OffscreenCanvasRenderingContext2D | null = null;
let faceLandmarker: FaceLandmarker | null = null;
let faceInitPromise: Promise<FaceLandmarker> | null = null;
let lastVideoTimestampMs = 0;

function getLocalWasmFileset() {
  if (!visionFilesetPromise) {
    const wasmRoot = `${self.location.origin}/mediapipe/wasm`;
    visionFilesetPromise = (async () => {
      // Ensure ModuleFactory is registered in strict ESM module workers
      if (!(self as unknown as Record<string, unknown>).ModuleFactory) {
        const mod = (await import(/* @vite-ignore */ `${wasmRoot}/vision_wasm_module_internal.js`)) as {
          default?: unknown;
        };
        if (mod?.default) {
          (self as unknown as Record<string, unknown>).ModuleFactory = mod.default;
        }
      }
      return FilesetResolver.forVisionTasks(wasmRoot);
    })().catch((err) => {
      visionFilesetPromise = null;
      throw err;
    });
  }
  return visionFilesetPromise;
}

async function getYoloxPhoneSession(): Promise<{ session: ort.InferenceSession; runtime: 'webgpu' | 'wasm' }> {
  if (yoloxSession) return { session: yoloxSession, runtime: yoloxRuntime };
  if (yoloxInitPromise) return yoloxInitPromise;

  yoloxInitPromise = (async () => {
    try {
      ort.env.wasm.wasmPaths = `${self.location.origin}/ort/`;
      ort.env.wasm.numThreads = 1;

      const navGpu = (self.navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } })?.gpu;
      const hasWebGpu = Boolean(navGpu && (await navGpu.requestAdapter().catch(() => null)));

      if (hasWebGpu) {
        try {
          const tinyUrl = `${self.location.origin}/models/yolox_tiny.onnx`;
          const sess = await ort.InferenceSession.create(tinyUrl, {
            executionProviders: ['webgpu'],
            graphOptimizationLevel: 'all',
          });
          yoloxSession = sess;
          yoloxRuntime = 'webgpu';
          return { session: sess, runtime: 'webgpu' as const };
        } catch (gpuErr) {
          console.warn('[WorkerDetector] WebGPU YOLOX-Tiny failed, falling back to WASM YOLOX-Nano:', gpuErr);
        }
      }

      const nanoUrl = `${self.location.origin}/models/yolox_nano.onnx`;
      const sess = await ort.InferenceSession.create(nanoUrl, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });
      yoloxSession = sess;
      yoloxRuntime = 'wasm';
      return { session: sess, runtime: 'wasm' as const };
    } catch (err) {
      console.warn('[WorkerDetector] Failed to init YOLOX ONNX session in worker:', err);
      throw err;
    } finally {
      yoloxInitPromise = null;
    }
  })();

  return yoloxInitPromise;
}

let yoloxRoiCycle = 0;

function preprocessYoloxBitmap(bitmap: ImageBitmap, roi?: YoloxRoi): ort.Tensor {
  if (!yoloxCanvas) {
    yoloxCanvas = new OffscreenCanvas(YOLOX_INPUT_SIZE, YOLOX_INPUT_SIZE);
    yoloxCtx = yoloxCanvas.getContext('2d', { willReadFrequently: true });
  }
  const ctx = yoloxCtx!;
  const vw = roi ? roi.width : bitmap.width || YOLOX_INPUT_SIZE;
  const vh = roi ? roi.height : bitmap.height || YOLOX_INPUT_SIZE;
  const scale = Math.min(YOLOX_INPUT_SIZE / vw, YOLOX_INPUT_SIZE / vh);
  const nw = Math.round(vw * scale);
  const nh = Math.round(vh * scale);

  ctx.fillStyle = 'rgb(114, 114, 114)';
  ctx.fillRect(0, 0, YOLOX_INPUT_SIZE, YOLOX_INPUT_SIZE);
  if (roi) {
    ctx.drawImage(bitmap, roi.x, roi.y, roi.width, roi.height, 0, 0, nw, nh);
  } else {
    ctx.drawImage(bitmap, 0, 0, nw, nh);
  }

  const img = ctx.getImageData(0, 0, YOLOX_INPUT_SIZE, YOLOX_INPUT_SIZE).data;
  const hw = YOLOX_INPUT_SIZE * YOLOX_INPUT_SIZE;
  const arr = new Float32Array(3 * hw);
  for (let i = 0; i < hw; i++) {
    const p = i * 4;
    // Megvii YOLOX ONNX expects BGR 0..255
    arr[i] = img[p + 2];
    arr[hw + i] = img[p + 1];
    arr[2 * hw + i] = img[p];
  }
  return new ort.Tensor('float32', arr, [1, 3, YOLOX_INPUT_SIZE, YOLOX_INPUT_SIZE]);
}

function selectZoomRoi(vw: number, vh: number, cycle: number): YoloxRoi {
  // Cycle through lower half (hands/phone area) and left/right edges
  const mode = cycle % 3;
  if (mode === 0) {
    return { x: 0, y: Math.round(vh * 0.35), width: vw, height: Math.round(vh * 0.65) };
  }
  if (mode === 1) {
    return { x: 0, y: Math.round(vh * 0.2), width: Math.round(vw * 0.6), height: Math.round(vh * 0.8) };
  }
  return { x: Math.round(vw * 0.4), y: Math.round(vh * 0.2), width: Math.round(vw * 0.6), height: Math.round(vh * 0.8) };
}

function estimateGlareLikelihood(
  box: { x: number; y: number; width: number; height: number },
  vw: number,
  vh: number
): number {
  if (!yoloxCtx) return 0;
  const scale = Math.min(YOLOX_INPUT_SIZE / Math.max(1, vw), YOLOX_INPUT_SIZE / Math.max(1, vh));
  const sx = Math.max(0, Math.floor(box.x * scale));
  const sy = Math.max(0, Math.floor(box.y * scale));
  const sw = Math.max(2, Math.min(YOLOX_INPUT_SIZE - sx, Math.floor(box.width * scale)));
  const sh = Math.max(2, Math.min(YOLOX_INPUT_SIZE - sy, Math.floor(box.height * scale)));
  try {
    const data = yoloxCtx.getImageData(sx, sy, sw, sh).data;
    let glarePixels = 0;
    let total = 0;
    for (let i = 0; i < data.length; i += 16) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max > 235 && max - min < 22) {
        glarePixels += 1;
      }
      total += 1;
    }
    return total > 0 ? Number((glarePixels / total).toFixed(3)) : 0;
  } catch {
    return 0;
  }
}

async function getWorkerFaceLandmarker(): Promise<FaceLandmarker> {
  if (faceLandmarker) return faceLandmarker;
  if (faceInitPromise) return faceInitPromise;

  faceInitPromise = (async () => {
    try {
      const wasmFileset = await getLocalWasmFileset();
      const landmarker = await FaceLandmarker.createFromOptions(wasmFileset, {
        baseOptions: {
          modelAssetPath: `${self.location.origin}/models/face_landmarker.task`,
        },
        runningMode: 'VIDEO',
        numFaces: 2,
        minFaceDetectionConfidence: 0.45,
        minFacePresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
      });
      faceLandmarker = landmarker;
      return landmarker;
    } catch (err) {
      console.warn('[WorkerDetector] Failed to init FaceLandmarker in worker:', err);
      throw err;
    } finally {
      faceInitPromise = null;
    }
  })();

  return faceInitPromise;
}

let frameCheckCanvas: OffscreenCanvas | null = null;
let frameCheckCtx: OffscreenCanvasRenderingContext2D | null = null;

function inspectFrameQuality(bitmap: ImageBitmap): {
  isBlurryOrDark: boolean;
  averageLuminance: number;
} {
  try {
    if (!frameCheckCanvas) {
      frameCheckCanvas = new OffscreenCanvas(48, 36);
      frameCheckCtx = frameCheckCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!frameCheckCtx) {
      return { isBlurryOrDark: false, averageLuminance: 128 };
    }
    frameCheckCtx.drawImage(bitmap, 0, 0, 48, 36);
    const data = frameCheckCtx.getImageData(0, 0, 48, 36).data;
    const totalPixels = 48 * 36;
    let totalLum = 0;
    let edgeSum = 0;
    let prevLum = 0;

    for (let i = 0; i < totalPixels; i++) {
      const idx = i * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      totalLum += lum;
      if (i > 0) {
        edgeSum += Math.abs(lum - prevLum);
      }
      prevLum = lum;
    }

    const avgLum = totalLum / totalPixels;
    const avgEdge = edgeSum / Math.max(1, totalPixels - 1);
    const isBlurryOrDark = avgLum < 12 || avgLum > 250 || avgEdge < 1.2;
    return { isBlurryOrDark, averageLuminance: avgLum };
  } catch {
    return { isBlurryOrDark: false, averageLuminance: 128 };
  }
}

self.onmessage = async (e: MessageEvent<WorkerMessage>) => {
  const data = e.data;
  if (!data) return;

  if (data.type === 'INIT_FACE_LANDMARKER') {
    const { id } = data;
    try {
      await getWorkerFaceLandmarker();
      self.postMessage({
        id,
        type: 'INIT_FACE_LANDMARKER_RESULT',
        result: { ready: true },
      });
    } catch (err: unknown) {
      self.postMessage({
        id,
        type: 'INIT_FACE_LANDMARKER_RESULT',
        error: err instanceof Error ? err.message : String(err),
        result: { ready: false },
      });
    }
    return;
  }

  if (data.type === 'ANALYZE_FACE') {
    const { id, bitmap, timestampMs } = data;
    const t0 = performance.now();
    try {
      const quality = inspectFrameQuality(bitmap);
      const landmarker = await getWorkerFaceLandmarker();
      const monotonicTs = Math.max(lastVideoTimestampMs + 1, Math.round(timestampMs || performance.now()));
      lastVideoTimestampMs = monotonicTs;

      const res = landmarker.detectForVideo(bitmap, monotonicTs);
      const faceCount = res.faceLandmarks?.length ?? 0;

      let pose: HeadPoseAngles | null = null;
      let lip: LipMetrics | null = null;
      let faceSize = 0;

      if (faceCount > 0) {
        const landmarks = res.faceLandmarks[0];
        const blendshapes = res.faceBlendshapes?.[0]?.categories;
        const matrix = res.facialTransformationMatrixes?.[0]?.data;

        if (matrix && matrix.length >= 12) {
          pose = extractHeadPoseFromMatrix(matrix);
        }
        const extracted = extractLipAndFaceMetrics(landmarks, blendshapes);
        if (extracted) {
          lip = extracted.lip;
          faceSize = extracted.faceSize;
        }
      }

      const inferenceMs = performance.now() - t0;
      const result: AnalyzeFaceWorkerResult = {
        faceCount,
        pose,
        lip,
        faceSize,
        confidence: faceCount > 0 ? 1 : 0,
        isBlurryOrDark: quality.isBlurryOrDark,
        averageLuminance: quality.averageLuminance,
        inferenceMs,
      };

      self.postMessage({
        id,
        type: 'ANALYZE_FACE_RESULT',
        result,
      });
    } catch (err: unknown) {
      self.postMessage({
        id,
        type: 'ANALYZE_FACE_RESULT',
        error: err instanceof Error ? err.message : String(err),
        result: {
          faceCount: 0,
          pose: null,
          lip: null,
          faceSize: 0,
          confidence: 0,
          isBlurryOrDark: false,
          averageLuminance: 128,
          inferenceMs: performance.now() - t0,
        } satisfies AnalyzeFaceWorkerResult,
      });
    } finally {
      bitmap.close();
    }
    return;
  }

  if (data.type === 'INIT_PHONE_DETECTOR') {
    const { id } = data;
    try {
      const { runtime } = await getYoloxPhoneSession();
      self.postMessage({
        id,
        type: 'INIT_PHONE_DETECTOR_RESULT',
        result: { ready: true, runtime },
      });
    } catch (err: unknown) {
      self.postMessage({
        id,
        type: 'INIT_PHONE_DETECTOR_RESULT',
        error: err instanceof Error ? err.message : String(err),
        result: { ready: false },
      });
    }
    return;
  }

  if (data.type === 'DETECT_PHONE') {
    const {
      id,
      bitmap,
      threshold = 0.4,
      highThreshold = 0.7,
      enableRoiPass = true,
    } = data;
    const t0 = performance.now();
    try {
      const { session, runtime } = await getYoloxPhoneSession();
      const vw = bitmap.width || YOLOX_INPUT_SIZE;
      const vh = bitmap.height || YOLOX_INPUT_SIZE;

      const tensor = preprocessYoloxBitmap(bitmap);
      const outMap = await session.run({ [session.inputNames[0]]: tensor });
      const out = outMap[session.outputNames[0]];
      let candidates = decodeYoloxPhoneCandidates(
        out.data as Float32Array,
        out.dims[1],
        out.dims[2],
        vw,
        vh,
        threshold
      );

      let twoPassUsed = false;
      const topScore = candidates[0]?.score ?? 0;
      const glareScore = candidates[0] ? estimateGlareLikelihood(candidates[0], vw, vh) : 0;

      // Second pass on zoomed ROI every 3rd unconfident cycle when main pass is not already confident
      if (enableRoiPass && topScore < highThreshold && vw >= 480 && vh >= 360) {
        yoloxRoiCycle += 1;
        if (yoloxRoiCycle % 3 === 0) {
          twoPassUsed = true;
          const roi = selectZoomRoi(vw, vh, Math.floor(yoloxRoiCycle / 3));
          const roiTensor = preprocessYoloxBitmap(bitmap, roi);
          const roiOutMap = await session.run({ [session.inputNames[0]]: roiTensor });
          const roiOut = roiOutMap[session.outputNames[0]];
          const roiCandidates = decodeYoloxPhoneCandidates(
            roiOut.data as Float32Array,
            roiOut.dims[1],
            roiOut.dims[2],
            roi.width,
            roi.height,
            threshold,
            YOLOX_INPUT_SIZE,
            { x: roi.x, y: roi.y, fullWidth: vw, fullHeight: vh }
          );
          if (roiCandidates.length > 0) {
            candidates = nonMaxSuppression([...candidates, ...roiCandidates], 0.45);
          }
        }
      }

      const best = candidates[0];
      const inferenceMs = Number((performance.now() - t0).toFixed(1));

      self.postMessage({
        id,
        type: 'DETECT_PHONE_RESULT',
        result: best
          ? {
              detected: true,
              score: best.score,
              box: best,
              candidates,
              glareScore,
              runtime,
              inferenceMs,
              twoPassUsed,
            }
          : {
              detected: false,
              candidates: [],
              glareScore: 0,
              runtime,
              inferenceMs,
              twoPassUsed,
            },
      });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      self.postMessage({
        id,
        type: 'DETECT_PHONE_RESULT',
        error: errMsg,
        result: { detected: false, candidates: [] },
      });
    } finally {
      bitmap.close();
    }
  } else if (data.type === 'DETECT_FACE') {
    const { id, bitmap } = data;
    try {
      const width = bitmap.width || 320;
      const height = bitmap.height || 240;
      const quality = inspectFrameQuality(bitmap);

      self.postMessage({
        id,
        type: 'DETECT_FACE_RESULT',
        result: {
          isCoveredOrDark: quality.isBlurryOrDark,
          averageLuminance: quality.averageLuminance,
          width,
          height,
        },
      });
    } catch (err: unknown) {
      self.postMessage({
        id,
        type: 'DETECT_FACE_RESULT',
        error: String(err),
        result: { isCoveredOrDark: false, averageLuminance: 128 },
      });
    } finally {
      bitmap.close();
    }
  }
};
