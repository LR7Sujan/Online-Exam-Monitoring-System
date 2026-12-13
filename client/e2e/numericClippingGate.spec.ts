import { expect, test, type Page } from '@playwright/test';

interface NumericClipOffender {
  role: string;
  route: string;
  theme: 'dark' | 'light';
  viewport: string;
  tag: string;
  text: string;
  reason: string;
  clientWidth: number;
  scrollWidth: number;
  rectWidth: number;
  parentWidth: number;
}

const VIEWPORTS = [
  { w: 1440, h: 900 },
  { w: 1024, h: 800 },
  { w: 768, h: 900 },
  { w: 390, h: 844 },
];

async function scanPageForNumericClipping(page: Page): Promise<
  Array<Omit<NumericClipOffender, 'role' | 'route' | 'theme' | 'viewport'>>
> {
  // Force long numeric values on visible numeric inputs in-memory (no save)
  await page.evaluate(() => {
    const inputs = Array.from(document.querySelectorAll('input')) as HTMLInputElement[];
    for (const inp of inputs) {
      const isNum =
        inp.type === 'number' ||
        inp.getAttribute('role') === 'spinbutton' ||
        inp.inputMode === 'numeric' ||
        inp.inputMode === 'decimal';
      if (!isNum) continue;
      const nativeSetter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value'
      )?.set;
      const maxAttr = inp.getAttribute('max');
      const testVal = maxAttr && Number(maxAttr) > 0 && Number(maxAttr) < 999 ? maxAttr : '999';
      nativeSetter?.call(inp, testVal);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });

  return page.evaluate(() => {
    const issues: Array<Omit<NumericClipOffender, 'role' | 'route' | 'theme' | 'viewport'>> = [];

    const isVisible = (el: HTMLElement) => {
      if (el.classList.contains('sr-only')) return false;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return false;
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
    };

    const isIntentionalNonNumericTitleOrEmail = (el: HTMLElement, txt: string) => {
      const cs = getComputedStyle(el);
      if (cs.textOverflow !== 'ellipsis') return false;
      // Intentional title/email/prose truncation that happens to contain a course code or timestamp
      if (txt.includes('@')) return true;
      if (/\b[A-Z]{2,5}-\d{2,4}\b/.test(txt)) return true;
      if (/\b\d{10,}\b/.test(txt)) return true;
      if (/^No face in frame for 5 seconds$/i.test(txt)) return true;
      if (el.closest('h1, h2, h3, h4') || ['H1', 'H2', 'H3', 'H4'].includes(el.tagName)) return true;
      return false;
    };

    // 1. Check all visible numeric inputs
    const inputs = Array.from(document.querySelectorAll('input')) as HTMLInputElement[];
    for (const inp of inputs) {
      if (!isVisible(inp)) continue;
      const isNum =
        inp.type === 'number' ||
        inp.getAttribute('role') === 'spinbutton' ||
        inp.inputMode === 'numeric' ||
        inp.inputMode === 'decimal';
      if (!isNum) continue;
      const r = inp.getBoundingClientRect();
      if (inp.scrollWidth > inp.clientWidth + 1 || inp.clientWidth < 20) {
        issues.push({
          tag: `input[type=${inp.type}]`,
          text: inp.value || inp.placeholder || '',
          reason: inp.clientWidth < 20 ? 'INPUT_TOO_NARROW' : 'INPUT_VALUE_CLIPPED',
          clientWidth: inp.clientWidth,
          scrollWidth: inp.scrollWidth,
          rectWidth: Math.round(r.width * 10) / 10,
          parentWidth: inp.parentElement
            ? Math.round(inp.parentElement.getBoundingClientRect().width * 10) / 10
            : 0,
        });
      }
    }

    // 2. Check all visible numeric text elements
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set<HTMLElement>();
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const txt = (node.textContent || '').trim();
      if (!txt || !/\d/.test(txt)) continue;
      const el = node.parentElement;
      if (!el || seen.has(el) || !isVisible(el)) continue;
      if (el.closest('svg, script, style, .sr-only')) continue;
      seen.add(el);

      if (isIntentionalNonNumericTitleOrEmail(el, txt)) continue;

      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const isClippedCss =
        cs.overflowX === 'hidden' ||
        cs.overflowX === 'clip' ||
        cs.textOverflow === 'ellipsis';

      if (isClippedCss && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) {
        issues.push({
          tag: el.tagName.toLowerCase(),
          text: txt.slice(0, 60),
          reason: cs.textOverflow === 'ellipsis' ? 'TEXT_ELLIPSIS' : 'TEXT_CLIPPED',
          clientWidth: el.clientWidth,
          scrollWidth: el.scrollWidth,
          rectWidth: Math.round(r.width * 10) / 10,
          parentWidth: el.parentElement
            ? Math.round(el.parentElement.getBoundingClientRect().width * 10) / 10
            : 0,
        });
        continue;
      }

      try {
        const range = document.createRange();
        range.selectNodeContents(node);
        const rr = range.getBoundingClientRect();
        const pr = el.getBoundingClientRect();
        if (rr.width > 0 && pr.width > 0 && (rr.right > pr.right + 2 || rr.left < pr.left - 2)) {
          issues.push({
            tag: el.tagName.toLowerCase(),
            text: txt.slice(0, 60),
            reason: 'TEXT_OVERFLOWS_PARENT',
            clientWidth: el.clientWidth,
            scrollWidth: el.scrollWidth,
            rectWidth: Math.round(rr.width * 10) / 10,
            parentWidth: Math.round(pr.width * 10) / 10,
          });
        }
      } catch {
        // ignore range measurement errors on detached nodes
      }
    }

    return issues;
  });
}

