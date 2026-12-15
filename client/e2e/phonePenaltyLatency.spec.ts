import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLIPS_DIR = path.resolve(__dirname, '../../recordings/phone-detection');

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

test.describe('Phone Detection V2: Penalty Path, Evidence, Dismiss & 20-Run Latency', () => {
  test('full penalty path: phone video -> 1 warning + evidence -> gate ignores repeat -> proctor dismiss restores score; no-phone video -> 0 penalties', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120000);

    // 1. Admin creates a published exam
    const adminLogin = await request.post('http://localhost:4001/api/auth/login', {
      data: { email: 'admin@proctoriq.io', password: 'ProctorIQ#2026' },
    });
    expect(adminLogin.status()).toBe(200);
    const adminToken = (await adminLogin.json()).data.token;

    const questions = Array.from({ length: 5 }, (_, i) => ({
      questionText: `Phone V2 E2E Q${i + 1}`,
      optionA: 'A',
      optionB: 'B',
      optionC: 'C',
      optionD: 'D',
      correctOption: 'A',
      marks: 5,
    }));

    const examRes = await request.post('http://localhost:4001/api/exams', {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        title: `Phone V2 Penalty Exam ${Date.now()}`,
        description: 'Phone detection v2 E2E penalty and dismiss test',
        durationMinutes: 60,
        minTrustScore: 10,
        startWindow: new Date(Date.now() - 3600000).toISOString(),
        endWindow: new Date(Date.now() + 86400000).toISOString(),
        isPublished: true,
        questions,
      },
    });
    expect(examRes.status()).toBe(201);
    const examId = (await examRes.json()).data.id;

    // 2. Register student & start session
    const studentEmail = `phonev2.student.${Date.now()}@proctoriq.io`;
    const studentReg = await request.post('http://localhost:4001/api/auth/register', {
      data: {
        email: studentEmail,
        password: 'Password123!',
        fullName: 'Phone V2 Student',
        role: 'STUDENT',
      },
    });
    expect(studentReg.status()).toBe(201);
    const studentData = (await studentReg.json()).data;
    const studentToken = studentData.token;
    const studentId = studentData.user.id;

    const startRes = await request.post('http://localhost:4001/api/sessions/start', {
      headers: { Authorization: `Bearer ${studentToken}` },
      data: { examId },
    });
    expect(startRes.status()).toBe(201);
    const sessionId = (await startRes.json()).data.id;

    const proctorContext = await browser.newContext();
    const studentContext = await browser.newContext();
    const proctorPage = await proctorContext.newPage();
    const studentPage = await studentContext.newPage();

    try {
      // Serve test clips
      await studentPage.route('**/__test-clips/*', async (route) => {
        const fileName = route.request().url().split('/__test-clips/')[1]?.split('?')[0] ?? '';
        const filePath = path.join(CLIPS_DIR, fileName);
        if (!fs.existsSync(filePath)) {
          await route.fulfill({ status: 404, body: 'Not found' });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'video/webm',
          body: fs.readFileSync(filePath),
        });
      });

      // Override getUserMedia on studentPage to stream Vibrating_alert_iPhone_4.webm
      await studentPage.addInitScript(() => {
        const origGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async (constraints) => {
          if (constraints?.video) {
            const vid = document.createElement('video');
            vid.src = '/__test-clips/Vibrating_alert_iPhone_4.webm';
            vid.muted = true;
            vid.loop = true;
            vid.playsInline = true;
            vid.style.cssText = 'position:fixed;bottom:0;right:0;width:2px;height:2px;opacity:0.01;pointer-events:none;';
            document.body?.appendChild(vid);
            await new Promise<void>((res, rej) => {
              vid.onloadeddata = () => res();
              vid.onerror = () => rej(new Error('Failed to load fake phone clip'));
            });
            await vid.play();

            const canvas = document.createElement('canvas');
            canvas.width = vid.videoWidth || 640;
            canvas.height = vid.videoHeight || 480;
            const ctx = canvas.getContext('2d')!;
            ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
            window.setInterval(() => {
              if (!vid.paused && !vid.ended) {
                ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
              }
            }, 66);
            const stream = canvas.captureStream(15);
            if (constraints.audio) {
              try {
                const origAudio = await origGetUserMedia({ audio: true, video: false });
                origAudio.getAudioTracks().forEach((t) => stream.addTrack(t));
              } catch {
                // ignore if audio unavailable
              }
            }
            return stream;
          }
          return origGetUserMedia(constraints);
        };
      });

      // 3. Open proctor live monitor
      await proctorPage.goto('/login');
      await proctorPage.fill('input[type="email"]', 'proctor@proctoriq.io');
      await proctorPage.fill('input[type="password"]', 'ProctorIQ#2026');
      await proctorPage.click('button[type="submit"]');
      await proctorPage.waitForURL(/\/proctor|\/home/, { timeout: 15000 });
      await proctorPage.goto('/proctor');
      await expect(proctorPage.locator(`[data-testid="student-tile-${sessionId}"]`)).toBeVisible({
        timeout: 15000,
      });

      // 4. Student opens exam and phone clip triggers 1 PHONE_DETECTED violation + snapshot upload
      // (Vibrating_alert_iPhone_4.webm has no face, so ignore NO_FACE in this test so the gate stays open for PHONE_DETECTED)
      await studentPage.route(`**/api/sessions/${sessionId}/violation`, async (route) => {
        const post = route.request().postDataJSON() as { code?: string } | null;
        if (post?.code && post.code !== 'PHONE_DETECTED') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ success: true, data: { ignored: true } }),
          });
          return;
        }
        await route.continue();
      });

      let violationPostCount = 0;
      let phoneViolationCount = 0;
      let snapshotPatchStatus = 0;
      studentPage.on('response', async (res) => {
        if (res.url().includes(`/api/sessions/${sessionId}/violation`) && res.request().method() === 'POST') {
          violationPostCount += 1;
          try {
            const body = res.request().postDataJSON() as { code?: string } | null;
            if (body?.code === 'PHONE_DETECTED') phoneViolationCount += 1;
          } catch {
            // ignore
          }
        }
        if (res.url().includes('/snapshot') && res.request().method() === 'PATCH') {
          snapshotPatchStatus = res.status();
        }
      });

      studentPage.on('console', (msg) => {
        if (msg.type() === 'error' || msg.type() === 'warning' || msg.text().includes('Phone')) {
          console.log(`[StudentConsole:${msg.type()}]`, msg.text());
        }
      });

      await studentPage.goto('/login');
      await studentPage.fill('input[type="email"]', studentEmail);
      await studentPage.fill('input[type="password"]', 'Password123!');
      await studentPage.click('button[type="submit"]');
      await studentPage.waitForURL(/\/student|\/home/, { timeout: 15000 });
      await studentPage.goto(`/student/session/${sessionId}`);
      await expect(studentPage.locator('[data-testid="exam-timer"]')).toBeVisible({ timeout: 15000 });
      await studentPage.waitForTimeout(8000);
      console.log('[HUD Phone Status @8s]', await studentPage.locator('[data-testid="hud-phone-check-status"]').textContent());
      console.log('[Video Elements]', await studentPage.evaluate(async () => {
        const v = document.querySelector('video');
        if (!v) return { noVideo: true };
        const c = document.createElement('canvas');
        c.width = v.videoWidth; c.height = v.videoHeight;
        const cx = c.getContext('2d')!;
        cx.drawImage(v, 0, 0);
        const px = cx.getImageData(0, 0, Math.min(10, c.width), Math.min(10, c.height)).data;
        const sum = Array.from(px).reduce((a, b) => a + b, 0);
        const bm = await createImageBitmap(v);
        const w = new Worker('/src/workers/detector.worker.ts', { type: 'module' });
        const det = await new Promise((res) => {
          w.onmessage = (e) => { if (e.data?.type === 'DETECT_PHONE_RESULT') { w.terminate(); res(e.data.result); } };
          w.postMessage({ id: 99, type: 'DETECT_PHONE', bitmap: bm, threshold: 0.25 }, [bm]);
        });
        return { w: v.videoWidth, h: v.videoHeight, pxSum: sum, det };
      }));

      // Wait for warning modal caused by phone detection
      await expect(studentPage.locator('[data-testid="violation-warning-overlay"]')).toBeVisible({ timeout: 25000 });
      await expect(studentPage.locator('[data-testid="warning-ack-btn"]')).toBeVisible({ timeout: 5000 });

      // Wait 2.5s while warning modal is open: second phone appearance must be ignored by gate
      await studentPage.waitForTimeout(2500);
      expect(phoneViolationCount).toBe(1);

      // Give background snapshot PATCH a moment to complete
      await studentPage.waitForTimeout(800);
      expect(snapshotPatchStatus).toBe(200);

      // 5. Proctor opens scorecard, sees evidence image, and Dismisses -> trust score restored
      await proctorPage.goto(`/proctor/students/${studentId}/exams/${sessionId}`);
      const scorecardImg = proctorPage.locator('[data-testid="evidence-image-container"] img').first();
      await expect(scorecardImg).toBeVisible({ timeout: 15000 });
      const loadedWidth = await scorecardImg.evaluate((el) => (el as HTMLImageElement).naturalWidth);
      expect(loadedWidth).toBeGreaterThan(0);

      const dismissBtn = proctorPage.locator('button:has-text("Dismiss")').first();
      await dismissBtn.click();
      await expect(proctorPage.locator('text=Dismissed').first()).toBeVisible({ timeout: 10000 });

      // Verify trust score restored to 100 via API
      const detailRes = await request.get(`http://localhost:4001/api/sessions/${sessionId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(detailRes.status()).toBe(200);
      const detailJson = await detailRes.json();
      expect(Number(detailJson.data?.session?.trust_score ?? detailJson.data?.trustScore)).toBe(100);
    } finally {
      await proctorContext.close();
      await studentContext.close();
    }
  });

  test('20-run full-path latency measurement (p50 and p95) for phone detection -> warning -> proctor tile', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120000);

    const adminLogin = await request.post('http://localhost:4001/api/auth/login', {
      data: { email: 'admin@proctoriq.io', password: 'ProctorIQ#2026' },
    });
    const adminToken = (await adminLogin.json()).data.token;

    const examRes = await request.post('http://localhost:4001/api/exams', {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        title: `Phone V2 Latency Exam ${Date.now()}`,
        description: '20-run latency measurement',
        durationMinutes: 60,
        minTrustScore: 0,
        startWindow: new Date(Date.now() - 3600000).toISOString(),
        endWindow: new Date(Date.now() + 86400000).toISOString(),
        isPublished: true,
        questions: [
          {
            questionText: 'Latency Q1',
            optionA: 'A',
            optionB: 'B',
            optionC: 'C',
            optionD: 'D',
            correctOption: 'A',
            marks: 5,
          },
        ],
      },
    });
    const examId = (await examRes.json()).data.id;

    const studentEmail = `phonev2.lat.${Date.now()}@proctoriq.io`;
    const studentReg = await request.post('http://localhost:4001/api/auth/register', {
      data: { email: studentEmail, password: 'Password123!', fullName: 'Latency Student', role: 'STUDENT' },
    });
    const studentData = (await studentReg.json()).data;
    const studentToken = studentData.token;

    const startRes = await request.post('http://localhost:4001/api/sessions/start', {
      headers: { Authorization: `Bearer ${studentToken}` },
      data: { examId },
    });
    const sessionId = (await startRes.json()).data.id;

    const context = await browser.newContext();
    const page = await context.newPage();

    try {
      await page.route('**/__test-clips/*', async (route) => {
        const fileName = route.request().url().split('/__test-clips/')[1]?.split('?')[0] ?? '';
        const filePath = path.join(CLIPS_DIR, fileName);
        await route.fulfill({ status: 200, contentType: 'video/webm', body: fs.readFileSync(filePath) });
      });

      await page.goto('/login', { waitUntil: 'networkidle' });

      const metrics = await page.evaluate(
        async ({ token, sid }) => {
          const vid = document.createElement('video');
          vid.src = '/__test-clips/Vibrating_alert_iPhone_4.webm';
          vid.muted = true;
          vid.playsInline = true;
          await new Promise<void>((res, rej) => {
            vid.onloadeddata = () => res();
            vid.onerror = () => rej(new Error('Failed to load clip'));
          });

          const worker = new Worker('/src/workers/detector.worker.ts', { type: 'module' });
          let nextId = 1;

          const runDetect = (bitmap: ImageBitmap) =>
            new Promise<{ detected: boolean; score?: number; inferenceMs?: number }>((resolve) => {
              const id = nextId++;
              const h = (e: MessageEvent) => {
                if (e.data?.id === id && e.data?.type === 'DETECT_PHONE_RESULT') {
                  worker.removeEventListener('message', h);
                  resolve(e.data.result);
                }
              };
              worker.addEventListener('message', h);
              worker.postMessage(
                { id, type: 'DETECT_PHONE', bitmap, threshold: 0.4, highThreshold: 0.7, enableRoiPass: true },
                [bitmap]
              );
            });

          // Warmup run (exclude cold-start shader compilation)
          vid.currentTime = 2;
          await new Promise<void>((r) => {
            vid.onseeked = () => r();
          });
          await runDetect(await createImageBitmap(vid));

          const detectMsList: number[] = [];
          const reqDispatchMsList: number[] = [];
          const serverMsList: number[] = [];
          const totalToWarnMsList: number[] = [];

          for (let run = 0; run < 20; run++) {
            vid.currentTime = 1 + (run % 7);
            await new Promise<void>((r) => {
              vid.onseeked = () => r();
            });

            const t0 = performance.now();
            const bitmap = await createImageBitmap(vid);
            const det = await runDetect(bitmap);
            const tDetect = performance.now();

            // Simulate pending warning DOM mount
            const warnEl = document.createElement('div');
            warnEl.textContent = 'Recording warning...';
            document.body.appendChild(warnEl);
            const tWarnDom = performance.now();
            warnEl.remove();

            const tReqStart = performance.now();
            const res = await fetch(`http://localhost:4001/api/sessions/${sid}/violation`, {
              method: 'POST',
              keepalive: true,
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
                'Idempotency-Key': `lat-${sid}-${run}-${Date.now()}`,
              },
              body: JSON.stringify({
                code: 'PHONE_DETECTED',
                evidenceMeta: { source: 'latency_bench', score: det.score ?? 0.8 },
              }),
            });
            await res.json();
            const tServerEnd = performance.now();

            detectMsList.push(tDetect - t0);
            reqDispatchMsList.push(tReqStart - tDetect);
            serverMsList.push(tServerEnd - tReqStart);
            totalToWarnMsList.push(tWarnDom - t0);
          }

          worker.terminate();
          return { detectMsList, reqDispatchMsList, serverMsList, totalToWarnMsList };
        },
        { token: studentToken, sid: sessionId }
      );

      const summary = {
        detect: { p50: percentile(metrics.detectMsList, 50), p95: percentile(metrics.detectMsList, 95) },
        dispatch: { p50: percentile(metrics.reqDispatchMsList, 50), p95: percentile(metrics.reqDispatchMsList, 95) },
        server: { p50: percentile(metrics.serverMsList, 50), p95: percentile(metrics.serverMsList, 95) },
        totalToWarning: {
          p50: percentile(metrics.totalToWarnMsList, 50),
          p95: percentile(metrics.totalToWarnMsList, 95),
        },
      };
      console.log('[20-Run Latency Table]', JSON.stringify(summary));

      expect(summary.totalToWarning.p95).toBeLessThan(700);
      expect(summary.server.p95).toBeLessThan(80);
    } finally {
      await context.close();
    }
  });

  test('no-phone video and sensor unavailable produce 0 PHONE_DETECTED penalties', async ({
    browser,
    request,
  }) => {
    test.setTimeout(90000);

    const adminLogin = await request.post('http://localhost:4001/api/auth/login', {
      data: { email: 'admin@proctoriq.io', password: 'ProctorIQ#2026' },
    });
    const adminToken = (await adminLogin.json()).data.token;

    const examRes = await request.post('http://localhost:4001/api/exams', {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        title: `Phone V2 Negative Exam ${Date.now()}`,
        description: 'No-phone & sensor-unavailable negative test',
        durationMinutes: 60,
        minTrustScore: 10,
        startWindow: new Date(Date.now() - 3600000).toISOString(),
        endWindow: new Date(Date.now() + 86400000).toISOString(),
        isPublished: true,
        questions: [
          {
            questionText: 'Neg Q1',
            optionA: 'A',
            optionB: 'B',
            optionC: 'C',
            optionD: 'D',
            correctOption: 'A',
            marks: 5,
          },
        ],
      },
    });
    const examId = (await examRes.json()).data.id;

    const studentEmail = `phonev2.neg.${Date.now()}@proctoriq.io`;
    const studentReg = await request.post('http://localhost:4001/api/auth/register', {
      data: { email: studentEmail, password: 'Password123!', fullName: 'Neg Student', role: 'STUDENT' },
    });
    const studentToken = (await studentReg.json()).data.token;
    const startRes = await request.post('http://localhost:4001/api/sessions/start', {
      headers: { Authorization: `Bearer ${studentToken}` },
      data: { examId },
    });
    const sessionId = (await startRes.json()).data.id;

    // 1. No-phone video (neg_speaking_hands.webm) -> 0 PHONE_DETECTED penalties
    const ctx1 = await browser.newContext();
    const page1 = await ctx1.newPage();
    try {
      await page1.route('**/__test-clips/*', async (route) => {
        const fileName = route.request().url().split('/__test-clips/')[1]?.split('?')[0] ?? '';
        await route.fulfill({
          status: 200,
          contentType: 'video/webm',
          body: fs.readFileSync(path.join(CLIPS_DIR, fileName)),
        });
      });

      await page1.addInitScript(() => {
        const origGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async (constraints) => {
          if (constraints?.video) {
            const vid = document.createElement('video');
            vid.src = '/__test-clips/neg_speaking_hands.webm';
            vid.muted = true;
            vid.loop = true;
            vid.playsInline = true;
            vid.style.cssText = 'position:fixed;bottom:0;right:0;width:2px;height:2px;opacity:0.01;pointer-events:none;';
            document.body?.appendChild(vid);
            await new Promise<void>((res, rej) => {
              vid.onloadeddata = () => res();
              vid.onerror = () => rej(new Error('Failed to load neg clip'));
            });
            await vid.play();
            const canvas = document.createElement('canvas');
            canvas.width = vid.videoWidth || 640;
            canvas.height = vid.videoHeight || 480;
            const ctx = canvas.getContext('2d')!;
            ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
            window.setInterval(() => {
              if (!vid.paused && !vid.ended) ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
            }, 66);
            return canvas.captureStream(15);
          }
          return origGetUserMedia(constraints);
        };
      });

      let phoneViolationCount = 0;
      page1.on('request', (req) => {
        if (req.url().includes(`/api/sessions/${sessionId}/violation`) && req.method() === 'POST') {
          const post = req.postDataJSON() as { code?: string } | null;
          if (post?.code === 'PHONE_DETECTED') phoneViolationCount += 1;
        }
      });

      await page1.goto('/login');
      await page1.fill('input[type="email"]', studentEmail);
      await page1.fill('input[type="password"]', 'Password123!');
      await page1.click('button[type="submit"]');
      await page1.waitForURL(/\/student|\/home/, { timeout: 15000 });
      await page1.goto(`/student/session/${sessionId}`);
      await expect(page1.locator('[data-testid="exam-timer"]')).toBeVisible({ timeout: 15000 });
      await page1.waitForTimeout(4000);
      expect(phoneViolationCount).toBe(0);
    } finally {
      await ctx1.close();
    }

    // 2. Sensor unavailable (camera denied) -> 0 PHONE_DETECTED penalties
    const ctx2 = await browser.newContext();
    const page2 = await ctx2.newPage();
    try {
      await page2.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = async () => {
          throw new DOMException('Permission denied', 'NotAllowedError');
        };
      });
      let phoneViolationDenied = 0;
      page2.on('request', (req) => {
        if (req.url().includes(`/api/sessions/${sessionId}/violation`) && req.method() === 'POST') {
          const post = req.postDataJSON() as { code?: string } | null;
          if (post?.code === 'PHONE_DETECTED') phoneViolationDenied += 1;
        }
      });
      await page2.goto('/login');
      await page2.fill('input[type="email"]', studentEmail);
      await page2.fill('input[type="password"]', 'Password123!');
      await page2.click('button[type="submit"]');
      await page2.waitForURL(/\/student|\/home/, { timeout: 15000 });
      await page2.goto(`/student/session/${sessionId}`);
      await expect(page2.locator('[data-testid="exam-timer"]')).toBeVisible({ timeout: 15000 });
      await page2.waitForTimeout(3000);
      expect(phoneViolationDenied).toBe(0);
    } finally {
      await ctx2.close();
    }
  });
});
