import { test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const IS_AFTER = process.env.NUMERIC_AUDIT_PHASE === 'after';
const OUT_DIR = path.resolve(
  process.cwd(),
  IS_AFTER ? '../docs/numeric/after' : '../docs/numeric/before'
);
const REPORT_JSON = path.resolve(
  process.cwd(),
  IS_AFTER ? '../docs/numeric/audit_findings_after.json' : '../docs/numeric/audit_findings.json'
);
const ALWAYS_CAPTURE_ROUTES = new Set([
  '/admin',
  '/admin/analytics',
  '/admin/simulator',
  '/admin/students',
  '/proctor/audit',
  '/student',
]);

interface Offender {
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
  classes: string;
  screenshot?: string;
}

test('Automated Numeric Clipping & Overflow Audit across Admin, Proctor, Student', async ({
  browser,
  request,
}) => {
  test.setTimeout(180000);
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // Discover seeded student & session IDs in TEST DB
  const adminLogin = await request.post('http://localhost:4001/api/auth/login', {
    data: { email: 'admin@proctoriq.io', password: 'ProctorIQ#2026' },
  });
  const adminToken = (await adminLogin.json()).data.token as string;

  const studLogin = await request.post('http://localhost:4001/api/auth/login', {
    data: { email: 'student@proctoriq.io', password: 'ProctorIQ#2026' },
  });
  const studData = (await studLogin.json()).data;
  const studentId = Number(studData.user.id);
  const studentToken = studData.token as string;

  // Find a session for studentId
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
        '/admin/exams/1',
        '/admin/analytics',
        '/admin/simulator',
        '/admin/students',
        `/admin/students/${studentId}`,
        `/admin/students/${studentId}/exams/${sessionId}`,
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

  const viewports = [
    { w: 1440, h: 900 },
    { w: 1024, h: 800 },
    { w: 768, h: 900 },
    { w: 390, h: 844 },
  ];

  const allOffenders: Offender[] = [];
  const capturedShots = new Set<string>();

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
        for (const vp of viewports) {
          await page.setViewportSize({ width: vp.w, height: vp.h });
          await page.goto(`http://localhost:5174${route}`, { waitUntil: 'domcontentloaded' });
          await page.waitForTimeout(700);

          // Force long values on numeric inputs if present on this route (in-memory only, no save)
          await page.evaluate(() => {
            const numInputs = Array.from(
              document.querySelectorAll('input[type="number"]')
            ) as HTMLInputElement[];
            for (const inp of numInputs) {
              const nativeSetter = Object.getOwnPropertyDescriptor(
                window.HTMLInputElement.prototype,
                'value'
              )?.set;
              nativeSetter?.call(inp, '999');
              inp.dispatchEvent(new Event('input', { bubbles: true }));
            }
          });

          const findings = await page.evaluate(() => {
            const issues: Array<{
              tag: string;
              text: string;
              reason: string;
              clientWidth: number;
              scrollWidth: number;
              rectWidth: number;
              parentWidth: number;
              classes: string;
            }> = [];

            const isVisible = (el: HTMLElement) => {
              const r = el.getBoundingClientRect();
              if (r.width === 0 && r.height === 0) return false;
              const cs = getComputedStyle(el);
              return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
            };

            // 1. Check all numeric inputs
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
                  reason:
                    inp.clientWidth < 20
                      ? 'INPUT_TOO_NARROW'
                      : 'INPUT_VALUE_CLIPPED',
                  clientWidth: inp.clientWidth,
                  scrollWidth: inp.scrollWidth,
                  rectWidth: Math.round(r.width * 10) / 10,
                  parentWidth: inp.parentElement
                    ? Math.round(inp.parentElement.getBoundingClientRect().width * 10) / 10
                    : 0,
                  classes: (inp.className || '').slice(0, 120),
                });
              }
            }

            // 2. Check visible numeric text elements for clipping / ellipsis / parent overflow
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            const seen = new Set<HTMLElement>();
            let node: Node | null;
            while ((node = walker.nextNode())) {
              const txt = (node.textContent || '').trim();
              if (!txt || !/\d/.test(txt)) continue;
              const el = node.parentElement;
              if (!el || seen.has(el) || !isVisible(el)) continue;
              if (el.closest('svg, script, style')) continue;
              seen.add(el);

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
                  reason:
                    cs.textOverflow === 'ellipsis' ? 'TEXT_ELLIPSIS' : 'TEXT_CLIPPED',
                  clientWidth: el.clientWidth,
                  scrollWidth: el.scrollWidth,
                  rectWidth: Math.round(r.width * 10) / 10,
                  parentWidth: el.parentElement
                    ? Math.round(el.parentElement.getBoundingClientRect().width * 10) / 10
                    : 0,
                  classes: (typeof el.className === 'string' ? el.className : '').slice(0, 120),
                });
                continue;
              }

              // Check if text range overflows parent box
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
                    classes: (typeof el.className === 'string' ? el.className : '').slice(0, 120),
                  });
                }
              } catch {
                // ignore range errors
              }
            }

            return issues;
          });

          const safeRoute = route.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '');
          const shotKey = `${rc.role}_${safeRoute}_${vp.w}_${theme}`;
          let shotName: string | undefined;

          if (
            IS_AFTER &&
            ALWAYS_CAPTURE_ROUTES.has(route) &&
            (vp.w === 1440 || vp.w === 390) &&
            !capturedShots.has(shotKey)
          ) {
            capturedShots.add(shotKey);
            shotName = `${shotKey}.png`;
            await page.screenshot({ path: path.join(OUT_DIR, shotName) });
          }

          if (findings.length > 0) {
            if ((vp.w === 1440 || vp.w === 390) && !capturedShots.has(shotKey)) {
              capturedShots.add(shotKey);
              shotName = `${shotKey}.png`;
              await page.screenshot({ path: path.join(OUT_DIR, shotName) });
            }
            for (const f of findings) {
              allOffenders.push({
                role: rc.role,
                route,
                theme,
                viewport: `${vp.w}x${vp.h}`,
                ...f,
                screenshot: shotName,
              });
            }
          }
        }
      }

      await ctx.close();
    }
  }

  fs.writeFileSync(REPORT_JSON, JSON.stringify(allOffenders, null, 2));
  console.log(`NUMERIC_AUDIT_TOTAL_FINDINGS=${allOffenders.length}`);
});
