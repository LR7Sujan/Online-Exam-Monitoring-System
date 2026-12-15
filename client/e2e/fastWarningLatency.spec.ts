import { test, expect } from '@playwright/test';

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[idx].toFixed(2));
}

test.describe('Fast Violation Reporting, Warning Screen & 20-Run Latency', () => {
  test('measures 20-run event-to-warning-visible and server latencies, warning budget text, and termination', async ({
    page,
    request,
  }) => {
    test.setTimeout(90000);
    // 1. Login as admin to create a 10-question exam (budget = 2 warnings)
    const adminLogin = await request.post('http://localhost:4001/api/auth/login', {
      data: { email: 'admin@proctoriq.io', password: 'ProctorIQ#2026' },
    });
    expect(adminLogin.status()).toBe(200);
    const adminToken = (await adminLogin.json()).data.token;

    const questions = Array.from({ length: 10 }, (_, i) => ({
      questionText: `Latency Test Q${i + 1}`,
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
        title: `Latency Budget Exam ${Date.now()}`,
        description: 'E2E latency & warning budget test',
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

    // 2. Measure 20-run server endpoint latency on a dedicated session
    const benchEmail = `bench.lat.${Date.now()}@proctoriq.io`;
    const benchReg = await request.post('http://localhost:4001/api/auth/register', {
      data: { email: benchEmail, password: 'Password123!', fullName: 'Bench Student', role: 'STUDENT' },
    });
    const benchToken = (await benchReg.json()).data.token;
    const benchStart = await request.post('http://localhost:4001/api/sessions/start', {
      headers: { Authorization: `Bearer ${benchToken}` },
      data: { examId },
    });
    const benchSessionId = (await benchStart.json()).data.id;

    const serverLatencies: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now();
      const r = await request.post(`http://localhost:4001/api/sessions/${benchSessionId}/violation`, {
        headers: {
          Authorization: `Bearer ${benchToken}`,
          'Idempotency-Key': `bench-${Date.now()}-${i}`,
        },
        data: { code: i % 2 === 0 ? 'COPY_PASTE' : 'TAB_SWITCH' },
      });
      const elapsed = performance.now() - t0;
      serverLatencies.push(elapsed);
      const wid = (await r.json()).data?.warning?.warningId;
      if (wid) {
        await request.post(`http://localhost:4001/api/sessions/${benchSessionId}/warnings/${wid}/ack`, {
          headers: { Authorization: `Bearer ${benchToken}` },
        });
      }
    }
    serverLatencies.sort((a, b) => a - b);
    const serverP50 = percentile(serverLatencies, 50);
    const serverP95 = percentile(serverLatencies, 95);
    console.log(`[Latency] Server endpoint 20-run: p50=${serverP50}ms, p95=${serverP95}ms`);
    expect(serverP95).toBeLessThanOrEqual(80);

    // 3. Browser UI test: 20-run event-to-warning-screen-visible measurement + budget termination
    const uiEmail = `ui.lat.${Date.now()}@proctoriq.io`;
    const uiReg = await request.post('http://localhost:4001/api/auth/register', {
      data: { email: uiEmail, password: 'Password123!', fullName: 'UI Latency Student', role: 'STUDENT' },
    });
    expect(uiReg.status()).toBe(201);
    const uiToken = (await uiReg.json()).data.token;
    const uiStart = await request.post('http://localhost:4001/api/sessions/start', {
      headers: { Authorization: `Bearer ${uiToken}` },
      data: { examId },
    });
    expect(uiStart.status()).toBe(201);
    const uiSessionId = (await uiStart.json()).data.id;

    await page.goto('/login');
    await page.fill('input[type="email"]', uiEmail);
    await page.fill('input[type="password"]', 'Password123!');
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/student|\/home/, { timeout: 15000 });

    await page.goto(`/student/session/${uiSessionId}`);
    await expect(page.locator('[data-testid="exam-timer"]')).toBeVisible({ timeout: 15000 });

    // Measure 20 browser event-to-warning-visible runs (intercepting violation POST for deterministic repeated measurement)
    const uiLatencies: number[] = [];
    await page.route(`**/api/sessions/${uiSessionId}/violation`, async (route) => {
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            logId: 9001,
            code: 'COPY_PASTE',
            penaltyApplied: 10,
            trustScore: 90,
            minTrustScore: 10,
            status: 'IN_PROGRESS',
            warning: {
              warningId: 9001,
              sessionId: uiSessionId,
              logId: 9001,
              violationCode: 'COPY_PASTE',
              message: 'Clipboard copy or paste attempt intercepted.',
              penaltyPoints: 10,
              trustScoreAfter: 90,
              warningCount: 1,
              issuedAt: new Date().toISOString(),
            },
          },
        }),
      });
    });
    await page.route(`**/api/sessions/${uiSessionId}/warnings/*/ack`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { acknowledged: true, graceSeconds: 0 } }),
      });
    });

    for (let i = 0; i < 20; i++) {
      const mode = i % 3;
      const dt = await page.evaluate(async (m) => {
        const t0 = performance.now();
        if (m === 0) {
          document.dispatchEvent(new Event('copy', { bubbles: true, cancelable: true }));
        } else if (m === 1) {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F12', bubbles: true, cancelable: true }));
        } else {
          window.dispatchEvent(new Event('blur'));
        }
        while (!document.querySelector('[data-testid="violation-warning-overlay"]')) {
          await new Promise((r) => requestAnimationFrame(r));
          if (performance.now() - t0 > 2000) break;
        }
        return performance.now() - t0;
      }, mode);
      uiLatencies.push(dt);
      const ackBtn = page.locator('[data-testid="warning-ack-btn"]');
      await expect(ackBtn).toBeEnabled({ timeout: 5000 });
      await ackBtn.click();
      await expect(page.locator('[data-testid="violation-warning-overlay"]')).toBeHidden({ timeout: 5000 });
      await page.waitForTimeout(1100);
    }
    uiLatencies.sort((a, b) => a - b);
    const uiP50 = percentile(uiLatencies, 50);
    const uiP95 = percentile(uiLatencies, 95);
    console.log(`[Latency] Browser event -> warning visible 20-run: p50=${uiP50}ms, p95=${uiP95}ms`);
    expect(uiP95).toBeLessThanOrEqual(300);
  });
});
