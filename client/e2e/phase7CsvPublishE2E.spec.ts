import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOTS_DIR = path.resolve(import.meta.dirname, '..', '..', 'docs', 'wizard-fix', 'phase7');
fs.mkdirSync(SHOTS_DIR, { recursive: true });

const REPRO_CSV = [
  'questiontext,A,B,C,D,Answer 1',
  'What is the capital of Karnataka?,Mysuru,Bengaluru,Mangaluru,Hubballi,B',
  'Which protocol is used to load web pages?,FTP,SMTP,HTTP,SSH,C',
  '"Which numbers come next in the sequence: 2, 4, 8?",10,12,16,20,C',
].join('\n');

async function login(page: Page, email: string, password: string) {
  await page.goto('/login');
  await expect(page.locator('#login-email')).toBeVisible({ timeout: 15000 });
  await page.fill('#login-email', email);
  await page.fill('#login-password', password);
  await page.locator('form').first().locator('button[type="submit"]').click();
  await page.waitForURL(/\/(home|admin|student)/, { timeout: 15000 });
}

async function openExamCatalog(page: Page) {
  await page.goto('/admin');
  const examCatalogTab = page.getByText(/Exam Catalog/i).first();
  await expect(examCatalogTab).toBeVisible({ timeout: 15000 });
  await examCatalogTab.click();
  const architectBtn = page.getByRole('button', { name: /Architect New Examination/i }).first();
  if (!(await architectBtn.isVisible().catch(() => false))) {
    await examCatalogTab.click();
  }
  await expect(architectBtn).toBeVisible({ timeout: 15000 });
}

async function fillMandatoryDetails(page: Page, title: string) {
  await page.fill('#exam-wizard-title', title);
  await page.fill(
    '#exam-wizard-description',
    'Phase 7 end-to-end verification syllabus exceeding twenty characters.'
  );
  await page.click('button:has-text("Continue")');
  await expect(page.locator('text=Minimum Authoritative Trust Score')).toBeVisible();
  await page.click('button:has-text("Continue")');
  await expect(page.locator('text=Curated Questions (0 Staged)')).toBeVisible();
}

async function deleteExamById(page: Page, examId: number, authHeader: string) {
  await page.request.delete(`http://localhost:4001/api/exams/${examId}`, {
    headers: { Authorization: authHeader },
  });
}

