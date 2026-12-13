import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SIGNOFF_DIR = path.resolve(process.cwd(), 'docs/numeric/after/signoff');

test.describe('Phase 3 Final Signoff: Screenshots & Regression Flows', () => {
  test('captures dark/light 1440 & 390 screenshots and verifies Rules save + regression flows', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240000);
    fs.mkdirSync(SIGNOFF_DIR, { recursive: true });

    const adminLogin = await request.post('http://localhost:4001/api/auth/login', {
      data: { email: 'admin@proctoriq.io', password: 'ProctorIQ#2026' },
    });
    expect(adminLogin.ok()).toBe(true);
    const adminToken = (await adminLogin.json()).data.token as string;

    const studLogin = await request.post('http://localhost:4001/api/auth/login', {
      data: { email: 'student@proctoriq.io', password: 'ProctorIQ#2026' },
    });
    expect(studLogin.ok()).toBe(true);
    const studData = (await studLogin.json()).data;
    const studentId = Number(studData.user.id);
    const studentToken = studData.token as string;

    const proctorLogin = await request.post('http://localhost:4001/api/auth/login', {
      data: { email: 'proctor@proctoriq.io', password: 'ProctorIQ#2026' },
    });
    expect(proctorLogin.ok()).toBe(true);
    const proctorToken = (await proctorLogin.json()).data.token as string;

    let sessionId = 1;
    const attemptsRes = await request.get(`http://localhost:4001/api/students/${studentId}/sessions`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    if (attemptsRes.ok()) {
      const arr = (await attemptsRes.json()).data as Array<{ id?: number; sessionId?: number }>;
      if (Array.isArray(arr) && arr.length > 0) {
        sessionId = Number(arr[0].id ?? arr[0].sessionId ?? 1);
      }
    }

    const now = Date.now();
    const studEmail = `playwright.signoff.${now}@proctoriq.io`;
    const regRes = await request.post('http://localhost:4001/api/auth/register', {
      data: {
        fullName: 'Playwright Signoff Candidate',
        email: studEmail,
        password: 'ProctorIQ#2026',
      },
    });
    expect(regRes.ok()).toBe(true);
    const regData = (await regRes.json()).data;
    const tempStudToken = regData.token as string;

    // Create a temporary open exam + start a student session for HUD, Extra-Time, Penalty & Exam Portal regression
    let tempExamId: number | null = null;
    let tempSessionId: number | null = null;
    const createExamRes = await request.post('http://localhost:4001/api/exams', {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        title: `Signoff HUD Exam ${now}`,
        description: 'Temporary exam for HUD, extra-time, penalty, and exam portal signoff checks.',
        durationMinutes: 60,
        minTrustScore: 30,
        maxExtensionMins: 30,
        startWindow: new Date(now - 3600_000).toISOString(),
        endWindow: new Date(now + 7200_000).toISOString(),
        isPublished: true,
        questions: [
          {
            questionText: 'Sample signoff question?',
            optionA: 'Alpha',
            optionB: 'Beta',
            optionC: 'Gamma',
            optionD: 'Delta',
            correctOption: 'A',
            marks: 10,
          },
        ],
      },
    });
    if (!createExamRes.ok()) {
      throw new Error(`createExamRes failed: ${createExamRes.status()} ${await createExamRes.text()}`);
    }
    const created = await createExamRes.json();
    tempExamId = Number(created?.data?.id ?? created?.data?.examId ?? 0) || null;
    expect(tempExamId).toBeTruthy();

    const startRes = await request.post(`http://localhost:4001/api/exams/${tempExamId}/start`, {
      headers: { Authorization: `Bearer ${tempStudToken}` },
      data: { consentGiven: true },
    });
    if (!startRes.ok()) {
      throw new Error(`startRes failed: ${startRes.status()} ${await startRes.text()}`);
    }
    const started = await startRes.json();
    tempSessionId = Number(started?.data?.sessionId ?? started?.data?.id ?? 0) || null;
    expect(tempSessionId).toBeTruthy();

    try {
      for (const theme of ['dark', 'light'] as const) {
        for (const vp of [
          { w: 1440, h: 900 },
          { w: 390, h: 844 },
        ]) {
          const adminCtx = await browser.newContext({ viewport: { width: vp.w, height: vp.h } });
          const adminPage = await adminCtx.newPage();
          await adminPage.addInitScript((t) => localStorage.setItem('proctoriq-theme', t), theme);
          await adminPage.goto('http://localhost:5174/', { waitUntil: 'domcontentloaded' });
          await adminPage.fill('input[type="email"]', 'admin@proctoriq.io');
          await adminPage.fill('input[type="password"]', 'ProctorIQ#2026');
          await adminPage.click('button[type="submit"]');
          await adminPage.waitForURL(/\/(home|admin)/, { timeout: 15000 });

          // Admin Overview
          await adminPage.goto('http://localhost:5174/admin', { waitUntil: 'domcontentloaded' });
          await adminPage.waitForTimeout(700);
          await adminPage.screenshot({
            path: path.join(SIGNOFF_DIR, `admin_overview_${vp.w}_${theme}.png`),
          });

          // Exam Wizard Modal
          await adminPage.getByRole('button', { name: /Create Exam/i }).first().click();
          await adminPage.waitForTimeout(400);
          await adminPage.screenshot({
            path: path.join(SIGNOFF_DIR, `exam_wizard_${vp.w}_${theme}.png`),
          });
          // Close modal via close button or Cancel
          const closeModalBtn = adminPage
            .locator('[role="dialog"] button[aria-label*="Close" i], [role="dialog"] button:has-text("Cancel")')
            .first();
          if (await closeModalBtn.isVisible().catch(() => false)) {
            await closeModalBtn.click();
          } else {
            await adminPage.keyboard.press('Escape');
          }
          await adminPage.waitForTimeout(300);

          // Rules Page via Quick Action "Open Rules" or tab
          const openRulesBtn = adminPage.getByRole('button', { name: /Open Rules/i }).first();
          if (await openRulesBtn.isVisible().catch(() => false)) {
            await openRulesBtn.click();
          } else {
            await adminPage.getByRole('button', { name: /Rules/i }).first().click();
          }
          await adminPage.waitForTimeout(600);
          await adminPage.screenshot({
            path: path.join(SIGNOFF_DIR, `rules_${vp.w}_${theme}.png`),
          });

          // Rules Save persistence regression (1440 dark)
          if (theme === 'dark' && vp.w === 1440) {
            const firstRow = adminPage.locator('tbody tr').first();
            const ruleInput = firstRow.locator('input[role="spinbutton"], input[inputmode="numeric"]').first();
            const origVal = Number(await ruleInput.inputValue());
            const newVal = origVal >= 100 ? origVal - 1 : origVal + 1;
            const stepBtn =
              origVal >= 100
                ? firstRow.locator('button[aria-label^="Decrease"]').first()
                : firstRow.locator('button[aria-label^="Increase"]').first();
            await stepBtn.click();
            await expect(ruleInput).toHaveValue(String(newVal));

            await firstRow.getByRole('button', { name: /Save/i }).first().click();
            await adminPage.waitForTimeout(700);

            await adminPage.reload({ waitUntil: 'domcontentloaded' });
            const openRulesAgain = adminPage.getByRole('button', { name: /Open Rules/i }).first();
            if (await openRulesAgain.isVisible().catch(() => false)) {
              await openRulesAgain.click();
            } else {
              await adminPage.getByRole('button', { name: /Rules/i }).first().click();
            }
            await adminPage.waitForTimeout(600);
            const reloadedInput = adminPage
              .locator('tbody tr')
              .first()
              .locator('input[role="spinbutton"], input[inputmode="numeric"]')
              .first();
            await expect(reloadedInput).toHaveValue(String(newVal));

            // Restore original value
            const restoreBtn =
              origVal >= 100
                ? adminPage.locator('tbody tr').first().locator('button[aria-label^="Increase"]').first()
                : adminPage.locator('tbody tr').first().locator('button[aria-label^="Decrease"]').first();
            await restoreBtn.click();
            await expect(reloadedInput).toHaveValue(String(origVal));
            await adminPage.locator('tbody tr').first().getByRole('button', { name: /Save/i }).first().click();
            await adminPage.waitForTimeout(600);
          }

          // Simulator
          await adminPage.goto('http://localhost:5174/admin/simulator', { waitUntil: 'domcontentloaded' });
          await adminPage.waitForTimeout(600);
          await adminPage.screenshot({
            path: path.join(SIGNOFF_DIR, `simulator_${vp.w}_${theme}.png`),
          });

          // Simulator Launch & Reset regression (1440 dark)
          if (theme === 'dark' && vp.w === 1440) {
            const openWinBtn = adminPage.getByRole('button', { name: /Open exam window for demo/i });
            if (await openWinBtn.isVisible().catch(() => false)) {
              await openWinBtn.click();
              await adminPage.waitForTimeout(600);
            }
            const launchBtn = adminPage.getByRole('button', { name: /LAUNCH SWARM/i });
            if (await launchBtn.isEnabled().catch(() => false)) {
              await launchBtn.click();
              await adminPage.waitForTimeout(2500);
              const resetBtn = adminPage.getByRole('button', { name: /RESET/i }).first();
              await resetBtn.click();
              await adminPage.waitForTimeout(400);
              const confirmReset = adminPage
                .locator('[role="dialog"] button:has-text("Reset")')
                .last();
              if (await confirmReset.isVisible().catch(() => false)) {
                await confirmReset.click();
                await adminPage.waitForTimeout(1000);
              }
            }
          }

          // Student Audit
          await adminPage.goto('http://localhost:5174/admin/students', { waitUntil: 'domcontentloaded' });
          await adminPage.waitForTimeout(600);
          await adminPage.screenshot({
            path: path.join(SIGNOFF_DIR, `student_audit_${vp.w}_${theme}.png`),
          });

          // Scorecard
          await adminPage.goto(`http://localhost:5174/admin/students/${studentId}/exams/${sessionId}`, {
            waitUntil: 'domcontentloaded',
          });
          await adminPage.waitForTimeout(700);
          await adminPage.screenshot({
            path: path.join(SIGNOFF_DIR, `scorecard_${vp.w}_${theme}.png`),
          });

          await adminCtx.close();

          // Live Monitor (Proctor)
          const proctorCtx = await browser.newContext({ viewport: { width: vp.w, height: vp.h } });
          const proctorPage = await proctorCtx.newPage();
          await proctorPage.addInitScript((t) => localStorage.setItem('proctoriq-theme', t), theme);
          await proctorPage.goto('http://localhost:5174/', { waitUntil: 'domcontentloaded' });
          await proctorPage.fill('input[type="email"]', 'proctor@proctoriq.io');
          await proctorPage.fill('input[type="password"]', 'ProctorIQ#2026');
          await proctorPage.click('button[type="submit"]');
          await proctorPage.waitForURL(/\/(home|proctor)/, { timeout: 15000 });
          await proctorPage.goto('http://localhost:5174/proctor', { waitUntil: 'domcontentloaded' });
          await proctorPage.waitForTimeout(700);
          await proctorPage.screenshot({
            path: path.join(SIGNOFF_DIR, `live_monitor_${vp.w}_${theme}.png`),
          });
          await proctorCtx.close();

          // Student Exam HUD & Extra-Time Modal
          const studCtx = await browser.newContext({
            viewport: { width: vp.w, height: vp.h },
            permissions: ['camera', 'microphone'],
          });
          const studPage = await studCtx.newPage();
          await studPage.addInitScript((t) => localStorage.setItem('proctoriq-theme', t), theme);
          await studPage.goto('http://localhost:5174/', { waitUntil: 'domcontentloaded' });
          await studPage.fill('input[type="email"]', studEmail);
          await studPage.fill('input[type="password"]', 'ProctorIQ#2026');
          await studPage.click('button[type="submit"]');
          await studPage.waitForURL(/\/(home|student)/, { timeout: 15000 });
          await studPage.goto(`http://localhost:5174/student/session/${tempSessionId}`, {
            waitUntil: 'domcontentloaded',
          });
          await studPage.waitForTimeout(700);
          const fsBtn = studPage.getByRole('button', { name: /Enter Fullscreen & Continue/i }).first();
          if (await fsBtn.isVisible().catch(() => false)) {
            await fsBtn.click();
            await studPage.waitForTimeout(700);
          }
          await studPage.screenshot({
            path: path.join(SIGNOFF_DIR, `student_exam_hud_${vp.w}_${theme}.png`),
          });

          const extBtn = studPage.getByRole('button', { name: /Request extra time/i }).first();
          if (await extBtn.isVisible().catch(() => false)) {
            await extBtn.click();
            await studPage.waitForTimeout(400);
            await studPage.screenshot({
              path: path.join(SIGNOFF_DIR, `extra_time_modal_${vp.w}_${theme}.png`),
            });
          }
          await studCtx.close();
        }
      }

      // Regression checks on tempSessionId: penalty flow, extra-time request/approval, exam portal submit
      const violRes = await request.post(`http://localhost:4001/api/sessions/${tempSessionId}/violation`, {
        headers: { Authorization: `Bearer ${tempStudToken}` },
        data: {
          violationCode: 'TAB_SWITCH',
          description: 'Signoff penalty flow verification',
        },
      });
      if (!violRes.ok()) {
        throw new Error(`violRes failed: ${violRes.status()} ${await violRes.text()}`);
      }
      const violBody = await violRes.json();
      expect(violBody.success).toBe(true);
      // Either a penalty was applied immediately or a warning was issued/ignored due to pending warning
      const penaltyVal = Number(
        violBody?.data?.penaltyApplied ?? violBody?.data?.penalty ?? violBody?.data?.penalty_applied ?? 0
      );
      expect(penaltyVal > 0 || Boolean(violBody?.data?.ignored)).toBe(true);

      const extReqRes = await request.post(`http://localhost:4001/api/sessions/${tempSessionId}/extension`, {
        headers: { Authorization: `Bearer ${tempStudToken}` },
        data: { requestedMinutes: 10, reason: 'Signoff extra-time regression' },
      });
      if (extReqRes.ok()) {
        const extBody = await extReqRes.json();
        const reqId = Number(extBody?.data?.id ?? 0);
        if (reqId > 0) {
          const approveRes = await request.patch(
            `http://localhost:4001/api/proctor/time-extensions/${reqId}`,
            {
              headers: { Authorization: `Bearer ${proctorToken}` },
              data: { status: 'APPROVED', grantedMinutes: 10 },
            }
          );
          expect(approveRes.ok()).toBe(true);
        }
      }

      const submitRes = await request.post(`http://localhost:4001/api/sessions/${tempSessionId}/submit`, {
        headers: { Authorization: `Bearer ${tempStudToken}` },
      });
      expect(submitRes.ok()).toBe(true);
    } finally {
      if (tempExamId) {
        await request
          .delete(`http://localhost:4001/api/exams/${tempExamId}`, {
            headers: { Authorization: `Bearer ${adminToken}` },
          })
          .catch(() => {});
      }
    }
  });
});
