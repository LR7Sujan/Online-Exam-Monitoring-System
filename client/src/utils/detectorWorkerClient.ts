import type { PhoneCheckResult, PhoneBoundingBox } from './phoneDetector';
import { detectPhoneInVideo } from './phoneDetector';
import { isLegacyPhoneDetectorEnabled } from '../proctoring/phoneDetectorV2';
import type { AnalyzeFaceWorkerResult } from '../workers/detector.worker';

export type FaceTrackerStatus = 'starting' | 'active' | 'unavailable';

export interface WorkerPhoneDetectResult extends PhoneCheckResult {
  candidates?: PhoneBoundingBox[];
  glareScore?: number;
  runtime?: 'webgpu' | 'wasm' | 'legacy';
  inferenceMs?: number;
  twoPassUsed?: boolean;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

class DetectorWorkerClient {
  private worker: Worker | null = null;
  private phoneWorker: Worker | null = null;
  private reqId = 0;
  private pending = new Map<number, PendingRequest>();
  private failedToInit = false;
  private faceAnalyzeInFlight = false;
  private phoneDetectInFlight = false;
  private faceStatus: FaceTrackerStatus = 'starting';
  private faceInitPromise: Promise<FaceTrackerStatus> | null = null;
  private phoneStatus: FaceTrackerStatus = 'starting';
  private phoneInitPromise: Promise<FaceTrackerStatus> | null = null;

  private initWorker(): Worker | null {
    if (this.failedToInit) return null;
    if (this.worker) return this.worker;

    try {
      if (typeof window === 'undefined' || typeof Worker === 'undefined') {
        this.failedToInit = true;
        this.faceStatus = 'unavailable';
        return null;
      }

      this.worker = new Worker(
        new URL('../workers/detector.worker.ts', import.meta.url),
        { type: 'module' }
      );

      this.worker.onmessage = (e: MessageEvent<{ id: number; type: string; result: unknown; error?: string }>) => {
        const { id, result, error } = e.data || {};
        const p = this.pending.get(id);
        if (p) {
          clearTimeout(p.timer);
          this.pending.delete(id);
          if (error) {
            p.reject(new Error(error));
          } else {
            p.resolve(result);
          }
        }
      };

      this.worker.onerror = (err) => {
        console.warn('[DetectorWorkerClient] Worker error:', err);
      };

      return this.worker;
    } catch (err) {
      console.warn('[DetectorWorkerClient] Could not instantiate worker, using inline fallback:', err);
      this.failedToInit = true;
      this.faceStatus = 'unavailable';
      return null;
    }
  }

  private initPhoneWorker(): Worker | null {
    if (this.failedToInit) return null;
    if (this.phoneWorker) return this.phoneWorker;

    try {
      if (typeof window === 'undefined' || typeof Worker === 'undefined') {
        this.phoneStatus = 'unavailable';
        return null;
      }

      this.phoneWorker = new Worker(
        new URL('../workers/detector.worker.ts', import.meta.url),
        { type: 'module' }
      );

      this.phoneWorker.onmessage = (e: MessageEvent<{ id: number; type: string; result: unknown; error?: string }>) => {
        const { id, result, error } = e.data || {};
        const p = this.pending.get(id);
        if (p) {
          clearTimeout(p.timer);
          this.pending.delete(id);
          if (error) {
            p.reject(new Error(error));
          } else {
            p.resolve(result);
          }
        }
      };

      this.phoneWorker.onerror = (err) => {
        console.warn('[DetectorWorkerClient] Phone worker error:', err);
      };

      return this.phoneWorker;
    } catch (err) {
      console.warn('[DetectorWorkerClient] Could not instantiate phone worker:', err);
      this.phoneStatus = 'unavailable';
      return null;
    }
  }

  public getFaceTrackerStatus(): FaceTrackerStatus {
    return this.faceStatus;
  }

  public async initFaceLandmarker(): Promise<FaceTrackerStatus> {
    if (this.faceStatus === 'active') return 'active';
    if (this.faceInitPromise) return this.faceInitPromise;

    const worker = this.initWorker();
    if (!worker || typeof createImageBitmap === 'undefined') {
      this.faceStatus = 'unavailable';
      return 'unavailable';
    }

    this.faceStatus = 'starting';
    this.faceInitPromise = (async () => {
      const id = ++this.reqId;
      try {
        await new Promise<{ ready: boolean }>((resolve, reject) => {
          const timer = setTimeout(() => {
            this.pending.delete(id);
            reject(new Error('FaceLandmarker initialization timed out'));
          }, 15000);
          this.pending.set(id, {
            resolve: (v) => resolve(v as { ready: boolean }),
            reject,
            timer,
          });
          worker.postMessage({ id, type: 'INIT_FACE_LANDMARKER' });
        });
        this.faceStatus = 'active';
        return 'active';
      } catch (err) {
        console.warn('[DetectorWorkerClient] FaceLandmarker unavailable:', err);
        this.faceStatus = 'unavailable';
        return 'unavailable';
      } finally {
        this.faceInitPromise = null;
      }
    })();

    return this.faceInitPromise;
  }

