import { FaceLandmarker, FilesetResolver, ObjectDetector } from '@mediapipe/tasks-vision';
import {
  extractHeadPoseFromMatrix,
  extractLipAndFaceMetrics,
  type HeadPoseAngles,
  type LipMetrics,
} from '../proctoring/headAndLipMath';

interface DetectPhoneMessage {
  id: number;
  type: 'DETECT_PHONE';
  bitmap: ImageBitmap;
  threshold?: number;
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
let objectDetector: ObjectDetector | null = null;
let objectInitPromise: Promise<ObjectDetector> | null = null;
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

async function getWorkerObjectDetector(): Promise<ObjectDetector> {
  if (objectDetector) return objectDetector;
  if (objectInitPromise) return objectInitPromise;

  objectInitPromise = (async () => {
    try {
      const wasmFileset = await getLocalWasmFileset();
      const detector = await ObjectDetector.createFromOptions(wasmFileset, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float32/1/efficientdet_lite0.tflite',
        },
        scoreThreshold: 0.35,
        runningMode: 'IMAGE',
        categoryAllowlist: ['cell phone'],
      });
      objectDetector = detector;
      return detector;
    } catch (err) {
      console.warn('[WorkerDetector] Failed to init MediaPipe ObjectDetector in worker:', err);
      throw err;
    } finally {
      objectInitPromise = null;
    }
  })();

  return objectInitPromise;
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

  if (data.type === 'DETECT_PHONE') {
    const { id, bitmap, threshold = 0.6 } = data;
    try {
      const detector = await getWorkerObjectDetector();
      const results = detector.detect(bitmap);

      let detected = false;
      let maxScore = 0;
      let matchedBox: { x: number; y: number; width: number; height: number; score?: number } | undefined;

      if (results?.detections && results.detections.length > 0) {
        for (const d of results.detections) {
          const cat = d.categories?.[0];
          const catName = (cat?.categoryName || '').toLowerCase();
          const score = cat?.score ?? 0;

          if ((catName === 'cell phone' || catName === 'phone') && score >= threshold) {
            detected = true;
            if (score > maxScore) {
              maxScore = score;
              if (d.boundingBox) {
                matchedBox = {
                  x: d.boundingBox.originX,
                  y: d.boundingBox.originY,
                  width: d.boundingBox.width,
                  height: d.boundingBox.height,
                  score,
                };
              }
            }
          }
        }
      }

      self.postMessage({
        id,
        type: 'DETECT_PHONE_RESULT',
        result: {
          detected,
          score: maxScore > 0 ? maxScore : undefined,
          box: matchedBox,
        },
      });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      self.postMessage({
        id,
        type: 'DETECT_PHONE_RESULT',
        error: errMsg,
        result: { detected: false },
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
