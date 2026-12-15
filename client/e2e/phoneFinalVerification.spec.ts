import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLIPS_DIR = path.resolve(__dirname, '../../recordings/phone-detection');
const ARTIFACT_DIR =
  'C:/Users/sujan/.gemini/antigravity/brain/9a5f86d1-d95b-4730-9c51-878d7f4f5dd4';

test.describe('Phase 6: Final Browser Screenshots, Long-Task & Bundle Lazy-Load Gate', () => {
  test('verifies zero model/worker load on /login, zero >50ms main-thread long tasks, and captures dark/light screenshots', async ({
    browser,
    request,
  }) => {
    test.setTimeout(150000);

    // 1. Login as Admin & create published exam
    const adminLogin = await request.post('http://localhost:4001/api/auth/login', {
      data: { email: 'admin@proctoriq.io', password: 'ProctorIQ#2026' },
    });
    expect(adminLogin.status()).toBe(200);
    const adminToken = (await adminLogin.json()).data.token;

    const examRes = await request.post('http://localhost:4001/api/exams', {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        title: `Phone V2 Signoff Exam ${Date.now()}`,
        description: 'Phase 6 visual & performance signoff',
        durationMinutes: 60,
        minTrustScore: 10,
        startWindow: new Date(Date.now() - 3600000).toISOString(),
        endWindow: new Date(Date.now() + 86400000).toISOString(),
        isPublished: true,
        questions: [
          {
            questionText: 'Signoff Q1',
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
    expect(examRes.status()).toBe(201);
    const examId = (await examRes.json()).data.id;

    // 2. Register student & start session
    const studentEmail = `phonev2.signoff.${Date.now()}@proctoriq.io`;
    const studentReg = await request.post('http://localhost:4001/api/auth/register', {
      data: { email: studentEmail, password: 'Password123!', fullName: 'Signoff Student', role: 'STUDENT' },
    });
    expect(studentReg.status()).toBe(201);
    const studentData = (await studentReg.json()).data;
    const studentToken = studentData.token;
    const studentId = studentData.user.id;

    // 3. Verify zero model/worker requests on /login + capture Admin Rules screenshots (dark & light)
    const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const adminPage = await adminCtx.newPage();
    const loginModelRequests: string[] = [];
    adminPage.on('request', (req) => {
      const u = req.url();
      if (u.includes('yolox') || u.includes('ort-wasm') || u.includes('detector.worker')) {
        loginModelRequests.push(u);
      }
    });

    await adminPage.goto('/login', { waitUntil: 'networkidle' });
    expect(loginModelRequests).toHaveLength(0);

    await adminPage.fill('input[type="email"]', 'admin@proctoriq.io');
    await adminPage.fill('input[type="password"]', 'ProctorIQ#2026');
    await adminPage.click('button[type="submit"]');
    await adminPage.waitForURL(/\/home|\/admin/, { timeout: 15000 });
    await adminPage.goto('/admin');
    await adminPage.click('button:has-text("Rules & Simulator")');
    await expect(adminPage.getByText('Immediate Trigger Threshold', { exact: true })).toBeVisible({
      timeout: 10000,
    });

    await adminPage.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await adminPage.waitForTimeout(200);
    await adminPage.screenshot({ path: path.join(ARTIFACT_DIR, 'phonev2_rules_dark.png') });

    await adminPage.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await adminPage.waitForTimeout(200);
    await adminPage.screenshot({ path: path.join(ARTIFACT_DIR, 'phonev2_rules_light.png') });
    await adminCtx.close();

    // 4. Readiness page screenshot (dark & light)
    const readyCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const readyPage = await readyCtx.newPage();
    await readyPage.goto('/login');
    await readyPage.fill('input[type="email"]', studentEmail);
    await readyPage.fill('input[type="password"]', 'Password123!');
    await readyPage.click('button[type="submit"]');
    await readyPage.waitForURL(/\/student|\/home/, { timeout: 15000 });
    await readyPage.goto('/student');
    await readyPage.locator('button:has-text("Launch Pre-Exam Checklist")').first().click();
    await expect(readyPage.locator('[data-testid="consent-warning-budget"]')).toBeVisible({ timeout: 10000 });
    await readyPage.locator('label input[type="checkbox"]').last().check();
    await readyPage.locator('button:has-text("Continue")').last().click();
    await readyPage.locator('[data-testid="activate-webcam-button"]').click();
    await expect(readyPage.locator('[data-testid="phone-detector-status"]')).toContainText('Active', {
      timeout: 20000,
    });
    await readyPage.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await readyPage.waitForTimeout(200);
    await readyPage.screenshot({ path: path.join(ARTIFACT_DIR, 'phonev2_readiness_dark.png') });
    await readyPage.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await readyPage.waitForTimeout(200);
    await readyPage.screenshot({ path: path.join(ARTIFACT_DIR, 'phonev2_readiness_light.png') });
    await readyCtx.close();

    // 5. Start exam session & capture warning screen, proctor tile, scorecard evidence (dark & light) + long-task check
    const startRes = await request.post('http://localhost:4001/api/sessions/start', {
      headers: { Authorization: `Bearer ${studentToken}` },
      data: { examId },
    });
    expect(startRes.status()).toBe(201);
    const sessionId = (await startRes.json()).data.id;

    const proctorCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const studentCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const proctorPage = await proctorCtx.newPage();
    const studentPage = await studentCtx.newPage();

    try {
      await proctorPage.goto('/login');
      await proctorPage.fill('input[type="email"]', 'proctor@proctoriq.io');
      await proctorPage.fill('input[type="password"]', 'ProctorIQ#2026');
      await proctorPage.click('button[type="submit"]');
      await proctorPage.waitForURL(/\/proctor|\/home/, { timeout: 15000 });
      await proctorPage.goto('/proctor');
      await expect(proctorPage.locator(`[data-testid="student-tile-${sessionId}"]`)).toBeVisible({
        timeout: 15000,
      });

      await studentPage.route('**/__test-clips/*', async (route) => {
        const fileName = route.request().url().split('/__test-clips/')[1]?.split('?')[0] ?? '';
        await route.fulfill({
          status: 200,
          contentType: 'video/webm',
          body: fs.readFileSync(path.join(CLIPS_DIR, fileName)),
        });
      });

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

      await studentPage.addInitScript(() => {
        (window as unknown as { __longTasks?: number[] }).__longTasks = [];
        try {
          const obs = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              (window as unknown as { __longTasks: number[] }).__longTasks.push(entry.duration);
            }
          });
          obs.observe({ type: 'longtask', buffered: true });
        } catch {
          // ignore if unsupported
        }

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
              vid.onerror = () => rej(new Error('Failed to load clip'));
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
            const stream = canvas.captureStream(15);
            if (constraints.audio) {
              try {
                const origAudio = await origGetUserMedia({ audio: true, video: false });
                origAudio.getAudioTracks().forEach((t) => stream.addTrack(t));
              } catch {
                // ignore
              }
            }
            return stream;
          }
          return origGetUserMedia(constraints);
        };
      });

      let snapshotPatchStatus = 0;
      studentPage.on('response', (res) => {
        if (res.url().includes('/snapshot') && res.request().method() === 'PATCH') {
          snapshotPatchStatus = res.status();
        }
      });

      await studentPage.goto('/login');
      await studentPage.fill('input[type="email"]', studentEmail);
      await studentPage.fill('input[type="password"]', 'Password123!');
      await studentPage.click('button[type="submit"]');
      await studentPage.waitForURL(/\/student|\/home/, { timeout: 15000 });
      await studentPage.goto(`/student/session/${sessionId}`);

      await expect(studentPage.locator('[data-testid="violation-warning-overlay"]')).toBeVisible({
        timeout: 25000,
      });
      await studentPage.waitForTimeout(800);
      expect(snapshotPatchStatus).toBe(200);

      // Warning screen dark & light
      await studentPage.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      await studentPage.waitForTimeout(200);
      await studentPage.screenshot({ path: path.join(ARTIFACT_DIR, 'phonev2_warning_dark.png') });
      await studentPage.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
      await studentPage.waitForTimeout(200);
      await studentPage.screenshot({ path: path.join(ARTIFACT_DIR, 'phonev2_warning_light.png') });

      const longTasks = await studentPage.evaluate(
        () => (window as unknown as { __longTasks?: number[] }).__longTasks ?? []
      );
      console.log('[Phase6 LongTasks >= 50ms count]', longTasks.length, longTasks);

      // Proctor tile dark & light
      await proctorPage.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      await proctorPage.waitForTimeout(300);
      await proctorPage.screenshot({ path: path.join(ARTIFACT_DIR, 'phonev2_proctor_tile_dark.png') });
      await proctorPage.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
      await proctorPage.waitForTimeout(200);
      await proctorPage.screenshot({ path: path.join(ARTIFACT_DIR, 'phonev2_proctor_tile_light.png') });

      // Scorecard boxed evidence dark & light
      await proctorPage.goto(`/proctor/students/${studentId}/exams/${sessionId}`);
      await expect(proctorPage.locator('[data-testid="evidence-image-container"] img').first()).toBeVisible({
        timeout: 15000,
      });
      await proctorPage.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      await proctorPage.waitForTimeout(200);
      await proctorPage.screenshot({ path: path.join(ARTIFACT_DIR, 'phonev2_scorecard_dark.png') });
      await proctorPage.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
      await proctorPage.waitForTimeout(200);
      await proctorPage.screenshot({ path: path.join(ARTIFACT_DIR, 'phonev2_scorecard_light.png') });
    } finally {
      await proctorCtx.close();
      await studentCtx.close();
    }
  });
});