  /**
   * Captures an ImageBitmap and runs FaceLandmarker in the Web Worker.
   * Drops/skips frames when a previous frame is still in flight so there is zero backlog.
   */
  public async analyzeFace(video: HTMLVideoElement): Promise<AnalyzeFaceWorkerResult | null> {
    if (!video || video.readyState < 2 || video.videoWidth <= 0) {
      return null;
    }
    if (this.faceAnalyzeInFlight) {
      // Drop frame when worker is busy with previous frame
      return null;
    }
    const worker = this.initWorker();
    if (!worker || typeof createImageBitmap === 'undefined') {
      this.faceStatus = 'unavailable';
      return null;
    }

    this.faceAnalyzeInFlight = true;
    try {
      const bitmap = await createImageBitmap(video, {
        resizeWidth: 320,
        resizeHeight: 240,
        resizeQuality: 'low',
      });

      const id = ++this.reqId;
      const result = await new Promise<AnalyzeFaceWorkerResult>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error('ANALYZE_FACE timed out'));
        }, 1200);

        this.pending.set(id, {
          resolve: (val) => resolve(val as AnalyzeFaceWorkerResult),
          reject,
          timer,
        });

        worker.postMessage(
          {
            id,
            type: 'ANALYZE_FACE',
            bitmap,
            timestampMs: performance.now(),
          },
          [bitmap]
        );
      });

      this.faceStatus = 'active';
      return result;
    } catch {
      return null;
    } finally {
      this.faceAnalyzeInFlight = false;
    }
  }

  public getPhoneDetectorStatus(): FaceTrackerStatus {
    return this.phoneStatus;
  }

  public async initPhoneDetector(): Promise<FaceTrackerStatus> {
    if (isLegacyPhoneDetectorEnabled()) {
      this.phoneStatus = 'active';
      return 'active';
    }
    if (this.phoneStatus === 'active') return 'active';
    if (this.phoneInitPromise) return this.phoneInitPromise;

    const worker = this.initPhoneWorker();
    if (!worker || typeof createImageBitmap === 'undefined') {
      this.phoneStatus = 'unavailable';
      return 'unavailable';
    }

    this.phoneStatus = 'starting';
    this.phoneInitPromise = (async () => {
      const id = ++this.reqId;
      try {
        await new Promise<{ ready: boolean }>((resolve, reject) => {
          const timer = setTimeout(() => {
            this.pending.delete(id);
            reject(new Error('YOLOX phone detector initialization timed out'));
          }, 25000);
          this.pending.set(id, {
            resolve: (v) => resolve(v as { ready: boolean }),
            reject,
            timer,
          });
          worker.postMessage({ id, type: 'INIT_PHONE_DETECTOR' });
        });
        this.phoneStatus = 'active';
        return 'active';
      } catch (err) {
        console.warn('[DetectorWorkerClient] YOLOX phone detector unavailable:', err);
        this.phoneStatus = 'unavailable';
        return 'unavailable';
      } finally {
        this.phoneInitPromise = null;
      }
    })();

    return this.phoneInitPromise;
  }

  public async detectPhone(
    video: HTMLVideoElement,
    threshold = 0.4,
    options?: { highThreshold?: number; enableRoiPass?: boolean }
  ): Promise<WorkerPhoneDetectResult> {
    if (!video || video.readyState < 2 || video.videoWidth <= 0) {
      return { detected: false };
    }
    if (this.phoneDetectInFlight) {
      return { detected: false };
    }

    if (isLegacyPhoneDetectorEnabled()) {
      const t0 = performance.now();
      const res = await detectPhoneInVideo(video, threshold);
      this.phoneStatus = 'active';
      return {
        ...res,
        runtime: 'legacy',
        inferenceMs: Number((performance.now() - t0).toFixed(1)),
      };
    }

    const worker = this.initPhoneWorker();
    if (!worker || typeof createImageBitmap === 'undefined') {
      this.phoneStatus = 'unavailable';
      return { detected: false };
    }

    this.phoneDetectInFlight = true;
    try {
      // Preserve native webcam resolution (no 320x240 low-quality downscale) for small/angled phone recall
      const bitmap = await createImageBitmap(video);

      const id = ++this.reqId;
      const result = await new Promise<WorkerPhoneDetectResult>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error('YOLOX worker timed out'));
        }, 5000);

        this.pending.set(id, {
          resolve: (val) => {
            const res = val as WorkerPhoneDetectResult;
            resolve(res || { detected: false });
          },
          reject,
          timer,
        });

        worker.postMessage(
          {
            id,
            type: 'DETECT_PHONE',
            bitmap,
            threshold,
            highThreshold: options?.highThreshold ?? 0.7,
            enableRoiPass: options?.enableRoiPass ?? true,
          },
          [bitmap]
        );
      });
      this.phoneStatus = 'active';
      return result;
    } catch {
      return { detected: false };
    } finally {
      this.phoneDetectInFlight = false;
    }
  }

  public terminate(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    if (this.phoneWorker) {
      this.phoneWorker.terminate();
      this.phoneWorker = null;
    }
    this.pending.forEach((p) => {
      clearTimeout(p.timer);
      p.reject(new Error('Worker terminated'));
    });
    this.pending.clear();
    this.faceAnalyzeInFlight = false;
    this.phoneDetectInFlight = false;
    this.faceStatus = 'starting';
    this.phoneStatus = 'starting';
  }
}

export const detectorWorkerClient = new DetectorWorkerClient();
