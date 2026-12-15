import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';

async function loginAsAdminAndOpenExamManager(page: Page) {
  await page.goto('/login');
  await expect(page.locator('#login-email')).toBeVisible({ timeout: 15000 });
  await page.fill('#login-email', 'admin@proctoriq.io');
  await page.fill('#login-password', 'ProctorIQ#2026');
  await page.locator('form').first().locator('button[type="submit"]').click();
  await page.waitForURL(/\/(home|admin)/, { timeout: 15000 });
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

async function fillStep1And2(page: Page, title: string) {
  await page.fill('#exam-wizard-title', title);
  await page.fill(
    '#exam-wizard-description',
    'Automated E2E wizard verification syllabus exceeding twenty characters.'
  );
  await page.click('button:has-text("Continue")');
  await expect(page.locator('text=Minimum Authoritative Trust Score')).toBeVisible();
  await page.click('button:has-text("Continue")');
  await expect(page.locator('text=Curated Questions (0 Staged)')).toBeVisible();
}

async function deleteExamByTitle(page: Page, title: string, authHeader?: string) {
  const auth =
    authHeader ??
    (await (async () => {
      const loginRes = await page.request.post('http://localhost:4001/api/auth/login', {
        data: { email: 'admin@proctoriq.io', password: process.env.TEST_ADMIN_PASSWORD ?? 'ProctorIQ#2026' },
      });
      if (!loginRes.ok()) return undefined;
      const loginBody = await loginRes.json();
      const tok = loginBody?.data?.token ?? loginBody?.token;
      return tok ? `Bearer ${tok}` : undefined;
    })());
  if (!auth) return;
  const listRes = await page.request.get('http://localhost:4001/api/exams', {
    headers: { Authorization: auth },
  });
  if (!listRes.ok()) return;
  const body = await listRes.json();
  const exams: Array<{ id: number; title: string }> = body?.data?.exams ?? body?.exams ?? [];
  for (const ex of exams) {
    if (ex.title === title) {
      await page.request.delete(`http://localhost:4001/api/exams/${ex.id}`, {
        headers: { Authorization: auth },
      });
    }
  }
}

test.describe('Exam Wizard Question Staging & CSV Import', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAsAdminAndOpenExamManager(page);
  });

  test('1. Manual add survives step switching and publishes with 1 question', async ({ page }) => {
    const examTitle = `Manual Wizard E2E ${Date.now()}`;
    await page.click('button:has-text("Architect New Examination")');
    await fillStep1And2(page, examTitle);

    await page.fill('#exam-wizard-new-qtext', 'What does ACID stand for in databases?');
    await page.fill('input[placeholder="Option A *"]', 'Atomicity Consistency Isolation Durability');
    await page.fill('input[placeholder="Option B *"]', 'Availability Consistency Integrity Data');
    await page.getByRole('button', { name: 'Add', exact: true }).click();

    await expect(page.locator('text=Curated Questions (1 Staged)')).toBeVisible();

    // Switch steps back and forth
    await page.click('button:has-text("Back")');
    await expect(page.locator('text=Minimum Authoritative Trust Score')).toBeVisible();
    await page.click('button:has-text("1. Exam Details")');
    await expect(page.locator('#exam-wizard-title')).toBeVisible();
    await page.click('button:has-text("3. Questions & CSV")');

    await expect(page.locator('text=Curated Questions (1 Staged)')).toBeVisible();

    const [createRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/exams') && r.request().method() === 'POST'),
      page.click('button:has-text("Publish & Finalize Assessment")'),
    ]);
    expect(createRes.status()).toBe(201);
    await expect(page.locator('text=EXAMINATION TITLE *')).not.toBeVisible({ timeout: 10000 });
    await expect(page.locator(`text=${examTitle}`).first()).toBeVisible({ timeout: 10000 });

    await deleteExamByTitle(page, examTitle);
  });

  test('2. Example CSV import stages rows, shows toast, publishes, and captures dark/light screenshots', async ({
    page,
  }) => {
    const screenshotsDir = path.resolve(import.meta.dirname, '..', '..', 'docs', 'wizard-fix');
    const examTitle = `CSV Wizard E2E ${Date.now()}`;

    await page.click('button:has-text("Architect New Examination")');
    await fillStep1And2(page, examTitle);

    await page.click('button:has-text("Bulk CSV Import")');
    await page.click('button:has-text("Insert Example CSV")');

    await expect(page.locator('text=3 valid, 0 invalid, 0 duplicates — automatically staged')).toBeVisible();
    await expect(page.locator('text=Curated Questions (3 Staged)')).toBeVisible();
    await expect(page.locator('text=3 questions staged').first()).toBeVisible();
    await page.click('button:has-text("Done")');

    // Dark screenshot with staged questions
    await page.screenshot({ path: path.join(screenshotsDir, 'wizard-staged-dark.png') });

    // Switch to light theme and capture staged questions screenshot
    await page.evaluate(() => {
      document.documentElement.classList.remove('dark');
      document.documentElement.setAttribute('data-theme', 'light');
    });
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(screenshotsDir, 'wizard-staged-light.png') });

    // Publish
    const [createRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/exams') && r.request().method() === 'POST'),
      page.click('button:has-text("Publish & Finalize Assessment")'),
    ]);
    expect(createRes.status()).toBe(201);
    await expect(page.locator('text=EXAMINATION TITLE *')).not.toBeVisible({ timeout: 10000 });
    await expect(page.locator(`text=${examTitle}`).first()).toBeVisible({ timeout: 10000 });
    await page.screenshot({ path: path.join(screenshotsDir, 'wizard-publish-light.png') });

    await page.evaluate(() => {
      document.documentElement.classList.add('dark');
      document.documentElement.setAttribute('data-theme', 'dark');
    });
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(screenshotsDir, 'wizard-publish-dark.png') });

    await deleteExamByTitle(page, examTitle);
  });

  test('3. Mixed valid/invalid/duplicate CSV with BOM, CRLF, semicolons, 1-4 options, blank marks', async ({
    page,
  }) => {
    const examTitle = `Mixed CSV E2E ${Date.now()}`;
    await page.click('button:has-text("Architect New Examination")');
    await fillStep1And2(page, examTitle);

    await page.click('button:has-text("Bulk CSV Import")');
    const mixedCsv = [
      '\uFEFFquestion_text;optA;optB;optC;optD;correct_opt;marks',
      '"What is 2, plus 2?";3;4;5;6;2;',
      '"What is 2, plus 2?";3;4;5;6;2;1',
      '"Missing option B?";OnlyA;;OptC;OptD;A;1',
      '"Bad marks row?";A1;B1;C1;D1;1;abc',
    ].join('\r\n');

    await page.fill('textarea', mixedCsv);

    await expect(page.locator('text=/1 valid, 2 invalid, 1 duplicate/i')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('text=Duplicate question')).toBeVisible();
    await expect(page.locator('text=Option A and Option B are required')).toBeVisible();
    await expect(page.locator('text=Marks must be a positive integer')).toBeVisible();
    await expect(page.locator('text=Curated Questions (1 Staged)')).toBeVisible();
  });

  test('4. Clearing CSV textarea asks confirmation before removing CSV-staged rows and preserves manual rows', async ({
    page,
  }) => {
    await page.click('button:has-text("Architect New Examination")');
    await fillStep1And2(page, `Clear Confirm E2E ${Date.now()}`);

    // Add 1 manual question first
    await page.fill('#exam-wizard-new-qtext', 'Manual question that must survive?');
    await page.fill('input[placeholder="Option A *"]', 'Yes');
    await page.fill('input[placeholder="Option B *"]', 'No');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.locator('text=Curated Questions (1 Staged)')).toBeVisible();

    // Auto-stage 3 CSV questions
    await page.click('button:has-text("Bulk CSV Import")');
    await page.click('button:has-text("Insert Example CSV")');
    await expect(page.locator('text=Curated Questions (4 Staged)')).toBeVisible();

    // Clear textarea -> confirmation prompt appears
    await page.fill('textarea', '');
    await expect(page.locator('text=Remove 3 CSV-staged questions?')).toBeVisible({ timeout: 5000 });
    await page.click('button:has-text("Remove CSV Questions")');

    // Manual question survived!
    await expect(page.locator('text=Curated Questions (1 Staged)')).toBeVisible();
    await expect(page.locator('text=Manual question that must survive?')).toBeVisible();
  });

  test('5. Publishing with 0 questions shows real count and Fix buttons jump & focus', async ({
    page,
  }) => {
    await page.click('button:has-text("Architect New Examination")');
    await fillStep1And2(page, `Zero Questions E2E ${Date.now()}`);

    await page.click('button:has-text("Publish & Finalize Assessment")');
    await expect(page.locator('text=Before you can publish')).toBeVisible();
    await expect(page.locator('text=Curated Questions: 0 staged. Add at least 1')).toBeVisible();

    await page.click('button:has-text("Fix First Issue")');
    await expect(page.locator('text=Before you can publish')).not.toBeVisible();
    await expect(page.locator('#exam-wizard-new-qtext')).toBeFocused();
  });

  test('6. Reproduction CSV (questiontext,A,B,C,D,Answer 1) parses 3 valid, stages 3, publishes & persists in DB', async ({
    page,
  }) => {
    const screenshotsDir = path.resolve(import.meta.dirname, '..', '..', 'docs', 'wizard-fix');
    const examTitle = `Repro CSV E2E ${Date.now()}`;
    const reproCsv = [
      'questiontext,A,B,C,D,Answer 1',
      'What is the capital of Karnataka?,Mysuru,Bengaluru,Mangaluru,Hubballi,B',
      'Which protocol is used to load web pages?,FTP,SMTP,HTTP,SSH,C',
      '"Which numbers come next in the sequence: 2, 4, 8?",10,12,16,20,C',
    ].join('\n');

    await page.click('button:has-text("Architect New Examination")');
    await fillStep1And2(page, examTitle);

    await page.click('button:has-text("Bulk CSV Import")');
    await page.fill('textarea', reproCsv);

    await expect(page.locator('text=3 valid, 0 invalid, 0 duplicates — automatically staged')).toBeVisible({
      timeout: 5000,
    });
    await expect(page.locator('text=Curated Questions (3 Staged)')).toBeVisible();
    await page.click('button:has-text("Done")');
    await page.screenshot({ path: path.join(screenshotsDir, 'repro-csv-staged.png') });

    const [createRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/exams') && r.request().method() === 'POST'),
      page.click('button:has-text("Publish & Finalize Assessment")'),
    ]);
    expect(createRes.status()).toBe(201);
    const createdBody = await createRes.json();
    const examId = createdBody?.data?.id ?? createdBody?.id;
    expect(examId).toBeTruthy();

    // Verify 3 questions persisted in the test database via GET /api/exams/:id
    const authHeader = createRes.request().headers()['authorization'];
    expect(authHeader).toBeTruthy();
    const detailRes = await page.request.get(`http://localhost:4001/api/exams/${examId}`, {
      headers: { Authorization: authHeader },
    });
    expect(detailRes.status()).toBe(200);
    const detailBody = await detailRes.json();
    const dbQuestions = detailBody?.data?.questions ?? detailBody?.questions ?? [];
    expect(dbQuestions).toHaveLength(3);
    expect(dbQuestions.map((q: { correct_option: string }) => q.correct_option)).toEqual(['B', 'C', 'C']);
    expect(dbQuestions.map((q: { marks: number }) => Number(q.marks))).toEqual([1, 1, 1]);

    // Also verify server blocks genuinely empty exam publish with 400
    const emptyRes = await page.request.post('http://localhost:4001/api/exams', {
      headers: { Authorization: authHeader },
      data: {
        title: `Empty Server Check ${Date.now()}`,
        description: 'Testing server-side empty publish guard.',
        durationMinutes: 60,
        isPublished: true,
      },
    });
    expect(emptyRes.status()).toBe(400);

    await deleteExamByTitle(page, examTitle, authHeader);
  });

  test('7. Immediate Publish right after filling REPRODUCTION CSV resolves pending parse and prevents double-submit', async ({
    page,
  }) => {
    const examTitle = `Immediate Publish E2E ${Date.now()}`;
    const reproCsv = [
      'questiontext,A,B,C,D,Answer 1',
      'What is the capital of Karnataka?,Mysuru,Bengaluru,Mangaluru,Hubballi,B',
      'Which protocol is used to load web pages?,FTP,SMTP,HTTP,SSH,C',
      '"Which numbers come next in the sequence: 2, 4, 8?",10,12,16,20,C',
    ].join('\n');

    let postCount = 0;
    page.on('request', (req) => {
      if (req.url().includes('/api/exams') && req.method() === 'POST') {
        postCount++;
      }
    });

    await page.click('button:has-text("Architect New Examination")');
    await fillStep1And2(page, examTitle);
    await page.click('button:has-text("Bulk CSV Import")');
    await page.fill('textarea', reproCsv);

    // Immediately click Publish twice before the 300ms debounce completes
    const publishBtn = page.locator('button:has-text("Publish & Finalize Assessment")');
    const [createRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/exams') && r.request().method() === 'POST'),
      publishBtn.dblclick(),
    ]);

    expect(createRes.status()).toBe(201);
    expect(postCount).toBe(1);
    const createdBody = await createRes.json();
    const examId = createdBody?.data?.id ?? createdBody?.id;
    const authHeader = createRes.request().headers()['authorization'];
    const detailRes = await page.request.get(`http://localhost:4001/api/exams/${examId}`, {
      headers: { Authorization: authHeader },
    });
    const detailBody = await detailRes.json();
    const dbQuestions = detailBody?.data?.questions ?? detailBody?.questions ?? [];
    expect(dbQuestions).toHaveLength(3);

    await deleteExamByTitle(page, examTitle, authHeader);
  });

  test('8. Server publish failure displays field error in dialog and preserves wizard state for retry', async ({
    page,
  }) => {
    const examTitle = `Server Error Retry E2E ${Date.now()}`;
    await page.click('button:has-text("Architect New Examination")');
    await fillStep1And2(page, examTitle);

    await page.click('button:has-text("Bulk CSV Import")');
    await page.click('button:has-text("Insert Example CSV")');
    await expect(page.locator('text=Curated Questions (3 Staged)')).toBeVisible();

    await page.route('**/api/exams', async (route) => {
      if (route.request().method() === 'POST') {
        await route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({
            success: false,
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Validation failed',
              details: [{ path: ['questions'], message: 'Server requires at least 1 valid question' }],
            },
          }),
        });
      } else {
        await route.continue();
      }
    });

    await page.click('button:has-text("Publish & Finalize Assessment")');
    await expect(page.locator('text=Before you can publish')).toBeVisible();
    await expect(page.locator('text=Server requires at least 1 valid question')).toBeVisible();

    await page.click('button:has-text("Close")');
    // Wizard remains open with staged questions intact
    await expect(page.locator('text=Curated Questions (3 Staged)')).toBeVisible();
  });

  test('9. Step 3 UI feedback: status panel counts, mapping, invalid-answer row, wrong-header error, and responsive check', async ({
    page,
  }) => {
    const screenshotsDir = path.resolve(import.meta.dirname, '..', '..', 'docs', 'wizard-fix');
    await page.click('button:has-text("Architect New Examination")');
    await fillStep1And2(page, `Step 3 Feedback E2E ${Date.now()}`);
    await page.click('button:has-text("Bulk CSV Import")');

    // 1. Wrong-header CSV -> immediate error in Step 3 with Download template link
    await page.fill('textarea', 'foo,bar\n1,2');
    await expect(page.locator('role=alert')).toContainText('Unrecognized CSV headers');
    await expect(page.locator('role=alert >> button:has-text("Download template")')).toBeVisible();

    // 2. Empty textarea -> alert clears, 0 staged
    await page.fill('textarea', '');
    await expect(page.locator('text=Curated Questions (0 Staged)')).toBeVisible({ timeout: 5000 });

    // 3. Invalid-answer CSV -> row reason shown immediately without clicking Publish
    await page.fill(
      'textarea',
      'questiontext,A,B,C,D,Answer 1\nCapital?,Mysuru,Bengaluru,Mangaluru,Hubballi,Z'
    );
    await expect(page.locator('text=/Row 2: Invalid correct option "Z"/i')).toBeVisible({
      timeout: 5000,
    });
    await expect(page.locator('text=Curated Questions (0 Staged)')).toBeVisible();

    // 4. Reproduction CSV -> live status panel, detected mapping, highlighted answer cells
    await page.click('button:has-text("Insert Example CSV")');
    await expect(page.locator('text=questiontext → Question')).toBeVisible();
    await expect(page.locator('text=Answer 1 → Answer')).toBeVisible();
    await expect(page.locator('text=Staged 3 questions automatically')).toBeVisible();
    await expect(page.locator('table >> text=B · Bengaluru')).toBeVisible();
    await expect(page.locator('table >> text=C · HTTP')).toBeVisible();
    await expect(page.locator('table >> text=C · 16')).toBeVisible();
    await page.screenshot({ path: path.join(screenshotsDir, 'step3-status-panel-1440.png') });

    // 5. Mobile 390px responsiveness check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(screenshotsDir, 'step3-status-panel-390.png') });
  });

  test('10. Phase 5 State Preservation Matrix: step jumps, settings edits, mode switches, theme/viewport, duplicate upload, and discard cancel/confirm', async ({
    page,
  }) => {
    await page.click('button:has-text("Architect New Examination")');
    await fillStep1And2(page, `Matrix Exam ${Date.now()}`);

    // Stage 3 via CSV + 1 manual = 4 Staged
    await page.click('button:has-text("Bulk CSV Import")');
    await page.click('button:has-text("Insert Example CSV")');
    await expect(page.locator('text=Curated Questions (3 Staged)')).toBeVisible();
    await page.click('button:has-text("Done")');

    await page.fill('#exam-wizard-new-qtext', 'Matrix manual question?');
    await page.fill('input[placeholder="Option A *"]', 'True');
    await page.fill('input[placeholder="Option B *"]', 'False');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.locator('text=Curated Questions (4 Staged)')).toBeVisible();

    // Edit Q1 inline -> promoted to manual, survives later CSV imports
    await page.locator('button[aria-label="Edit question 1"]').click();
    await page.fill('#exam-wizard-new-qtext', 'Edited Capital of Karnataka?');
    await page.getByRole('button', { name: 'Save Edit', exact: true }).click();
    await expect(page.locator('text=Edited Capital of Karnataka?')).toBeVisible();
    await expect(page.locator('text=Curated Questions (4 Staged)')).toBeVisible();

    // Step navigation matrix (Back/Continue & step tabs) + editing Step 1/2 settings
    await page.click('button:has-text("1. Exam Details")');
    await page.fill('#exam-wizard-title', `Matrix Updated Title ${Date.now()}`);
    await page.click('button:has-text("2. Windows & Threshold")');
    await page.click('button:has-text("3. Questions & CSV")');
    await page.click('button:has-text("Back")');
    await page.click('button:has-text("Continue")');
    await expect(page.locator('text=Curated Questions (4 Staged)')).toBeVisible();

    // Switch between paste, upload, and manual entry
    await page.click('button:has-text("Bulk CSV Import")');
    await page.click('button:has-text("UPLOAD CSV FILE")');
    await page.click('button:has-text("PASTE CSV DATA")');
    await page.click('button:has-text("Back to Manual Form")');
    await expect(page.locator('text=Curated Questions (4 Staged)')).toBeVisible();

    // Theme & viewport changes
    await page.evaluate(() => {
      document.documentElement.classList.remove('dark');
      document.documentElement.setAttribute('data-theme', 'light');
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator('text=Curated Questions (4 Staged)')).toBeVisible();

    // Duplicate upload of same reproduction CSV -> skips duplicates, preserves edited Q1 & manual question
    await page.click('button:has-text("Bulk CSV Import")');
    await page.click('button:has-text("UPLOAD CSV FILE")');
    await page.setInputFiles('input[type="file"]', {
      name: 'repro-dup.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        [
          'questiontext,A,B,C,D,Answer 1',
          'What is the capital of Karnataka?,Mysuru,Bengaluru,Mangaluru,Hubballi,B',
          'Which protocol is used to load web pages?,FTP,SMTP,HTTP,SSH,C',
          '"Which numbers come next in the sequence: 2, 4, 8?",10,12,16,20,C',
        ].join('\n'),
        'utf8'
      ),
    });
    await expect(page.locator('text=Curated Questions (5 Staged)')).not.toBeVisible();
    await page.click('button:has-text("Done")');
    await expect(page.locator('text=Edited Capital of Karnataka?')).toBeVisible();

    // Discard confirmation: Cancel returns with everything intact
    await page.click('button[aria-label="Close modal"]');
    await expect(page.locator('text=/Discard \\d+ staged questions\\?/')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.locator('text=Edited Capital of Karnataka?')).toBeVisible();

    // Discard & Close -> reopen for a new exam starts empty (0 Staged)
    await page.click('button[aria-label="Close modal"]');
    await page.getByRole('button', { name: 'Discard & Close', exact: true }).click();
    await expect(page.locator('text=Curated Questions')).not.toBeVisible();

    await page.click('button:has-text("Architect New Examination")');
    await fillStep1And2(page, `Fresh Exam ${Date.now()}`);
    await expect(page.locator('text=Curated Questions (0 Staged)')).toBeVisible();
  });
});