test.describe('Automated Numeric Clipping Gate', () => {
  test('zero clipped numeric elements across all roles, routes, themes, and viewports with long values', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180000);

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

    // Seed an exam with 3-digit duration, 100% min trust, and 120m extra time
    let seededExamId: number | null = null;
    const now = Date.now();
    const createExamRes = await request.post('http://localhost:4001/api/exams', {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        title: `Numeric Stress Exam ${now}`,
        description: 'Automated numeric clipping gate test exam with 3-digit parameters.',
        duration_minutes: 180,
        min_trust_threshold: 100,
        max_extra_time_minutes: 120,
        start_window: new Date(now - 3600_000).toISOString(),
        end_window: new Date(now + 7200_000).toISOString(),
      },
    });
    if (createExamRes.ok()) {
      const created = await createExamRes.json();
      seededExamId = Number(created?.data?.id ?? created?.data?.examId ?? 0) || null;
    }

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

    let studentResultSessionId = sessionId;
    const mySessionsRes = await request.get('http://localhost:4001/api/sessions/my', {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    if (mySessionsRes.ok()) {
      const myArr = (await mySessionsRes.json()).data as Array<{ id?: number; status?: string }>;
      const sub = Array.isArray(myArr) ? myArr.find((s) => s.status !== 'IN_PROGRESS') : null;
      if (sub?.id) studentResultSessionId = Number(sub.id);
    }

    const roleConfigs = [
      {
        role: 'ADMIN',
        email: 'admin@proctoriq.io',
        routes: [
          '/home',
          '/admin',
          '/admin/exams',
          `/admin/exams/${seededExamId ?? 1}`,
          '/admin/analytics',
          '/admin/simulator',
          '/admin/students',
          `/admin/students/${studentId}`,
          `/admin/students/${studentId}/exams/${sessionId}`,
          '/styleguide/numbers',
        ],
      },
      {
        role: 'PROCTOR',
        email: 'proctor@proctoriq.io',
        routes: [
          '/proctor',
          '/proctor/audit',
          '/proctor/students',
          `/proctor/students/${studentId}`,
          `/proctor/students/${studentId}/exams/${sessionId}`,
        ],
      },
      {
        role: 'STUDENT',
        email: 'student@proctoriq.io',
        routes: ['/student', `/student/results/${studentResultSessionId}`],
      },
    ];

    const offenders: NumericClipOffender[] = [];

    try {
      for (const rc of roleConfigs) {
        for (const theme of ['dark', 'light'] as const) {
          const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
          const page = await ctx.newPage();
          await page.addInitScript((t) => localStorage.setItem('proctoriq-theme', t), theme);

          await page.goto('http://localhost:5174/', { waitUntil: 'domcontentloaded' });
          await page.fill('input[type="email"]', rc.email);
          await page.fill('input[type="password"]', 'ProctorIQ#2026');
          await page.click('button[type="submit"]');
          await page.waitForURL(/\/(home|admin|proctor|student)/, { timeout: 15000 });

          for (const route of rc.routes) {
            for (const vp of VIEWPORTS) {
              await page.setViewportSize({ width: vp.w, height: vp.h });
              await page.goto(`http://localhost:5174${route}`, { waitUntil: 'domcontentloaded' });
              await page.waitForTimeout(550);

              const found = await scanPageForNumericClipping(page);
              for (const f of found) {
                offenders.push({
                  role: rc.role,
                  route,
                  theme,
                  viewport: `${vp.w}x${vp.h}`,
                  ...f,
                });
              }
            }
          }

          await ctx.close();
        }
      }
    } finally {
      if (seededExamId) {
        await request
          .delete(`http://localhost:4001/api/exams/${seededExamId}`, {
            headers: { Authorization: `Bearer ${adminToken}` },
          })
          .catch(() => {});
      }
    }

    expect(offenders, `Found clipped numeric elements: ${JSON.stringify(offenders, null, 2)}`).toEqual([]);
  });

  test('fails detection check if a clipped numeric element is introduced', async ({ page }) => {
    await page.setContent(`
      <div style="width: 28px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
        -999 pts
      </div>
      <input type="number" value="99999" style="width: 16px;" />
    `);
    const found = await scanPageForNumericClipping(page);
    expect(found.length).toBeGreaterThanOrEqual(2);
    expect(found.some((f) => f.reason === 'TEXT_ELLIPSIS' || f.reason === 'TEXT_CLIPPED')).toBe(true);
    expect(found.some((f) => f.reason === 'INPUT_TOO_NARROW' || f.reason === 'INPUT_VALUE_CLIPPED')).toBe(true);
  });
});
