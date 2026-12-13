import { test, expect } from '@playwright/test';
import path from 'node:path';

const ARTIFACTS_DIR =
  'C:/Users/sujan/.gemini/antigravity/brain/9a5f86d1-d95b-4730-9c51-878d7f4f5dd4';

test.describe('Numbers Styleguide & Shared Numeric Components', () => {
  test('renders extreme values without clipping and syncs single state across dark, light, and 390px', async ({
    browser,
  }) => {
    const viewports = [
      { name: 'dark_1440', w: 1440, h: 900, theme: 'dark' as const },
      { name: 'light_1440', w: 1440, h: 900, theme: 'light' as const },
      { name: 'dark_390', w: 390, h: 844, theme: 'dark' as const },
    ];

    for (const vp of viewports) {
      const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h } });
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });

      await page.addInitScript((t) => localStorage.setItem('proctoriq-theme', t), vp.theme);
      await page.goto('http://localhost:5174/styleguide/numbers', {
        waitUntil: 'domcontentloaded',
      });
      await expect(page.getByText('NumberField (Units, Precision & Extreme Bounds)')).toBeVisible({
        timeout: 15000,
      });
      await page.waitForTimeout(400);

      // Assert zero horizontal page overflow and zero clipping on every numeric spinbutton / badge / timer
      const check = await page.evaluate(() => {
        const docOverflow =
          document.documentElement.scrollWidth > document.documentElement.clientWidth;
        const spins = Array.from(
          document.querySelectorAll('input[role=spinbutton]')
        ) as HTMLInputElement[];
        const spinStats = spins.map((el) => ({
          val: el.value,
          w: el.getBoundingClientRect().width,
          clientW: el.clientWidth,
          scrollW: el.scrollWidth,
        }));
        const timer = document.querySelector('[data-testid="timer-display-sample"]') as HTMLElement;
        return {
          docOverflow,
          spinStats,
          timerClipped: timer ? timer.scrollWidth > timer.clientWidth + 1 : true,
        };
      });

      expect(check.docOverflow).toBe(false);
      expect(check.timerClipped).toBe(false);
      for (const s of check.spinStats) {
        expect(s.w).toBeGreaterThanOrEqual(40);
        expect(s.scrollW).toBeLessThanOrEqual(s.clientW + 1);
      }

      if (vp.name === 'dark_1440') {
        // Test SliderField single-state sync (slider + stepper + readout)
        const candSlider = page.locator('input[aria-label="CANDIDATES (N) slider"]');
        const candSpin = page.locator('input[aria-label="CANDIDATES (N)"]');
        await candSlider.fill('45');
        await expect(candSpin).toHaveValue('45');
        await expect(page.getByText('45 students', { exact: true })).toBeVisible();

        // Test Stepper buttons and typed blur clamping
        const negField = page.locator('input[aria-label="Negative Penalty"]');
        await negField.click();
        await negField.fill('200');
        await negField.blur();
        await expect(negField).toHaveValue('0 pts');
      }

      await page.screenshot({
        path: path.join(ARTIFACTS_DIR, `numbers_styleguide_${vp.name}.png`),
      });
      expect(errors).toEqual([]);
      await ctx.close();
    }
  });
});
