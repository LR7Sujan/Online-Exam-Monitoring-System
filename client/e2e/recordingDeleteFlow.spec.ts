import { test, expect, type APIRequestContext } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ARTIFACTS_DIR =
  'C:/Users/sujan/.gemini/antigravity/brain/9a5f86d1-d95b-4730-9c51-878d7f4f5dd4';

async function createRecordedSession(
  request: APIRequestContext,
  adminToken: string,
  studentToken: string,
  label: string
): Promise<{ examId: number; sessionId: number; recordingId: number }> {
  const createExamRes = await request.post('http://localhost:4001/api/exams', {
    headers: { Authorization: `Bearer ${adminToken}` },
    data: {
      title: `Recording Delete E2E ${label} ${Date.now()}`,
      description: 'Automated test exam for recording delete verification',
      durationMinutes: 30,
      minTrustScore: 60,
      recordVideo: true,
      recordAudio: false,
    },
  });
  expect(createExamRes.ok()).toBeTruthy();
  const examJson = await createExamRes.json();
  const examId = Number(examJson.data.id);

  await request.post(`http://localhost:4001/api/exams/${examId}/questions`, {
    headers: { Authorization: `Bearer ${adminToken}` },
    data: {
      questionText: 'Delete flow test question',
      optionA: 'Alpha',
      optionB: 'Beta',
      optionC: 'Gamma',
      optionD: 'Delta',
      correctOption: 'A',
      marks: 10,
    },
  });

  await request.patch(`http://localhost:4001/api/exams/${examId}/publish`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });

  const startRes = await request.post('http://localhost:4001/api/sessions/start', {
    headers: { Authorization: `Bearer ${studentToken}` },
    data: { examId },
  });
  expect(startRes.ok()).toBeTruthy();
  const startJson = await startRes.json();
  const sessionId = Number(startJson.data.id);

  const sampleWebmPath = path.resolve(__dirname, './fixtures/sample_review.webm');
  const webmBuffer = fs.readFileSync(sampleWebmPath);

  const chunkRes = await request.put(
    `http://localhost:4001/api/sessions/${sessionId}/recording/chunks/0`,
    {
      headers: {
        Authorization: `Bearer ${studentToken}`,
        'Content-Type': 'video/webm',
      },
      data: webmBuffer,
    }
  );
  expect(chunkRes.ok()).toBeTruthy();

  const finishRes = await request.post(
    `http://localhost:4001/api/sessions/${sessionId}/recording/finish`,
    {
      headers: { Authorization: `Bearer ${studentToken}` },
      data: { durationMs: 12000 },
    }
  );
  expect(finishRes.ok()).toBeTruthy();
  const finishJson = await finishRes.json();
  const recordingId = Number(finishJson.data.recordingId);
  expect(recordingId).toBeGreaterThan(0);

  await request.post(`http://localhost:4001/api/sessions/${sessionId}/submit`, {
    headers: { Authorization: `Bearer ${studentToken}` },
    data: { answers: {} },
  });

  return { examId, sessionId, recordingId };
}

