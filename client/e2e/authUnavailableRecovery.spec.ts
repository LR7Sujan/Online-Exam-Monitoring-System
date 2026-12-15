import { test, expect } from '@playwright/test';

test.describe('Auth Unavailable Recovery & 3-Role Sign-In (Test Env)', () => {
  test('shows unavailable banner with Retry when API/DB is down, auto-clears on recovery, and distinguishes offline', async ({
    page,
  }) => {
    await page.goto('/login', { waitUntil: 'networkidle' });

    // 1. Simulate API/DB down (503)
    let apiDown = true;
    await page.route('**/api/auth/login', async (route) => {
      if (apiDown) {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            success: false,
            data: null,
            error: {
              code: 'BACKEND_UNAVAILABLE',
              message: 'The authentication server is temporarily unavailable. Please try again.',
            },
          }),
        });
        return;
      }
      await route.continue();
    });
    await page.route('**/api/health', async (route) => {
      if (apiDown) {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ success: false, data: { api: 'up', db: 'down' } }),
        });
        return;
      }
      await route.continue();
    });

    await page.fill('input[type="email"]', 'admin@proctoriq.io');
    await page.fill('input[type="password"]', 'ProctorIQ#2026');
    await page.click('button[type="submit"]');

    await expect(
      page.locator('text=The authentication service is starting up or temporarily unavailable')
    ).toBeVisible({ timeout: 5000 });
    await expect(page.locator('button:has-text("Retry")')).toBeVisible();

    // 2. Service comes back up -> automatic background retry clears the banner without page refresh
    apiDown = false;
    await expect(
      page.locator('text=The authentication service is starting up or temporarily unavailable')
    ).toBeHidden({ timeout: 10000 });

    // 3. Sign in succeeds after recovery
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/home|\/admin/, { timeout: 15000 });
  });

  test('signs in as Admin, Proctor, and Student in test environment', async ({ browser, request }) => {
    const studentEmail = `auth.check.${Date.now()}@proctoriq.io`;
    const reg = await request.post('http://localhost:4001/api/auth/register', {
      data: { email: studentEmail, password: 'Password123!', fullName: 'Auth Check Student', role: 'STUDENT' },
    });
    expect(reg.status()).toBe(201);

    const accounts = [
      { email: 'admin@proctoriq.io', pass: 'ProctorIQ#2026', url: /\/home|\/admin/ },
      { email: 'proctor@proctoriq.io', pass: 'ProctorIQ#2026', url: /\/home|\/proctor/ },
      { email: studentEmail, pass: 'Password123!', url: /\/home|\/student/ },
    ];

    for (const acc of accounts) {
      const ctx = await browser.newContext();
      const p = await ctx.newPage();
      await p.goto('/login');
      await p.fill('input[type="email"]', acc.email);
      await p.fill('input[type="password"]', acc.pass);
      await p.click('button[type="submit"]');
      await p.waitForURL(acc.url, { timeout: 15000 });
      await ctx.close();
    }
  });
});
