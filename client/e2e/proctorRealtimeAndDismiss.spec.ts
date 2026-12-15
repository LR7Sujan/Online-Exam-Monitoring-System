import { test, expect } from '@playwright/test';

test.describe('Two-Context Proctor Realtime, Termination Toast & Dismiss/Reinstate', () => {
  test('student triggers behavior warnings to termination -> proctor sees tile/toast -> dismisses warning and sees Reinstate button', async ({
    browser,
    request,
  }) => {
    test.setTimeout(90000);

    // 1. Admin creates a 10-question exam (budget = 2 warnings)
    const adminLogin = await request.post('http://localhost:4001/api/auth/login', {
      data: { email: 'admin@proctoriq.io', password: 'ProctorIQ#2026' },
    });
    expect(adminLogin.status()).toBe(200);
    const adminToken = (await adminLogin.json()).data.token;

    const questions = Array.from({ length: 10 }, (_, i) => ({
      questionText: `Proctor Two-Context Q${i + 1}`,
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
        title: `Two-Context Strict Exam ${Date.now()}`,
        description: 'Two browser context realtime & dismiss test',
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
    const studentEmail = `twocontext.student.${Date.now()}@proctoriq.io`;
    const studentReg = await request.post('http://localhost:4001/api/auth/register', {
      data: {
        email: studentEmail,
        password: 'Password123!',
        fullName: 'Two Context Student',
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

    // 3. Open two separate browser contexts: Proctor & Student
    const proctorContext = await browser.newContext();
    const studentContext = await browser.newContext();
    const proctorPage = await proctorContext.newPage();
    const studentPage = await studentContext.newPage();

    try {
      // Proctor logs in and opens Live Monitor
      await proctorPage.goto('/login');
      await proctorPage.fill('input[type="email"]', 'proctor@proctoriq.io');
      await proctorPage.fill('input[type="password"]', 'ProctorIQ#2026');
      await proctorPage.click('button[type="submit"]');
      await proctorPage.waitForURL(/\/proctor|\/home/, { timeout: 15000 });
      await proctorPage.goto('/proctor');

      const tile = proctorPage.locator(`[data-testid="student-tile-${sessionId}"]`);
      await expect(tile).toBeVisible({ timeout: 15000 });
      await expect(tile).toContainText('Warnings 0 of 2');

      // Student logs in and opens exam session
      await studentPage.goto('/login');
      await studentPage.fill('input[type="email"]', studentEmail);
      await studentPage.fill('input[type="password"]', 'Password123!');
      await studentPage.click('button[type="submit"]');
      await studentPage.waitForURL(/\/student|\/home/, { timeout: 15000 });
      await studentPage.goto(`/student/session/${sessionId}`);
      await expect(studentPage.locator('[data-testid="exam-timer"]')).toBeVisible({ timeout: 15000 });

      // 4. Student triggers Warning 1 of 2 (HEAD_TURN_LEFT)
      const w1 = await request.post(`http://localhost:4001/api/sessions/${sessionId}/violation`, {
        headers: { Authorization: `Bearer ${studentToken}`, 'Idempotency-Key': `tc-w1-${Date.now()}` },
        data: { code: 'HEAD_TURN_LEFT', evidenceMeta: { direction: 'left', angleDeg: 24.5 } },
      });
      expect(w1.status()).toBe(201);
      const w1Id = (await w1.json()).data.warning.warningId;
      await request.post(`http://localhost:4001/api/sessions/${sessionId}/warnings/${w1Id}/ack`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      await proctorPage.waitForTimeout(2100);

      // 5. Student triggers Warning 2 of 2 (HEAD_TURN_RIGHT) -> tile shows Warnings 2 of 2
      const w2 = await request.post(`http://localhost:4001/api/sessions/${sessionId}/violation`, {
        headers: { Authorization: `Bearer ${studentToken}`, 'Idempotency-Key': `tc-w2-${Date.now()}` },
        data: { code: 'HEAD_TURN_RIGHT', evidenceMeta: { direction: 'right', angleDeg: 26.2 } },
      });
      expect(w2.status()).toBe(201);
      const w2Id = (await w2.json()).data.warning.warningId;
      await expect(tile).toContainText('Warnings 2 of 2', { timeout: 10000 });

      await request.post(`http://localhost:4001/api/sessions/${sessionId}/warnings/${w2Id}/ack`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      await proctorPage.waitForTimeout(2100);

      // 6. Student triggers 3rd counting violation -> TERMINATED_CHEATING (BEHAVIOR_WARNING_LIMIT)
      const w3 = await request.post(`http://localhost:4001/api/sessions/${sessionId}/violation`, {
        headers: { Authorization: `Bearer ${studentToken}`, 'Idempotency-Key': `tc-w3-${Date.now()}` },
        data: { code: 'LIP_MOVEMENT', evidenceMeta: { deltaLipAperture: 0.052 } },
      });
      expect(w3.status()).toBe(201);
      expect((await w3.json()).data.status).toBe('TERMINATED_CHEATING');

      // Proctor receives termination toast
      await expect(proctorPage.locator('text=terminated: exceeded behavior warnings')).toBeVisible({
        timeout: 10000,
      });

      // 7. Proctor opens Scorecard, sees direction/angle & Warning count, dismisses one -> Reinstate appears
      await proctorPage.goto(`/proctor/students/${studentId}/exams/${sessionId}`);
      await expect(proctorPage.locator('[data-testid="scorecard-behavior-warnings"]')).toContainText(
        'Behavior Warnings: 2 of 2',
        { timeout: 15000 }
      );
      await expect(proctorPage.locator('text=Dir: left (24.5°)')).toBeVisible();

      const dismissBtn = proctorPage.locator('button:has-text("Dismiss")').first();
      await dismissBtn.click();

      await expect(proctorPage.locator('[data-testid="scorecard-behavior-warnings"]')).toContainText(
        'Behavior Warnings: 1 of 2',
        { timeout: 10000 }
      );
      await expect(proctorPage.locator('[data-testid="reinstate-session-btn"]')).toBeVisible({
        timeout: 10000,
      });
    } finally {
      await proctorContext.close();
      await studentContext.close();
    }
  });
});
