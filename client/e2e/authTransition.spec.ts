import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';

const AFTER_DIR = path.resolve(process.cwd(), 'docs/auth-animation/after');

test.describe('Phase 2: Persistent AuthStage Structure', () => {
  test('resting Sign-in & Create-account layouts, Back/Forward, deep links, email carry-over, inert hidden form, and single canvas', async ({
    browser,
    request,
  }) => {
    test.setTimeout(150000);
    fs.mkdirSync(AFTER_DIR, { recursive: true });

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.addInitScript(() => localStorage.setItem('proctoriq-theme', 'dark'));
    await page.goto('http://localhost:5174/?tab=signin', { waitUntil: 'domcontentloaded' });
    await page.locator('canvas').first().waitFor({ state: 'attached', timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(400);

    // 1. Capture WebGL canvas identity & resting Sign-in positions
    const canvasCheck = await page.evaluate(() => {
      const canvases = document.querySelectorAll('canvas');
      (window as unknown as { __firstCanvas?: Element | null }).__firstCanvas = canvases[0] ?? null;
      return canvases.length;
    });
    expect(canvasCheck).toBeLessThanOrEqual(1);

    const visualEl = page.getByTestId('auth-visual-section');
    const formEl = page.getByTestId('auth-form-section');
    const vSignin = await visualEl.boundingBox();
    const fSignin = await formEl.boundingBox();
    expect(vSignin!.x).toBeLessThan(fSignin!.x);

    // 2. Enter email + password in Sign in, switch to Create account -> email carries over, password does NOT
    await page.locator('#login-email').fill('carryover.candidate@proctoriq.io');
    await page.locator('#login-password').fill('SecretPass123!');

    await page.getByRole('tab', { name: 'Create account' }).click();
    await expect(page).toHaveURL(/\?tab=register/);
    await expect(page.locator('#register-fullname')).toBeVisible();
    await expect(page.locator('#register-email')).toHaveValue('carryover.candidate@proctoriq.io');
    await expect(page.locator('#register-password')).toHaveValue('');
    await expect(page.locator('#register-confirm-password')).toHaveValue('');

    // 3. Both forms remain mounted in React tree; hidden Sign-in form is inert & aria-hidden
    await expect(page.locator('#login-email')).toHaveCount(1);
    const signinInert = await page.locator('#login-email').evaluate((el) => {
      const container = el.closest('[aria-hidden="true"]') as HTMLElement | null;
      return Boolean(container && container.inert);
    });
    expect(signinInert).toBe(true);

    // 4. Layout swapped on Create account: form left, visual right; canvas not recreated
    const vReg = await visualEl.boundingBox();
    const fReg = await formEl.boundingBox();
    expect(fReg!.x).toBeLessThan(vReg!.x);
    const sameCanvas = await page.evaluate(() => {
      const c = document.querySelectorAll('canvas');
      return c.length <= 1 && (c[0] ?? null) === (window as unknown as { __firstCanvas?: Element | null }).__firstCanvas;
    });
    expect(sameCanvas).toBe(true);

    // 5. Browser Back & Forward switch modes without remounting
    await page.goBack();
    await expect(page).toHaveURL(/\?tab=signin/);
    await expect(page.locator('#login-email')).toBeVisible();
    await expect(page.locator('#login-email')).toHaveValue('carryover.candidate@proctoriq.io');

    await page.goForward();
    await expect(page).toHaveURL(/\?tab=register/);
    await expect(page.locator('#register-fullname')).toBeVisible();

    // 6. Deep links /register and /login work
    await page.goto('http://localhost:5174/register', { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\?tab=register/, { timeout: 10000 });
    await expect(page.locator('#register-fullname')).toBeVisible();

    await page.goto('http://localhost:5174/login', { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\?tab=signin/, { timeout: 10000 });
    await expect(page.locator('#login-email')).toBeVisible();

    // 7. Sign-in works for Admin and Proctor roles
    for (const roleEmail of ['admin@proctoriq.io', 'proctor@proctoriq.io']) {
      const res = await request.post('http://localhost:4001/api/auth/login', {
        data: { email: roleEmail, password: 'ProctorIQ#2026' },
      });
      if (!res.ok()) {
        throw new Error(`Login failed for ${roleEmail}: ${res.status()} ${await res.text()}`);
      }
    }

    // 8. Registration & Student Sign-in work in UI + API
    const newEmail = `phase2.candidate.${Date.now()}@proctoriq.io`;
    await page.getByRole('tab', { name: 'Create account' }).click();
    await page.locator('#register-fullname').fill('Phase Two Candidate');
    await page.locator('#register-email').fill(newEmail);
    await page.locator('#register-password').fill('ProctorIQ#2026');
    await page.locator('#register-confirm-password').fill('ProctorIQ#2026');
    await page.getByRole('checkbox', { name: /I agree to the Academic/i }).check();
    await page.getByRole('button', { name: /Provision Candidate Account/i }).click();
    await page.waitForURL(/\/(home|student)/, { timeout: 15000 });

    const studLoginRes = await request.post('http://localhost:4001/api/auth/login', {
      data: { email: newEmail, password: 'ProctorIQ#2026' },
    });
    expect(studLoginRes.ok()).toBe(true);

    await ctx.close();
  });

  test('Phase 4 checkpoint: 50ms frame sequence (no form overlap, single interactive), focus, aria-live, keyboard switch, 10x rapid toggles & clean rest', async ({
    browser,
  }) => {
    test.setTimeout(150000);
    const FRAMES_DIR = path.resolve(process.cwd(), 'docs/auth-animation/frames');
    fs.mkdirSync(FRAMES_DIR, { recursive: true });

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.addInitScript(() => localStorage.setItem('proctoriq-theme', 'dark'));
    await page.goto('http://localhost:5174/?tab=signin', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);

    const assertNoFormOverlapAndSingleInteractive = async () => {
      const state = await page.evaluate(() => {
        const s = document.querySelector('[data-testid="auth-form-signin"]') as HTMLElement;
        const r = document.querySelector('[data-testid="auth-form-register"]') as HTMLElement;
        const sVisible = getComputedStyle(s).display !== 'none';
        const rVisible = getComputedStyle(r).display !== 'none';
        const sOp = sVisible ? parseFloat(getComputedStyle(s).opacity || '1') : 0;
        const rOp = rVisible ? parseFloat(getComputedStyle(r).opacity || '1') : 0;
        return {
          sInteractive: !s.inert && sVisible,
          rInteractive: !r.inert && rVisible,
          sOp,
          rOp,
        };
      });
      expect(state.sInteractive && state.rInteractive).toBe(false);
      expect(state.sOp > 0.15 && state.rOp > 0.15).toBe(false);
    };

    // 1. Capture ~50ms frame sequence Sign in -> Create account
    await page.getByRole('tab', { name: 'Create account' }).click();
    let sawCurvedEdgeForward = false;
    for (let t = 50; t <= 850; t += 50) {
      if (await page.getByTestId('auth-curved-edge').count()) {
        sawCurvedEdgeForward = true;
      }
      await assertNoFormOverlapAndSingleInteractive();
      await page.screenshot({
        path: path.join(FRAMES_DIR, `to_register_${String(t).padStart(3, '0')}ms.png`),
      });
      await page.waitForTimeout(45);
    }
    expect(sawCurvedEdgeForward).toBe(true);

    // Assert clean resting state + focus + aria-live
    await page.waitForTimeout(200);
    await expect(page.getByTestId('auth-curved-edge')).toHaveCount(0);
    await expect(page.locator('#register-fullname')).toBeFocused();
    await expect(page.locator('[role="status"][aria-live="polite"]')).toHaveText('Create account form');

    const regRest = await page.getByTestId('auth-visual-section').evaluate((el) => ({
      transform: getComputedStyle(el).transform,
      clipPath: getComputedStyle(el).clipPath,
      willChange: getComputedStyle(el).willChange,
    }));
    expect(regRest.transform).toBe('none');
    expect(regRest.clipPath).toBe('none');
    expect(regRest.willChange).toBe('auto');

    // 2. Capture ~50ms frame sequence Create account -> Sign in
    await page.getByRole('tab', { name: 'Sign in' }).click();
    let sawCurvedEdgeReverse = false;
    for (let t = 50; t <= 850; t += 50) {
      if (await page.getByTestId('auth-curved-edge').count()) {
        sawCurvedEdgeReverse = true;
      }
      await assertNoFormOverlapAndSingleInteractive();
      await page.screenshot({
        path: path.join(FRAMES_DIR, `to_signin_${String(t).padStart(3, '0')}ms.png`),
      });
      await page.waitForTimeout(45);
    }
    expect(sawCurvedEdgeReverse).toBe(true);

    // Assert clean resting state + focus + aria-live
    await page.waitForTimeout(200);
    await expect(page.getByTestId('auth-curved-edge')).toHaveCount(0);
    await expect(page.locator('#login-email')).toBeFocused();
    await expect(page.locator('[role="status"][aria-live="polite"]')).toHaveText('Sign in form');

    // 3. Keyboard switching keeps focus on switch button
    const createAccountBtn = page.getByRole('tab', { name: 'Create account' });
    await createAccountBtn.focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(850);
    await expect(createAccountBtn).toBeFocused();
    await expect(page.locator('[role="status"][aria-live="polite"]')).toHaveText('Create account form');

    // 4. 10 rapid toggles end in correct mode, interactive form, and zero leftover transforms
    for (let i = 0; i < 5; i++) {
      await page.getByRole('tab', { name: 'Sign in' }).click();
      await page.waitForTimeout(45);
      await page.getByRole('tab', { name: 'Create account' }).click();
      await page.waitForTimeout(45);
    }
    await page.waitForTimeout(900);
    await expect(page.getByTestId('auth-curved-edge')).toHaveCount(0);
    await expect(page.locator('#register-fullname')).toBeVisible();
    const finalStyles = await page.getByTestId('auth-visual-section').evaluate((el) => ({
      transform: getComputedStyle(el).transform,
      clipPath: getComputedStyle(el).clipPath,
      willChange: getComputedStyle(el).willChange,
    }));
    expect(finalStyles.transform).toBe('none');
    expect(finalStyles.clipPath).toBe('none');
    expect(finalStyles.willChange).toBe('auto');

    await ctx.close();
  });

  test('Phase 5: loading only on real requests, duplicate-submit guard, mode-switch lock, error clearing, validation no-anim, privileged role block & console clean', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120000);
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await page.addInitScript(() => localStorage.setItem('proctoriq-theme', 'dark'));
    await page.goto('http://localhost:5174/?tab=signin', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(400);

    // 1. Validation error: never triggers panel animation or StepBounceLoader
    await page.locator('#login-email').fill('');
    await page.locator('#login-password').fill('');
    await page.locator('[data-testid="auth-form-signin"] button[type="submit"]').click();
    await expect(page.locator('text=Email address is required.')).toBeVisible();
    await expect(page.getByTestId('auth-curved-edge')).toHaveCount(0);
    await expect(page.locator('text=Verifying credentials...')).toHaveCount(0);

    // 2. Wrong password error: shows banner, clears on mode switch, no panel animation
    await page.locator('#login-email').fill('admin@proctoriq.io');
    await page.locator('#login-password').fill('WrongPassword999!');
    await page.locator('[data-testid="auth-form-signin"] button[type="submit"]').click();
    await expect(page.locator('[role="alert"]')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('auth-curved-edge')).toHaveCount(0);

    await page.getByRole('tab', { name: 'Create account' }).click();
    await page.waitForTimeout(850);
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    await page.getByRole('tab', { name: 'Sign in' }).click();
    await page.waitForTimeout(850);

    // 3. Double-click submit sends ONLY ONE request, disables mode switch while in-flight
    let interceptedCount = 0;
    await page.route('**/api/auth/login', async (route) => {
      interceptedCount++;
      await new Promise((r) => setTimeout(r, 450));
      await route.abort('failed');
    });

    await page.locator('#login-email').fill('admin@proctoriq.io');
    await page.locator('#login-password').fill('ProctorIQ#2026');
    const submitBtn = page.locator('[data-testid="auth-form-signin"] button[type="submit"]');
    await submitBtn.dblclick();
    await expect(page.getByRole('tab', { name: 'Create account' })).toBeDisabled();
    await expect(submitBtn).toBeDisabled();
    await expect(page.locator('[role="alert"]')).toBeVisible({ timeout: 10000 });
    expect(interceptedCount).toBe(1);
    await expect(page.getByRole('tab', { name: 'Create account' })).toBeEnabled();
    await page.unroute('**/api/auth/login');

    // 4. Forgot password link opens /forgot-password
    await page.getByRole('link', { name: /Forgot password/i }).click();
    await page.waitForURL(/\/forgot-password/, { timeout: 10000 });
    await page.goto('http://localhost:5174/?tab=signin', { waitUntil: 'domcontentloaded' });

    // 5. Privileged role registration stays blocked (always STUDENT)
    const privEmail = `priv.test.${Date.now()}@proctoriq.io`;
    const privRes = await request.post('http://localhost:4001/api/auth/register', {
      data: { fullName: 'Priv Test', email: privEmail, password: 'ProctorIQ#2026', role: 'ADMIN' },
    });
    expect(privRes.ok()).toBe(true);
    const privJson = await privRes.json();
    expect(privJson.data.user.role).toBe('STUDENT');

    // Filter out expected network-abort console error from the simulated API-down test
    const unexpectedErrors = consoleErrors.filter((e) => !/ERR_FAILED|Network Error|503|401/i.test(e));
    expect(unexpectedErrors).toEqual([]);

    await ctx.close();
  });

  test('Phase 6: mobile/desktop viewports (320..1920px), no curved panel on mobile, keyboard walkthrough, simulated mobile keyboard, reduced motion & axe a11y', async ({
    browser,
  }) => {
    test.setTimeout(180000);

    // 1. All 8 widths across dark & light: zero horizontal overflow, no curved edge on <1024px
    const widths = [320, 360, 390, 430, 768, 1024, 1366, 1920];
    for (const theme of ['dark', 'light'] as const) {
      for (const w of widths) {
        const h = w < 768 ? 844 : 900;
        const ctx = await browser.newContext({ viewport: { width: w, height: h } });
        const page = await ctx.newPage();
        await page.addInitScript((t) => localStorage.setItem('proctoriq-theme', t), theme);
        await page.goto('http://localhost:5174/?tab=signin', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(250);

        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflow, `Horizontal overflow at ${w}px ${theme}`).toBe(false);

        await page.getByRole('tab', { name: 'Create account' }).click();
        if (w < 1024) {
          await page.waitForTimeout(80);
          await expect(page.getByTestId('auth-curved-edge')).toHaveCount(0);
        }
        await page.waitForTimeout(w < 1024 ? 380 : 820);
        await expect(page.locator('#register-fullname')).toBeVisible();
        await ctx.close();
      }
    }

    // 2. Simulated mobile on-screen keyboard (reduced viewport height 390x420): submit button reachable
    const kbCtx = await browser.newContext({ viewport: { width: 390, height: 420 } });
    const kbPage = await kbCtx.newPage();
    await kbPage.goto('http://localhost:5174/?tab=register', { waitUntil: 'domcontentloaded' });
    const regSubmit = kbPage.getByRole('button', { name: /Provision Candidate Account/i });
    await regSubmit.scrollIntoViewIfNeeded();
    await expect(regSubmit).toBeVisible();
    await kbCtx.close();

    // 3. Keyboard-only tablist walkthrough (ArrowRight / ArrowLeft) & reduced motion
    const a11yCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    });
    const a11yPage = await a11yCtx.newPage();
    await a11yPage.goto('http://localhost:5174/?tab=signin', { waitUntil: 'domcontentloaded' });

    const signInTab = a11yPage.getByRole('tab', { name: 'Sign in' });
    const createTab = a11yPage.getByRole('tab', { name: 'Create account' });
    await expect(signInTab).toHaveAttribute('aria-selected', 'true');
    await expect(signInTab).toHaveAttribute('aria-controls', 'auth-panel-signin');
    await expect(createTab).toHaveAttribute('aria-controls', 'auth-panel-register');

    await signInTab.focus();
    await a11yPage.keyboard.press('ArrowRight');
    await expect(createTab).toBeFocused();
    await expect(createTab).toHaveAttribute('aria-selected', 'true');
    await expect(a11yPage.locator('#register-fullname')).toBeVisible();
    await expect(a11yPage.getByTestId('auth-curved-edge')).toHaveCount(0);

    await a11yPage.keyboard.press('ArrowLeft');
    await expect(signInTab).toBeFocused();
    await expect(signInTab).toHaveAttribute('aria-selected', 'true');
    await a11yCtx.close();

    // 4. Axe accessibility scan in both modes & themes
    for (const theme of ['dark', 'light'] as const) {
      for (const tab of ['signin', 'register'] as const) {
        const axeCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const axePage = await axeCtx.newPage();
        await axePage.addInitScript((t) => localStorage.setItem('proctoriq-theme', t), theme);
        await axePage.goto(`http://localhost:5174/?tab=${tab}`, { waitUntil: 'domcontentloaded' });
        await axePage.waitForTimeout(400);
        const results = await new AxeBuilder({ page: axePage }).analyze();
        expect(
          results.violations,
          `Axe violations on ${tab} (${theme}): ${JSON.stringify(results.violations.map((v) => v.id))}`
        ).toEqual([]);
        await axeCtx.close();
      }
    }
  });

  test('Phase 7: themes & all 5 accents mid-transition, FPS at 1x & 4x CPU throttle, long tasks, CLS & 50-switch memory/canvas loop', async ({
    browser,
  }) => {
    test.setTimeout(180000);
    const THEME_FRAMES_DIR = path.resolve(process.cwd(), 'docs/auth-animation/themes');
    fs.mkdirSync(THEME_FRAMES_DIR, { recursive: true });

    // 1. Mid-transition theme & accent switch + all 5 accents in dark & light
    const themeCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const themePage = await themeCtx.newPage();
    await themePage.addInitScript(() => {
      localStorage.setItem('proctoriq-theme', 'dark');
      localStorage.setItem('proctoriq-accent', 'indigo');
    });
    await themePage.goto('http://localhost:5174/?tab=signin', { waitUntil: 'domcontentloaded' });
    await themePage.waitForTimeout(400);

    for (const accent of ['indigo', 'cyan', 'emerald', 'amber', 'rose'] as const) {
      await themePage.evaluate((a) => document.documentElement.setAttribute('data-accent', a), accent);
      await themePage.getByRole('tab', { name: 'Create account' }).click();
      await themePage.waitForTimeout(260);
      if (accent === 'cyan' || accent === 'rose') {
        await themePage.screenshot({
          path: path.join(THEME_FRAMES_DIR, `mid_register_dark_${accent}.png`),
        });
      }
      await themePage.waitForTimeout(600);
      await expect(themePage.getByTestId('auth-curved-edge')).toHaveCount(0);
      await themePage.getByRole('tab', { name: 'Sign in' }).click();
      await themePage.waitForTimeout(850);
    }

    // Switch theme & accent mid-transition -> still settles cleanly with new theme/accent
    await themePage.getByRole('tab', { name: 'Create account' }).click();
    await themePage.waitForTimeout(220);
    await themePage.evaluate(() => {
      document.documentElement.classList.remove('dark');
      document.documentElement.classList.add('light');
      document.documentElement.setAttribute('data-accent', 'emerald');
    });
    await themePage.waitForTimeout(700);
    await expect(themePage.getByTestId('auth-curved-edge')).toHaveCount(0);
    await expect(themePage.locator('#register-fullname')).toBeVisible();
    await themePage.screenshot({
      path: path.join(THEME_FRAMES_DIR, `settled_light_emerald.png`),
    });
    await themeCtx.close();

    // 2. Performance measurement: 1x vs 4x CPU throttle (FPS, long tasks, CLS)
    const perfCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const perfPage = await perfCtx.newPage();
    await perfPage.addInitScript(() => {
      localStorage.setItem('proctoriq-theme', 'dark');
      (window as unknown as { __cls: number; __maxLongTask: number }).__cls = 0;
      (window as unknown as { __cls: number; __maxLongTask: number }).__maxLongTask = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as Array<PerformanceEntry & { hadRecentInput?: boolean; value?: number }>) {
          if (!e.hadRecentInput && e.value) (window as unknown as { __cls: number }).__cls += e.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
      try {
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            const cur = (window as unknown as { __maxLongTask: number }).__maxLongTask;
            if (e.duration > cur) (window as unknown as { __maxLongTask: number }).__maxLongTask = e.duration;
          }
        }).observe({ type: 'longtask', buffered: true });
      } catch {
        // longtask observer optional
      }
    });
    await perfPage.goto('http://localhost:5174/?tab=signin', { waitUntil: 'domcontentloaded' });
    await perfPage.locator('canvas').first().waitFor({ state: 'attached', timeout: 5000 }).catch(() => {});
    await perfPage.waitForTimeout(400);

    const measureTransitionFps = async () => {
      await perfPage.evaluate(() => {
        const w = window as unknown as { __rafCount: number; __rafActive: boolean };
        w.__rafCount = 0;
        w.__rafActive = true;
        const tick = () => {
          if (!w.__rafActive) return;
          w.__rafCount++;
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await perfPage.getByRole('tab', { name: 'Create account' }).click();
      await perfPage.waitForTimeout(800);
      return perfPage.evaluate(() => {
        const w = window as unknown as { __rafCount: number; __rafActive: boolean; __cls: number; __maxLongTask: number };
        w.__rafActive = false;
        return {
          fps: Math.round((w.__rafCount / 0.8) * 10) / 10,
          cls: Math.round(w.__cls * 10000) / 10000,
          maxLongTaskMs: Math.round(w.__maxLongTask * 10) / 10,
        };
      });
    };

    const perf1x = await measureTransitionFps();
    await perfPage.getByRole('tab', { name: 'Sign in' }).click();
    await perfPage.waitForTimeout(850);

    const cdp = await perfCtx.newCDPSession(perfPage);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const perf4x = await measureTransitionFps();
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });

    console.log('PHASE7_PERF_1X:', JSON.stringify(perf1x));
    console.log('PHASE7_PERF_4X:', JSON.stringify(perf4x));
    expect(perf1x.cls).toBeLessThanOrEqual(0.001);
    expect(perf4x.fps).toBeGreaterThanOrEqual(20);

    // 3. 50-switch memory & canvas stability loop
    const initialSnap = await perfPage.evaluate(() => {
      const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      return {
        heapMB: mem ? Math.round((mem.usedJSHeapSize / 1048576) * 100) / 100 : null,
        canvases: document.querySelectorAll('canvas').length,
      };
    });

    for (let i = 0; i < 25; i++) {
      await perfPage.getByRole('tab', { name: 'Sign in' }).click();
      await perfPage.waitForTimeout(45);
      await perfPage.getByRole('tab', { name: 'Create account' }).click();
      await perfPage.waitForTimeout(45);
    }
    await perfPage.waitForTimeout(900);

    const finalSnap = await perfPage.evaluate(() => {
      const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      const v = document.querySelector('[data-testid="auth-visual-section"]') as HTMLElement;
      return {
        heapMB: mem ? Math.round((mem.usedJSHeapSize / 1048576) * 100) / 100 : null,
        canvases: document.querySelectorAll('canvas').length,
        transform: getComputedStyle(v).transform,
        clipPath: getComputedStyle(v).clipPath,
        willChange: getComputedStyle(v).willChange,
      };
    });

    console.log('PHASE7_MEMORY_50_SWITCHES:', JSON.stringify({ initialSnap, finalSnap }));
    expect(finalSnap.canvases).toBeLessThanOrEqual(1);
    expect(finalSnap.transform).toBe('none');
    expect(finalSnap.clipPath).toBe('none');
    expect(finalSnap.willChange).toBe('auto');
    if (initialSnap.heapMB !== null && finalSnap.heapMB !== null) {
      expect(finalSnap.heapMB - initialSnap.heapMB).toBeLessThan(25);
    }

    await perfCtx.close();
  });
});