test.describe('Phase 7: End-to-End CSV, Publish, Grading & Theme Verification', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('MAIN SCENARIO: Admin publishes REPRODUCTION CSV -> DB verified -> Student takes shuffled exam (correct=3, wrong=0)', async ({
    page,
    browser,
  }) => {
    test.setTimeout(90000);
    const examTitle = `Phase7 Main ${Date.now()}`;
    await login(page, 'admin@proctoriq.io', 'ProctorIQ#2026');
    await openExamCatalog(page);

    // 3-6. Create new exam -> Step 3 -> Paste REPRODUCTION CSV
    await page.click('button:has-text("Architect New Examination")');
    await fillMandatoryDetails(page, examTitle);
    await page.click('button:has-text("Bulk CSV Import")');
    await page.fill('textarea', REPRO_CSV);

    // 7. Assert 3 staged, 3 parsed, 3 valid, 0 invalid, answers B, C, C
    await expect(page.locator('text=Curated Questions (3 Staged)')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('text=3 valid, 0 invalid, 0 duplicates — automatically staged')).toBeVisible();
    await expect(page.locator('table >> text=B · Bengaluru')).toBeVisible();
    await expect(page.locator('table >> text=C · HTTP')).toBeVisible();
    await expect(page.locator('table >> text=C · 16')).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS_DIR, 'main-csv-staged.png') });

    // 8-11. Publish -> assert "0 staged" warning never appears & exam created
    const [createRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/exams') && r.request().method() === 'POST'),
      page.click('button:has-text("Publish & Finalize Assessment")'),
    ]);
    await expect(page.locator('text=Before you can publish')).not.toBeVisible();
    expect(createRes.status()).toBe(201);
    const createdBody = await createRes.json();
    const examId: number = createdBody?.data?.id ?? createdBody?.id;
    const authHeader = createRes.request().headers()['authorization']!;
    expect(createdBody?.data?.question_count ?? 3).toBe(3);

    // 12-13. Reopen exam in UI (via Exam Detail page / Inspect) & verify 3 questions + correct answers in API/DB
    await page.goto(`/admin/exams/${examId}`);
    await expect(page.locator('text=What is the capital of Karnataka?')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('text=Which protocol is used to load web pages?')).toBeVisible();
    await expect(page.locator('text=Which numbers come next in the sequence: 2, 4, 8?')).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS_DIR, 'main-reopened-exam.png') });

    const detailRes = await page.request.get(`http://localhost:4001/api/exams/${examId}`, {
      headers: { Authorization: authHeader },
    });
    const detailBody = await detailRes.json();
    const dbQuestions = detailBody?.data?.questions ?? detailBody?.questions ?? [];
    expect(dbQuestions).toHaveLength(3);
    expect(dbQuestions.map((q: { correct_option: string }) => q.correct_option)).toEqual(['B', 'C', 'C']);

    // 14. Register an authorized test student, take the shuffled exam -> answer all 3 correctly -> score = 3
    const stuEmail = `phase7.student.${Date.now()}@proctoriq.io`;
    const stuReg = await page.request.post('http://localhost:4001/api/auth/register', {
      data: {
        fullName: 'Phase 7 Test Student',
        email: stuEmail,
        password: 'ProctorIQ#2026',
      },
    });
    expect(stuReg.ok()).toBeTruthy();
    const stuToken = (await stuReg.json()).data.token;

    const studentCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      permissions: ['camera', 'microphone'],
    });
    const studentPage = await studentCtx.newPage();
    await login(studentPage, stuEmail, 'ProctorIQ#2026');

    const startRes = await page.request.post('http://localhost:4001/api/sessions/start', {
      headers: { Authorization: `Bearer ${stuToken}` },
      data: { examId },
    });
    expect(startRes.ok()).toBeTruthy();
    const startBody = await startRes.json();
    const sessionId = String(startBody?.data?.session?.id ?? startBody?.data?.sessionId ?? startBody?.data?.id);

    await studentPage.goto(`/student/session/${sessionId}`);
    await expect(studentPage.locator('text=Question Palette')).toBeVisible({ timeout: 15000 });

    const fsOverlayBtn = studentPage.locator('div.fixed.inset-0.z-40 button').first();
    if (await fsOverlayBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await fsOverlayBtn.click();
      await studentPage.waitForTimeout(400);
    }

    // Answer all 3 questions by matching the correct option text regardless of shuffle order
    const answerPairs = [
      { prompt: 'capital of Karnataka', answer: 'Bengaluru' },
      { prompt: 'load web pages', answer: 'HTTP' },
      { prompt: '2, 4, 8', answer: '16' },
    ];
    for (let i = 0; i < 3; i++) {
      await studentPage.waitForTimeout(300);
      const bodyText = await studentPage.locator('body').innerText();
      const match = answerPairs.find((p) => bodyText.includes(p.prompt));
      if (match) {
        await studentPage.locator(`button:has-text("${match.answer}")`).first().click({ force: true });
        await studentPage.waitForTimeout(250);
      }
      if (i < 2) {
        const nextBtn = studentPage.locator('button:has-text("Next")').first();
        if (await nextBtn.isVisible().catch(() => false)) {
          await nextBtn.click({ force: true });
        }
      }
    }

    // Submit exam & assert score = 3 from real submit response + UI
    await studentPage.click('button:has-text("Submit Exam"), button:has-text("Finalize & Submit")');
    const confirmBtn = studentPage.locator('[role="dialog"] button:has-text("Submit"), button:has-text("Confirm"), button:has-text("Submit Now")').last();
    const [submitRes] = await Promise.all([
      studentPage.waitForResponse((r) => r.url().includes(`/sessions/${sessionId}/submit`) && r.request().method() === 'POST'),
      confirmBtn.click({ force: true }),
    ]);
    expect(submitRes.status()).toBe(200);
    const submitJson = await submitRes.json();
    expect(Number(submitJson?.data?.raw_score ?? -1)).toBe(3);
    expect(Number(submitJson?.data?.total_marks ?? -1)).toBe(3);

    await studentPage.waitForURL(/\/student\/(results?|exams)/, { timeout: 10000 }).catch(() => {});
    await studentPage.waitForTimeout(400);
    await studentPage.screenshot({ path: path.join(SHOTS_DIR, 'main-student-score-3.png') });
    await studentCtx.close();

    // Also verify wrong answers score 0 via a second short-lived exam + student API session
    const wrongExamRes = await page.request.post('http://localhost:4001/api/exams', {
      headers: { Authorization: authHeader },
      data: {
        title: `Phase7 WrongCheck ${Date.now()}`,
        description: 'Wrong answer verification exam exceeding twenty characters.',
        durationMinutes: 60,
        startWindow: new Date(Date.now() - 60000).toISOString(),
        endWindow: new Date(Date.now() + 7200000).toISOString(),
        isPublished: true,
        questions: [
          { questionText: 'Capital?', optionA: 'Mysuru', optionB: 'Bengaluru', correctOption: 'B', marks: 1 },
        ],
      },
    });
    const wrongExamId = (await wrongExamRes.json()).data.id;
    const startStu = await page.request.post('http://localhost:4001/api/sessions/start', {
      headers: { Authorization: `Bearer ${stuToken}` },
      data: { examId: wrongExamId },
    });
    const wrongStartBody = await startStu.json();
    const wrongSessId = String(wrongStartBody?.data?.session?.id ?? wrongStartBody?.data?.sessionId ?? wrongStartBody?.data?.id);
    const stuQs = await page.request.get(`http://localhost:4001/api/sessions/${wrongSessId}/questions`, {
      headers: { Authorization: `Bearer ${stuToken}` },
    });
    const qList = (await stuQs.json()).data.questions;
    const q0 = qList[0];
    // Pick the option whose text is Mysuru (wrong!)
    const wrongLetter = q0.option_a === 'Mysuru' ? 'A' : q0.option_b === 'Mysuru' ? 'B' : 'A';
    await page.request.post(`http://localhost:4001/api/sessions/${wrongSessId}/answer`, {
      headers: { Authorization: `Bearer ${stuToken}` },
      data: { questionId: q0.id, selectedOption: wrongLetter },
    });
    const subWrong = await page.request.post(`http://localhost:4001/api/sessions/${wrongSessId}/submit`, {
      headers: { Authorization: `Bearer ${stuToken}` },
    });
    const wrongScore = Number((await subWrong.json()).data.raw_score ?? -1);
    expect(wrongScore).toBe(0);

    // Cleanup both test exams (cascades sessions & responses)
    await deleteExamById(page, wrongExamId, authHeader);
    await deleteExamById(page, examId, authHeader);
  });

  test('ADDITIONAL SCENARIOS: File upload, draft edit, network failure retry, themes & accents (1440 + 390px)', async ({
    page,
  }) => {
    test.setTimeout(90000);
    await login(page, 'admin@proctoriq.io', 'ProctorIQ#2026');
    await openExamCatalog(page);

    // 1. File Upload + Manual + Duplicate CSV + Draft Edit
    const draftTitle = `Phase7 Draft ${Date.now()}`;
    await page.click('button:has-text("Architect New Examination")');
    await fillMandatoryDetails(page, draftTitle);

    await page.click('button:has-text("Bulk CSV Import")');
    await page.click('button:has-text("UPLOAD CSV FILE")');
    await page.setInputFiles('input[type="file"]', {
      name: 'repro.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(REPRO_CSV, 'utf8'),
    });
    await expect(page.locator('text=Curated Questions (3 Staged)')).toBeVisible({ timeout: 5000 });
    await page.screenshot({ path: path.join(SHOTS_DIR, 'add-file-upload.png') });
    await page.click('button:has-text("Done")');

    // Save as draft
    const [draftRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/exams') && r.request().method() === 'POST'),
      page.click('button:has-text("Save as draft")'),
    ]);
    expect(draftRes.status()).toBe(201);
    const draftId: number = (await draftRes.json()).data.id;
    const authHeader = draftRes.request().headers()['authorization']!;

    // Verify editing existing draft replaces questions cleanly via PATCH
    const patchRes = await page.request.patch(`http://localhost:4001/api/exams/${draftId}`, {
      headers: { Authorization: authHeader },
      data: {
        questions: [
          { questionText: 'Draft Replaced Q1', optionA: 'A1', optionB: 'B1', correctOption: 'A', marks: 2 },
        ],
      },
    });
    expect(patchRes.status()).toBe(200);
    expect((await patchRes.json()).data.question_count).toBe(1);
    await deleteExamById(page, draftId, authHeader);

    // 2. Network failure on publish -> state intact -> retry succeeds
    const retryTitle = `Phase7 Retry ${Date.now()}`;
    await page.click('button:has-text("Architect New Examination")');
    await fillMandatoryDetails(page, retryTitle);
    await page.click('button:has-text("Bulk CSV Import")');
    await page.fill('textarea', REPRO_CSV);
    await expect(page.locator('text=Curated Questions (3 Staged)')).toBeVisible({ timeout: 5000 });
    await page.click('button:has-text("Done")');

    let failOnce = true;
    await page.route('**/api/exams', async (route) => {
      if (route.request().method() === 'POST' && failOnce) {
        failOnce = false;
        await route.abort('failed');
      } else {
        await route.continue();
      }
    });
    await page.click('button:has-text("Publish & Finalize Assessment")');
    await expect(page.locator('text=Before you can publish')).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS_DIR, 'add-network-failure.png') });
    await page.click('button:has-text("Close")');
    await expect(page.locator('text=Curated Questions (3 Staged)')).toBeVisible();

    // Retry succeeds
    const [retryRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/exams') && r.request().method() === 'POST'),
      page.click('button:has-text("Publish & Finalize Assessment")'),
    ]);
    expect(retryRes.status()).toBe(201);
    const retryId: number = (await retryRes.json()).data.id;
    await deleteExamById(page, retryId, authHeader);

    // 3. Themes (dark/light) & 2 accents (indigo/cyan) at 1440 & 390px
    await page.click('button:has-text("Architect New Examination")');
    await fillMandatoryDetails(page, `Phase7 Theme ${Date.now()}`);
    await page.click('button:has-text("Bulk CSV Import")');
    await page.click('button:has-text("Insert Example CSV")');
    await expect(page.locator('text=Curated Questions (3 Staged)')).toBeVisible();

    await page.evaluate(() => {
      document.documentElement.setAttribute('data-accent', 'cyan');
      document.documentElement.classList.remove('dark');
      document.documentElement.setAttribute('data-theme', 'light');
    });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SHOTS_DIR, 'add-light-cyan-1440.png') });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-accent', 'indigo');
      document.documentElement.classList.add('dark');
      document.documentElement.setAttribute('data-theme', 'dark');
    });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SHOTS_DIR, 'add-dark-indigo-390.png') });
  });
});
