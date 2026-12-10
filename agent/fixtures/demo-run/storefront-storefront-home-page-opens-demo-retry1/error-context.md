# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: demo/storefront.spec.ts >> storefront home page opens
- Location: tests/demo/storefront.spec.ts:5:5

# Error details

```
Error: page.goto: net::ERR_CONNECTION_REFUSED at https://www.saucedemo.com/
Call log:
  - navigating to "https://www.saucedemo.com/", waiting until "load"

```

# Test source

```ts
  1  | import { test, expect } from '../../src/fixtures';
  2  | 
  3  | test.skip(process.env.DEMO_FAILURES !== '1', 'Failure demo: set DEMO_FAILURES=1 to run');
  4  | 
  5  | test('storefront home page opens', async ({ page, loginPage }, testInfo) => {
  6  |   const origin = new URL(testInfo.project.use.baseURL ?? 'https://www.saucedemo.com').origin;
  7  |   // Every request to the site is refused, as if the server were down.
  8  |   await page.route(`${origin}/**`, (route) => route.abort('connectionrefused'));
  9  | 
> 10 |   await page.goto('/');
     |              ^ Error: page.goto: net::ERR_CONNECTION_REFUSED at https://www.saucedemo.com/
  11 | 
  12 |   await expect(loginPage.submit).toBeVisible();
  13 | });
  14 | 
```