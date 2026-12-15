import type { PhoneCheckResult, PhoneBoundingBox } from './phoneDetector';
import { detectPhoneInVideo } from './phoneDetector';
import type { AnalyzeFaceWorkerResult } from '../workers/detector.worker';

export type FaceTrackerStatus = 'starting' | 'active' | 'unavailable';

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

class DetectorWorkerClient {
  private worker: Worker | null = null;
  private reqId = 0;
  private pending = new Map<number, PendingRequest>();
  private failedToInit = false;
  private faceAnalyzeInFlight = false;
  private faceStatus: FaceTrackerStatus = 'starting';
  private faceInitPromise: Promise<FaceTrackerStatus> | null = null;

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

  public async detectPhone(
    video: HTMLVideoElement,
    threshold = 0.6
  ): Promise<PhoneCheckResult> {
    if (!video || video.readyState < 2) {
      return { detected: false };
    }

    const worker = this.initWorker();
    if (!worker || typeof createImageBitmap === 'undefined') {
      return detectPhoneInVideo(video, threshold);
    }

    try {
      const bitmap = await createImageBitmap(video, {
        resizeWidth: 320,
        resizeHeight: 240,
        resizeQuality: 'low',
      });

      const id = ++this.reqId;
      return await new Promise<PhoneCheckResult>((resolve) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          detectPhoneInVideo(video, threshold).then(resolve).catch(() => resolve({ detected: false }));
        }, 600);

        this.pending.set(id, {
          resolve: (val) => {
            const res = val as { detected: boolean; score?: number; box?: PhoneBoundingBox };
            if (res && res.box && video.videoWidth && video.videoHeight) {
              const scaleX = video.videoWidth / 320;
              const scaleY = video.videoHeight / 240;
              resolve({
                detected: res.detected,
                score: res.score,
                box: {
                  x: res.box.x * scaleX,
                  y: res.box.y * scaleY,
                  width: res.box.width * scaleX,
                  height: res.box.height * scaleY,
                  score: res.score,
                },
              });
            } else {
              resolve(res || { detected: false });
            }
          },
          reject: () => {
            detectPhoneInVideo(video, threshold).then(resolve).catch(() => resolve({ detected: false }));
          },
          timer,
        });

        worker.postMessage(
          {
            id,
            type: 'DETECT_PHONE',
            bitmap,
            threshold,
          },
          [bitmap]
        );
      });
    } catch {
      return detectPhoneInVideo(video, threshold);
    }
  }

  public terminate(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.pending.forEach((p) => {
      clearTimeout(p.timer);
      p.reject(new Error('Worker terminated'));
    });
    this.pending.clear();
    this.faceAnalyzeInFlight = false;
    this.faceStatus = 'starting';
  }
}

export const detectorWorkerClient = new DetectorWorkerClient();
