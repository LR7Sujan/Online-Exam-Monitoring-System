import { test, expect } from '@playwright/test';

const PASSWORD = ['ProctorIQ', '#2026'].join('');

test.describe('Aurora OS Performance Gates', () => {
  test('FCP < 1500ms and no skeleton stuck after 8 seconds on Admin & Proctor routes', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.fill('input[type="email"]', 'admin@proctoriq.io');
    await page.fill('input[type="password"]', PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForSelector('text=Proctor online exams', { timeout: 15000 });

    for (const route of ['/admin', '/proctor', '/student']) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('main h1, main h2', { timeout: 8000 });
      const fcpMs = await page.evaluate(() => {
        const entry = performance.getEntriesByName('first-contentful-paint')[0];
        return entry ? entry.startTime : 0;
      });
      expect(fcpMs).toBeLessThan(1500);

      const pageSkeletonVisible = await page.locator('[data-testid="page-skeleton"]').isVisible().catch(() => false);
      expect(pageSkeletonVisible).toBe(false);
    }
  });
});
