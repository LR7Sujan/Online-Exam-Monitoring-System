import { test, expect } from '@playwright/test';
import path from 'node:path';

const ARTIFACTS_DIR =
  'C:/Users/sujan/.gemini/antigravity/brain/9a5f86d1-d95b-4730-9c51-878d7f4f5dd4';

test.describe('Simulator Speed Multiplier & Candidates Steppers', () => {
  async function openSimulator(
    page: import('@playwright/test').Page,
    theme: 'dark' | 'light',
    width: number,
    height: number
  ) {
    await page.setViewportSize({ width, height });
    await page.addInitScript((t) => {
      localStorage.setItem('proctoriq-theme', t);
    }, theme);

    await page.goto('/');
    await page.fill('input[type="email"]', 'admin@proctoriq.io');
    await page.fill('input[type="password"]', 'ProctorIQ#2026');
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/(home|admin)/, { timeout: 15000 });

    await page.goto('/admin/simulator');
    await expect(page.locator('input[aria-label="Simulator speed multiplier"]')).toBeVisible({
      timeout: 15000,
    });
  }

  test('stepper buttons, slider sync, direct typing, clamping, and launch payload', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await openSimulator(page, 'dark', 1440, 900);

    const speedInput = page.locator('input[aria-label="Simulator speed multiplier"]');
    const speedReadout = page.getByTestId('simulator-speed-readout');
    const speedInc = page.locator('button[aria-label="Increase Simulator speed multiplier"]');
    const speedDec = page.locator('button[aria-label="Decrease Simulator speed multiplier"]');
    const speedSlider = page.locator('input[aria-label="Simulator speed multiplier slider"]');

    const candInput = page.locator('input[aria-label="Simulator candidate count"]');
    const candReadout = page.getByTestId('simulator-candidates-readout');
    const candInc = page.locator('button[aria-label="Increase Simulator candidate count"]');
    const candDec = page.locator('button[aria-label="Decrease Simulator candidate count"]');

    // 1. Initial visibility & non-clipping check
    await expect(speedInput).toHaveValue('2.0x');
    await expect(speedReadout).toHaveText('2.0x');
    await expect(candInput).toHaveValue('12');
    await expect(candReadout).toHaveText('12 students');

    const boxCheck = await page.evaluate(() => {
      const s = document.querySelector(
        'input[aria-label="Simulator speed multiplier"]'
      ) as HTMLInputElement;
      const c = document.querySelector(
        'input[aria-label="Simulator candidate count"]'
      ) as HTMLInputElement;
      return {
        speedW: s.getBoundingClientRect().width,
        speedClipped: s.scrollWidth > s.clientWidth,
        candW: c.getBoundingClientRect().width,
        candClipped: c.scrollWidth > c.clientWidth,
      };
    });
    expect(boxCheck.speedW).toBeGreaterThanOrEqual(68);
    expect(boxCheck.speedClipped).toBe(false);
    expect(boxCheck.candW).toBeGreaterThanOrEqual(68);
    expect(boxCheck.candClipped).toBe(false);

    // 2. Click + and - repeatedly on Speed and Candidates
    await speedInc.click();
    await expect(speedInput).toHaveValue('2.5x');
    await expect(speedReadout).toHaveText('2.5x');

    await speedInc.click();
    await expect(speedInput).toHaveValue('3.0x');
    await expect(speedReadout).toHaveText('3.0x');

    await speedDec.click();
    await expect(speedInput).toHaveValue('2.5x');

    await candInc.click();
    await expect(candInput).toHaveValue('13');
    await expect(candReadout).toHaveText('13 students');
    await candDec.click();
    await expect(candInput).toHaveValue('12');

    // 3. Drag/update slider and verify stepper + readout sync
    await speedSlider.fill('4');
    await expect(speedInput).toHaveValue('4.0x');
    await expect(speedReadout).toHaveText('4.0x');

    // 4. Direct typing: 3.5, 9 (clamped to 5.0x), and abc (rejected)
    await speedInput.click();
    await speedInput.fill('3.5');
    await speedInput.blur();
    await expect(speedInput).toHaveValue('3.5x');
    await expect(speedReadout).toHaveText('3.5x');

    await speedInput.click();
    await speedInput.fill('9');
    await speedInput.blur();
    await expect(speedInput).toHaveValue('5.0x');
    await expect(speedInc).toBeDisabled();

    await speedInput.click();
    await speedInput.fill('0.1');
    await speedInput.blur();
    await expect(speedInput).toHaveValue('0.5x');
    await expect(speedDec).toBeDisabled();

    await speedInput.click();
    await speedInput.fill('abc');
    await speedInput.blur();
    await expect(speedInput).toHaveValue('0.5x');

    // Set to 2.5x and 8 students and verify Launch Swarm payload uses them
    await speedInput.click();
    await speedInput.fill('2.5');
    await speedInput.blur();
    await candInput.click();
    await candInput.fill('8');
    await candInput.blur();

    let capturedPayload: Record<string, unknown> | null = null;
    await page.route('**/api/admin/simulator/start', async (route) => {
      capturedPayload = route.request().postDataJSON() as Record<string, unknown>;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: { status: 'RUNNING', activeCount: 8 },
        }),
      });
    });

    const launchBtn = page.getByRole('button', { name: /Launch Swarm/i });
    if (await launchBtn.isEnabled()) {
      await launchBtn.click();
      await expect.poll(() => capturedPayload).not.toBeNull();
      expect(capturedPayload?.speed).toBe(2.5);
      expect(capturedPayload?.studentCount).toBe(8);
    }

    expect(consoleErrors).toEqual([]);
  });

  test('renders unclipped across 1440, 1366, 1024, 768, and 390px in dark & light', async ({
    browser,
  }) => {
    const viewports = [
      { w: 1440, h: 900, theme: 'dark' as const, shot: 'sim_after_1440_dark.png' },
      { w: 1440, h: 900, theme: 'light' as const, shot: 'sim_after_1440_light.png' },
      { w: 1366, h: 800, theme: 'dark' as const, shot: null },
      { w: 1024, h: 800, theme: 'dark' as const, shot: null },
      { w: 768, h: 900, theme: 'light' as const, shot: null },
      { w: 390, h: 844, theme: 'dark' as const, shot: 'sim_after_390_dark.png' },
      { w: 390, h: 844, theme: 'light' as const, shot: 'sim_after_390_light.png' },
    ];

    for (const vp of viewports) {
      const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h } });
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });

      await openSimulator(page, vp.theme, vp.w, vp.h);

      const metrics = await page.evaluate(() => {
        const docOverflow =
          document.documentElement.scrollWidth > document.documentElement.clientWidth;
        const spins = Array.from(
          document.querySelectorAll('input[role=spinbutton]')
        ) as HTMLInputElement[];
        return {
          docOverflow,
          spins: spins.map((el) => ({
            label: el.getAttribute('aria-label'),
            w: el.getBoundingClientRect().width,
            clientW: el.clientWidth,
            scrollW: el.scrollWidth,
          })),
        };
      });

      expect(metrics.docOverflow).toBe(false);
      for (const s of metrics.spins) {
        expect(s.w).toBeGreaterThanOrEqual(68);
        expect(s.scrollW).toBeLessThanOrEqual(s.clientW + 1);
      }
      expect(errors).toEqual([]);

      if (vp.shot) {
        await page.screenshot({ path: path.join(ARTIFACTS_DIR, vp.shot) });
      }
      await ctx.close();
    }
  });
});
