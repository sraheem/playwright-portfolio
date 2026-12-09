import { test, expect } from '../../src/fixtures';

test.skip(process.env.DEMO_FAILURES !== '1', 'Failure demo: set DEMO_FAILURES=1 to run');

test('storefront home page opens', async ({ page, loginPage }, testInfo) => {
  const origin = new URL(testInfo.project.use.baseURL ?? 'https://www.saucedemo.com').origin;
  // Every request to the site is refused, as if the server were down.
  await page.route(`${origin}/**`, (route) => route.abort('connectionrefused'));

  await page.goto('/');

  await expect(loginPage.submit).toBeVisible();
});
