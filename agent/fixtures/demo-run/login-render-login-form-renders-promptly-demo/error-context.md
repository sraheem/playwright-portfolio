# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: demo/login-render.spec.ts >> login form renders promptly
- Location: tests/demo/login-render.spec.ts:5:5

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByTestId('login-button')
Expected: visible
Timeout: 2000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByTestId('login-button') with timeout 2000ms
  - waiting for getByTestId('login-button')

```

# Test source

```ts
  1  | import { test, expect } from '../../src/fixtures';
  2  | 
  3  | test.skip(process.env.DEMO_FAILURES !== '1', 'Failure demo: set DEMO_FAILURES=1 to run');
  4  | 
  5  | test('login form renders promptly', async ({ page, loginPage }, testInfo) => {
  6  |   // The app's script bundle is slow on the first attempt only, the way a cold
  7  |   // CDN cache or a busy CI runner is slow once and fine on the retry.
  8  |   // eslint-disable-next-line playwright/no-conditional-in-test -- branching on the retry is the point
  9  |   const bundleDelayMs = testInfo.retry === 0 ? 3_000 : 0;
  10 |   await page.route('**/assets/*.js', async (route) => {
  11 |     await new Promise((resolve) => setTimeout(resolve, bundleDelayMs));
  12 |     await route.continue();
  13 |   });
  14 | 
  15 |   await page.goto('/', { waitUntil: 'commit' });
  16 | 
> 17 |   await expect(loginPage.submit).toBeVisible({ timeout: 2_000 });
     |                                  ^ Error: expect(locator).toBeVisible() failed
  18 | });
  19 | 
```