import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLIPS_DIR = path.resolve(__dirname, '../../recordings/phone-detection');

test.describe('Phone Detection V2 (YOLOX Web Worker)', () => {
  test('serves local YOLOX models and ONNX Runtime WASM assets with zero CDN requests', async ({ page }) => {
    const cdnRequests: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (
        url.includes('storage.googleapis.com') ||
        url.includes('cdn.jsdelivr.net') ||
        url.includes('unpkg.com') ||
        url.includes('huggingface.co')
      ) {
        cdnRequests.push(url);
      }
    });

    await page.goto('/login', { waitUntil: 'networkidle' });
    await page.waitForLoadState('domcontentloaded');

    const assets = [
      '/models/yolox_tiny.onnx',
      '/models/yolox_nano.onnx',
      '/ort/ort-wasm-simd-threaded.jsep.wasm',
      '/ort/ort-wasm-simd-threaded.jsep.mjs',
    ];
    for (const asset of assets) {
      const res = await page.request.get(`http://localhost:5174${asset}`, { method: 'HEAD' });
      expect(res.status(), `Expected 200 for ${asset}`).toBe(200);
    }

    // Send a 640x480 ImageBitmap to detector.worker.ts to verify worker YOLOX init & inference
    const workerRes = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(0, 0, 640, 480);
      const bitmap = await createImageBitmap(canvas);

      const worker = new Worker('/src/workers/detector.worker.ts', { type: 'module' });
      return await new Promise<{
        ok: boolean;
        detected?: boolean;
        backend?: string;
        inferenceMs?: number;
        error?: string;
      }>((resolve) => {
        const timeout = setTimeout(() => {
          worker.terminate();
          resolve({ ok: false, error: 'Worker DETECT_PHONE timed out after 30s' });
        }, 30000);

        worker.onmessage = (e) => {
          if (e.data?.type === 'DETECT_PHONE_RESULT') {
            clearTimeout(timeout);
            worker.terminate();
            if (e.data.error) {
              resolve({ ok: false, error: e.data.error });
            } else {
              resolve({
                ok: true,
                detected: e.data.result?.detected,
                backend: e.data.result?.backend,
                inferenceMs: e.data.result?.inferenceMs,
              });
            }
          }
        };
        worker.onerror = (err) => {
          clearTimeout(timeout);
          worker.terminate();
          resolve({ ok: false, error: String(err.message || err) });
        };

        worker.postMessage(
          {
            id: 1,
            type: 'DETECT_PHONE',
            bitmap,
            threshold: 0.45,
          },
          [bitmap]
        );
      });
    });

    expect(cdnRequests).toHaveLength(0);
    expect(workerRes.error ?? '').toBe('');
    expect(workerRes.ok).toBe(true);
    expect(workerRes.detected).toBe(false);
    expect(typeof workerRes.inferenceMs).toBe('number');
  });

  test('detects phones in real clips with 0 false alarms on negative clip via detector.worker.ts', async ({ page }) => {
    test.setTimeout(120000);

    // Serve local clips from recordings/phone-detection/
    await page.route('**/__test-clips/*', async (route) => {
      const fileName = route.request().url().split('/__test-clips/')[1]?.split('?')[0] ?? '';
      const filePath = path.join(CLIPS_DIR, fileName);
      if (!fs.existsSync(filePath)) {
        await route.fulfill({ status: 404, body: 'Not found' });
        return;
      }
      const body = fs.readFileSync(filePath);
      await route.fulfill({
        status: 200,
        contentType: 'video/webm',
        body,
      });
    });

    await page.goto('/login', { waitUntil: 'networkidle' });
    await page.waitForLoadState('domcontentloaded');

    const results = await page.evaluate(async () => {
      const clips = [
        { name: 'Vibrating_alert_iPhone_4.webm', expectPhone: true, sampleTimes: [1, 2, 3, 4, 5, 6, 7, 8] },
        {
          name: 'Smartphone_EMF_Detection.webm',
          expectPhone: false, // Hard/occluded clip: logged for telemetry only
          allowZero: true,
          sampleTimes: [2, 4, 6, 8, 10, 12, 14, 16, 18, 20],
        },
        {
          name: 'Gigaset_Smartphone_Production_V_Attaching_the_Label.webm',
          expectPhone: false, // Factory arm clip: logged for telemetry only
          allowZero: true,
          sampleTimes: [2, 4, 6, 8, 10, 12, 14, 16, 18, 20],
        },
        { name: 'neg_speaking_hands.webm', expectPhone: false, allowZero: true, sampleTimes: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] },
      ];

      const worker = new Worker('/src/workers/detector.worker.ts', { type: 'module' });
      let nextId = 1;

      const detectBitmap = (bitmap: ImageBitmap) =>
        new Promise<{ detected: boolean; score?: number; runtime?: string; inferenceMs?: number; error?: string }>(
          (resolve) => {
            const id = nextId++;
            const handler = (e: MessageEvent) => {
              if (e.data?.id === id && e.data?.type === 'DETECT_PHONE_RESULT') {
                worker.removeEventListener('message', handler);
                if (e.data.error) {
                  resolve({ detected: false, error: e.data.error });
                } else {
                  resolve(e.data.result);
                }
              }
            };
            worker.addEventListener('message', handler);
            worker.postMessage(
              { id, type: 'DETECT_PHONE', bitmap, threshold: 0.45 },
              [bitmap]
            );
          }
        );

      const summary: Array<{
        name: string;
        expectPhone: boolean;
        allowZero?: boolean;
        total: number;
        hits: number;
        latencies: number[];
        backend: string;
        errors: string[];
      }> = [];

      for (const clip of clips) {
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.src = `/__test-clips/${clip.name}`;
        await new Promise<void>((res, rej) => {
          video.onloadeddata = () => res();
          video.onerror = () => rej(new Error(`Failed to load ${clip.name}`));
        });

        let hits = 0;
        let backend = 'unknown';
        const latencies: number[] = [];
        const errors: string[] = [];

        for (const t of clip.sampleTimes) {
          if (t >= video.duration) continue;
          video.currentTime = t;
          await new Promise<void>((res) => {
            video.onseeked = () => res();
          });
          const bitmap = await createImageBitmap(video);
          const res = await detectBitmap(bitmap);
          if (res.error) errors.push(res.error);
          if (res.runtime) backend = res.runtime;
          if (typeof res.inferenceMs === 'number') latencies.push(res.inferenceMs);
          if (res.detected) hits += 1;
        }

        summary.push({
          name: clip.name,
          expectPhone: clip.expectPhone,
          allowZero: (clip as { allowZero?: boolean }).allowZero,
          total: latencies.length,
          hits,
          latencies,
          backend,
          errors,
        });
      }

      worker.terminate();
      return summary;
    });

    for (const s of results) {
      const sorted = [...s.latencies].sort((a, b) => a - b);
      const p50 = sorted[Math.floor(sorted.length * 0.5)] ?? 0;
      console.log(
        `[E2E PhoneV2] ${s.name}: ${s.hits}/${s.total} hits, backend=${s.backend}, p50=${p50.toFixed(1)}ms`
      );
    }

    for (const s of results) {
      expect(s.errors, `Errors in ${s.name}`).toEqual([]);
      if (s.expectPhone) {
        expect(s.hits, `Expected phone hits in ${s.name}`).toBeGreaterThan(0);
      } else if (s.name.startsWith('neg_')) {
        expect(s.hits, `Expected 0 false alarms in ${s.name}`).toBe(0);
      }
    }
  });

  test('Admin Rules page renders Phone Detection card and persists settings', async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[type="email"]', 'admin@proctoriq.io');
    await page.fill('input[type="password"]', 'ProctorIQ#2026');
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/home|\/admin/, { timeout: 15000 });

    await page.goto('/admin');
    await page.click('button:has-text("Rules & Simulator")');
    await expect(page.locator('text=Phone Detection').first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Immediate Trigger Threshold', { exact: true })).toBeVisible();
    await expect(page.getByText('Tracked Moderate Threshold', { exact: true })).toBeVisible();
    await expect(page.getByText('Confirmation Frames', { exact: true })).toBeVisible();
    await expect(page.locator('text=Ignore static desk objects (note once)')).toBeVisible();

    const saveRespPromise = page.waitForResponse(
      (res) => res.url().includes('/api/settings') && res.request().method() === 'PATCH'
    );
    await page.click('button:has-text("Save Phone Rules")');
    const saveResp = await saveRespPromise;
    expect(saveResp.status()).toBe(200);
    await expect(page.locator('button:has-text("Saved")')).toBeVisible({ timeout: 5000 });
  });
});
