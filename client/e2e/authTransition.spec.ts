import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const PHASE = process.env.AUTH_CAPTURE_PHASE || 'after';
const BASE_DIR = path.resolve(process.cwd(), 'docs/auth-transition');
const BEFORE_DIR = path.join(BASE_DIR, 'before');
const AFTER_DIR = path.join(BASE_DIR, 'after');

test.describe('Auth Sign-in <-> Create-account Transition', () => {
  test('resting Sign-in screenshots (dark/light, 1440 & 390)', async ({ browser }) => {
    const outDir = PHASE === 'before' ? BEFORE_DIR : AFTER_DIR;
    fs.mkdirSync(outDir, { recursive: true });

    for (const theme of ['dark', 'light'] as const) {
      for (const vp of [
        { w: 1440, h: 900 },
        { w: 390, h: 844 },
      ]) {
        const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h } });
        const page = await ctx.newPage();
        await page.addInitScript((t) => localStorage.setItem('proctoriq-theme', t), theme);
        await page.goto('http://localhost:5174/?tab=signin', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(700);
        await page.screenshot({
          path: path.join(outDir, `signin_rest_${vp.w}_${theme}.png`),
        });
        await ctx.close();
      }
    }
  });

  test('swaps visual & form sides on Create account, captures mid-transition curved edge, handles rapid switching & reduced motion', async ({
    browser,
  }) => {
    test.skip(PHASE === 'before', 'Transition checks run after implementation');
    test.setTimeout(90000);
    fs.mkdirSync(AFTER_DIR, { recursive: true });

    for (const theme of ['dark', 'light'] as const) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      await page.addInitScript((t) => localStorage.setItem('proctoriq-theme', t), theme);
      await page.goto('http://localhost:5174/?tab=signin', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(500);

      // 1. Single WebGL canvas check
      const canvasCount = await page.locator('canvas').count();
      expect(canvasCount).toBeLessThanOrEqual(1);

      // 2. Resting Sign in positions: visual left, form right
      const visualEl = page.getByTestId('auth-visual-section');
      const formEl = page.getByTestId('auth-form-section');
      const visualSigninBox = await visualEl.boundingBox();
      const formSigninBox = await formEl.boundingBox();
      expect(visualSigninBox).not.toBeNull();
      expect(formSigninBox).not.toBeNull();
      expect(visualSigninBox!.x).toBeLessThan(formSigninBox!.x);

      // 3. Click Create account and capture mid-transition frame (~220ms) + resting Create account
      await page.getByRole('button', { name: 'Create account' }).click();
      await page.waitForTimeout(220);
      await page.screenshot({
        path: path.join(AFTER_DIR, `transition_mid_to_register_1440_${theme}.png`),
      });

      // Form input must be immediately usable (no artificial delay)
      const fullNameInput = page.locator('#register-fullname');
      await expect(fullNameInput).toBeVisible();
      await fullNameInput.fill('Immediate Type Test');
      await expect(fullNameInput).toHaveValue('Immediate Type Test');

      await page.waitForTimeout(650);
      await page.screenshot({
        path: path.join(AFTER_DIR, `register_rest_1440_${theme}.png`),
      });

      // 4. Resting Create account positions: form left, visual right
      const visualRegBox = await visualEl.boundingBox();
      const formRegBox = await formEl.boundingBox();
      expect(formRegBox!.x).toBeLessThan(visualRegBox!.x);
      expect(await page.locator('canvas').count()).toBeLessThanOrEqual(1);

      // 5. Rapid repeated switching (interruptible, always settles on target state)
      for (let i = 0; i < 4; i++) {
        await page.getByRole('button', { name: 'Sign in' }).click();
        await page.waitForTimeout(60);
        await page.getByRole('button', { name: 'Create account' }).click();
        await page.waitForTimeout(60);
      }
      await page.waitForTimeout(850);
      await expect(page.locator('#register-fullname')).toBeVisible();
      await expect(page.locator('#login-email')).toHaveCount(0);
      const finalFormRegBox = await formEl.boundingBox();
      const finalVisualRegBox = await visualEl.boundingBox();
      expect(finalFormRegBox!.x).toBeLessThan(finalVisualRegBox!.x);

      // Switch back to Sign in and verify settle
      await page.getByRole('button', { name: 'Sign in' }).click();
      await page.waitForTimeout(850);
      await expect(page.locator('#login-email')).toBeVisible();
      await expect(page.locator('#register-fullname')).toHaveCount(0);

      await ctx.close();
    }

    // 6. Reduced motion test
    const rmCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    });
    const rmPage = await rmCtx.newPage();
    await rmPage.goto('http://localhost:5174/?tab=signin', { waitUntil: 'domcontentloaded' });
    await rmPage.getByRole('button', { name: 'Create account' }).click();
    await expect(rmPage.locator('#register-fullname')).toBeVisible();
    await expect(rmPage.getByTestId('auth-curved-wipe')).toHaveCount(0);
    await rmCtx.close();
  });
});
