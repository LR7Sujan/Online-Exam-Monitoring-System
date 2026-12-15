import { test, expect } from '@playwright/test';

test.describe('Head Pose & Lip Movement Worker + Readiness E2E', () => {
  test('serves local FaceLandmarker model and WASM assets and initializes worker without CDN model fetch', async ({ page }) => {
    const cdnModelRequests: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (url.includes('face_landmarker') && !url.startsWith('http://localhost:5174')) {
        cdnModelRequests.push(url);
      }
    });

    await page.goto('/login');

    // Verify local model & WASM assets are reachable
    const modelRes = await page.request.get('http://localhost:5174/models/face_landmarker.task', {
      method: 'HEAD',
    });
    expect(modelRes.status()).toBe(200);

    const wasmRes = await page.request.get('http://localhost:5174/mediapipe/wasm/vision_wasm_internal.wasm', {
      method: 'HEAD',
    });
    expect(wasmRes.status()).toBe(200);

    // Verify worker initializes FaceLandmarker locally in browser without blocking main thread
    const workerInit = await page.evaluate(async () => {
      const worker = new Worker('/src/workers/detector.worker.ts', { type: 'module' });
      return await new Promise<{ ready: boolean; error?: string; durationMs: number }>((resolve) => {
        const t0 = performance.now();
        const timeout = setTimeout(() => {
          worker.terminate();
          resolve({ ready: false, error: 'timeout', durationMs: performance.now() - t0 });
        }, 15000);
        worker.onmessage = (e) => {
          if (e.data?.type === 'INIT_FACE_LANDMARKER_RESULT') {
            clearTimeout(timeout);
            worker.terminate();
            resolve({
              ready: Boolean(e.data?.result?.ready),
              error: e.data?.error,
              durationMs: performance.now() - t0,
            });
          }
        };
        worker.onerror = (err) => {
          clearTimeout(timeout);
          worker.terminate();
          resolve({ ready: false, error: String(err.message || err), durationMs: performance.now() - t0 });
        };
        worker.postMessage({ id: 1, type: 'INIT_FACE_LANDMARKER' });
      });
    });

    expect(cdnModelRequests).toHaveLength(0);
    expect(workerInit.error ?? '').toBe('');
    expect(workerInit.ready).toBe(true);
  });

  test('readiness checklist shows Face tracking indicator when camera activates', async ({ page, request }) => {
    const email = `e2e.headlip.${Date.now()}@proctoriq.io`;
    const reg = await request.post('http://localhost:4001/api/auth/register', {
      data: {
        email,
        password: 'Password123!',
        fullName: 'Head Lip E2E Student',
        role: 'STUDENT',
      },
    });
    expect(reg.status()).toBe(201);

    await page.goto('/login');
    await page.fill('input[type="email"]', email);
    await page.fill('input[type="password"]', 'Password123!');
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/student|\/home/, { timeout: 15000 });
    await page.goto('/student');

    const startBtn = page
      .locator('button:has-text("Launch Pre-Exam Checklist"), button:has-text("Resume Active Session")')
      .first();
    await expect(startBtn).toBeVisible({ timeout: 10000 });
    await startBtn.click();

    await expect(page.locator('text=Pre-Flight Verification Kiosk')).toBeVisible({ timeout: 5000 });
    await page.click('button:has-text("Continue")');
    await page.click('[data-testid="activate-webcam-button"]');
    await expect(page.locator('[data-testid="face-tracking-status"]')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('[data-testid="face-tracking-status"]')).toContainText(/Face tracking:\s*(Starting|Active|Unavailable)/);
  });
});
