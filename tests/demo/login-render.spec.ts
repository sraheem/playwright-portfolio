import { test, expect } from '../../src/fixtures';

test.skip(process.env.DEMO_FAILURES !== '1', 'Failure demo: set DEMO_FAILURES=1 to run');

test('login form renders promptly', async ({ page, loginPage }, testInfo) => {
  // The app's script bundle is slow on the first attempt only, the way a cold
  // CDN cache or a busy CI runner is slow once and fine on the retry.
  // eslint-disable-next-line playwright/no-conditional-in-test -- branching on the retry is the point
  const bundleDelayMs = testInfo.retry === 0 ? 3_000 : 0;
  await page.route('**/assets/*.js', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, bundleDelayMs));
    await route.continue();
  });

  await page.goto('/', { waitUntil: 'commit' });

  await expect(loginPage.submit).toBeVisible({ timeout: 2_000 });
});