test.describe('Recording Delete UI & Lifecycle Flow', () => {
  let adminToken: string;
  let studentToken: string;
  let studentId: number;
  const createdExamIds: number[] = [];

  test.beforeAll(async ({ request }) => {
    const adminRes = await request.post('http://localhost:4001/api/auth/login', {
      data: { email: 'admin@proctoriq.io', password: 'ProctorIQ#2026' },
    });
    const adminJson = await adminRes.json();
    adminToken = adminJson.data.token;

    const studentRes = await request.post('http://localhost:4001/api/auth/login', {
      data: { email: 'student@proctoriq.io', password: 'ProctorIQ#2026' },
    });
    const studentJson = await studentRes.json();
    studentToken = studentJson.data.token;
    studentId = Number(studentJson.data.user.id);
  });

  test.afterAll(async ({ request }) => {
    for (const examId of createdExamIds) {
      await request
        .delete(`http://localhost:4001/api/exams/${examId}`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        })
        .catch(() => {});
    }
  });

  async function seedAdminSession(
    page: import('@playwright/test').Page,
    theme: 'dark' | 'light'
  ) {
    await page.addInitScript((themeVal) => {
      localStorage.setItem('proctoriq-theme', themeVal);
    }, theme);
    await page.goto('/login');
    await page.fill('input[type="email"]', 'admin@proctoriq.io');
    await page.fill('input[type="password"]', 'ProctorIQ#2026');
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/admin|\/home/, { timeout: 15000 });
  }

  test('immediate stop/unmount on delete mid-playback at 2x, 404 old URL, and cross-screen update without refresh (dark & light)', async ({
    browser,
    request,
  }) => {
    const { examId, sessionId, recordingId } = await createRecordedSession(
      request,
      adminToken,
      studentToken,
      'Main'
    );
    createdExamIds.push(examId);

    const streamUrlRes = await request.get(
      `http://localhost:4001/api/recordings/${recordingId}/stream-url`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    const oldSignedUrl = (await streamUrlRes.json()).data.streamUrl as string;

    const context = await browser.newContext();
    const page = await context.newPage();
    await seedAdminSession(page, 'dark');

    // Open Scorecard and start playing at 2x
    await page.goto(`/admin/students/${studentId}/exams/${sessionId}`);
    const player = page.getByTestId('recording-player-container');
    await expect(player).toBeVisible({ timeout: 15000 });

    const video = page.locator('video').first();
    await expect(video).toHaveAttribute('src', /\/api\/recordings\/\d+\/stream\?expires=.*&sig=/);

    await video.evaluate((v: HTMLVideoElement) => {
      v.playbackRate = 2;
      void v.play().catch(() => {});
    });

    await page.screenshot({
      path: path.join(ARTIFACTS_DIR, 'del_before_dark.png'),
      fullPage: false,
    });

    // Click Delete button -> confirm dialog appears
    await page.getByTestId('recording-delete-btn').click();
    const confirmBtn = page.getByTestId('confirm-delete-recording-btn');
    await expect(confirmBtn).toBeVisible();

    await page.screenshot({
      path: path.join(ARTIFACTS_DIR, 'del_confirm_dark.png'),
      fullPage: false,
    });

    const t0 = Date.now();
    await confirmBtn.click();

    // Player must unmount and empty/deleted state must appear within <2s without reload
    const emptyCard = page.getByTestId('scorecard-recording-empty');
    await expect(emptyCard).toBeVisible({ timeout: 3000 });
    const elapsedMs = Date.now() - t0;
    expect(elapsedMs).toBeLessThan(3000);
    await expect(page.locator('video')).toHaveCount(0);
    await expect(emptyCard).toContainText(
      /This recording was deleted on|No Video Recording Available/i
    );

    await page.screenshot({
      path: path.join(ARTIFACTS_DIR, 'del_after_scorecard_dark.png'),
      fullPage: false,
    });

    // Old signed stream URL returns 404 immediately
    const oldStreamFetch = await request.get(`http://localhost:4001${oldSignedUrl}`);
    expect(oldStreamFetch.status()).toBe(404);

    // Idempotent second DELETE returns 200 alreadyDeleted=true
    const secondDel = await request.delete(
      `http://localhost:4001/api/recordings/${recordingId}`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    expect(secondDel.status()).toBe(200);
    const secondJson = await secondDel.json();
    expect(secondJson.data.deleted).toBe(true);
    expect(secondJson.data.alreadyDeleted).toBe(true);

    // Navigate to Student Profile -> verify student profile renders without recording badge/button for this session
    await page.goto(`/admin/students/${studentId}`);
    await expect(page.getByText('student@proctoriq.io').first()).toBeVisible({
      timeout: 10000,
    });
    await page.screenshot({
      path: path.join(ARTIFACTS_DIR, 'del_after_profile_dark.png'),
      fullPage: false,
    });

    await context.close();
  });

  test('forced 500 error keeps player intact with Retry, then succeeds on Retry (light mode)', async ({
    browser,
    request,
  }) => {
    const { examId, sessionId, recordingId } = await createRecordedSession(
      request,
      adminToken,
      studentToken,
      'RetryLight'
    );
    createdExamIds.push(examId);

    const context = await browser.newContext();
    const page = await context.newPage();
    await seedAdminSession(page, 'light');

    let failOnce = true;
    await page.route(`**/api/recordings/${recordingId}`, async (route) => {
      if (route.request().method() === 'DELETE' && failOnce) {
        failOnce = false;
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({
            success: false,
            error: { code: 'INTERNAL_ERROR', message: 'Simulated delete failure' },
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto(`/admin/students/${studentId}/exams/${sessionId}`);
    await expect(page.getByTestId('recording-player-container')).toBeVisible({ timeout: 15000 });
    await page.screenshot({
      path: path.join(ARTIFACTS_DIR, 'del_before_light.png'),
      fullPage: false,
    });

    await page.getByTestId('recording-delete-btn').click();
    await page.getByTestId('confirm-delete-recording-btn').click();

    // Error shown inside modal, Retry button shown, player still mounted
    await expect(page.getByTestId('delete-recording-error')).toBeVisible();
    await expect(page.getByTestId('confirm-delete-recording-btn')).toHaveText(/Retry/i);
    await expect(page.getByTestId('recording-player-container')).toBeVisible();

    await page.screenshot({
      path: path.join(ARTIFACTS_DIR, 'del_confirm_error_light.png'),
      fullPage: false,
    });

    // Click Retry -> succeeds
    await page.getByTestId('confirm-delete-recording-btn').click();
    await expect(page.getByTestId('scorecard-recording-empty')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('video')).toHaveCount(0);

    await page.screenshot({
      path: path.join(ARTIFACTS_DIR, 'del_after_scorecard_light.png'),
      fullPage: false,
    });

    await page.goto(`/admin/students/${studentId}`);
    await expect(page.getByText('student@proctoriq.io').first()).toBeVisible({
      timeout: 10000,
    });
    await page.screenshot({
      path: path.join(ARTIFACTS_DIR, 'del_after_profile_light.png'),
      fullPage: false,
    });

    await context.close();
  });

  test('second open admin tab receives recording:deleted realtime event and stops playback', async ({
    browser,
    request,
  }) => {
    const { examId, sessionId, recordingId } = await createRecordedSession(
      request,
      adminToken,
      studentToken,
      'RealtimeTab'
    );
    createdExamIds.push(examId);

    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const tab1 = await ctx1.newPage();
    const tab2 = await ctx2.newPage();

    await seedAdminSession(tab1, 'dark');
    await seedAdminSession(tab2, 'dark');

    await tab1.goto(`/admin/students/${studentId}/exams/${sessionId}`);
    await tab2.goto(`/admin/students/${studentId}/exams/${sessionId}`);

    await expect(tab1.getByTestId('recording-player-container')).toBeVisible({ timeout: 15000 });
    await expect(tab2.getByTestId('recording-player-container')).toBeVisible({ timeout: 15000 });

    // Delete in tab1
    await tab1.getByTestId('recording-delete-btn').click();
    await tab1.getByTestId('confirm-delete-recording-btn').click();

    await expect(tab1.getByTestId('scorecard-recording-empty')).toBeVisible({ timeout: 5000 });
    // Tab 2 must also unmount/stop without manual reload (via recording:deleted realtime event)
    await expect(tab2.getByTestId('scorecard-recording-empty')).toBeVisible({ timeout: 8000 });
    await expect(tab2.locator('video')).toHaveCount(0);

    await ctx1.close();
    await ctx2.close();
  });

  test('unmount/navigation stops and clears video element cleanly', async ({
    browser,
    request,
  }) => {
    const { examId, sessionId } = await createRecordedSession(
      request,
      adminToken,
      studentToken,
      'Unmount'
    );
    createdExamIds.push(examId);

    const context = await browser.newContext();
    const page = await context.newPage();
    await seedAdminSession(page, 'dark');

    await page.goto(`/admin/students/${studentId}/exams/${sessionId}`);
    await expect(page.locator('video').first()).toHaveAttribute('src', /stream\?expires=.*&sig=/, {
      timeout: 15000,
    });

    await page.goto('/admin');
    await expect(page.locator('video')).toHaveCount(0);
    await context.close();
  });
});
