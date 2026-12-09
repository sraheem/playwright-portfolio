# Walkthrough

How this project was built, one section per phase: what was built, why each design choice was made, the alternative that was rejected, and questions an interviewer might ask, with short answers.

The goal is that every line in this repo can be explained and defended.

---

## Week 1: Framework foundation (Nov 23)

### What was built

A Playwright + TypeScript framework with two test projects, run in GitHub Actions:

- `ui-chromium` runs browser tests against [Sauce Demo](https://www.saucedemo.com), a practice shop with login, cart and checkout.
- `api` runs HTTP tests against [Restful Booker](https://restful-booker.herokuapp.com), a public booking API with token auth. No browser is launched.

### File by file

**`playwright.config.ts`**
- Two projects, each with its own `baseURL` (overridable with `UI_BASE_URL` / `API_BASE_URL`, so the same suite can point at staging).
- `testIdAttribute: 'data-test'` because Sauce Demo uses `data-test`, not Playwright's default `data-testid`.
- CI-only behaviour: `retries: 2` (a test that passes on retry is flaky, which is the signal the triage agent uses later) and `forbidOnly` (a stray `test.only` can't silently skip the suite).
- Evidence on failure: trace on first retry, screenshot and video only on failure, so green runs stay fast.
- Three reporters: `list` for the console, `html` for people, `json` for the triage agent.
- Uses `HTTPS_PROXY` when it is set. Playwright's API client does not pick up a proxy on its own; on GitHub Actions the variable is unset and nothing changes.

**`src/pages/` (Page Object Model)**
- `LoginPage.ts`, `InventoryPage.ts`, `CartPage.ts`, `CheckoutPage.ts`: one class per screen. Locators are created in the constructor and actions are methods (`login()`, `addToCart()`, `fillInfo()`).
- A Playwright `Locator` is lazy: creating one does not search the page, and every use waits for the element automatically. That's why there are no explicit waits anywhere.
- `InventoryPage.item(name)` filters product cards by the name they contain, then finds the button inside that card. Chaining and filtering locators avoids brittle selectors like "the third button".

**`src/fixtures.ts`**
- Extends Playwright's `test` so page objects are injected by name: `async ({ loggedIn, cartPage }) => ...`.
- `loggedIn` depends on `loginPage` and `inventoryPage`, logs in as `standard_user`, checks the inventory page loaded, then hands the page to the test.
- A fixture only runs if a test asks for it.

**`src/data/users.ts`**
- Sauce Demo's public user names and shopper details in one place. The password is a published demo value, overridable by env var.

**`src/api/BookingClient.ts`**
- A typed wrapper over the API (`token`, `create`, `get`, `update`, `patch`, `delete`): the API equivalent of a page object.
- `newBooking(overrides)` is a test-data builder: a valid booking with only the fields a test cares about changed. Last names include a timestamp so data is unique per run.
- Passing no token sends no auth Cookie at all, so the "no token" case is a real test of missing auth.

**`tests/ui/login.spec.ts`**
- Happy path, locked-out user, and three invalid-login cases generated from a table (one line per new case, each a named test in the report).
- Auth guard: going straight to `/inventory.html` without logging in must show an error.

**`tests/ui/shopping.spec.ts`**
- Cart badge counts add and remove.
- Sorting checks the order of the actual prices, not just that the dropdown changed.
- End-to-end checkout also checks the subtotal ($29.99 + $9.99 = $39.98), so it tests business logic as well as navigation.
- Checkout validation: a missing postal code shows an error.

**`tests/api/booking.spec.ts`**
- Health check, create-and-read-back, a full create → update → patch → delete → 404 lifecycle, invalid token, no token, bad credentials.
- Every test creates its own booking. Restful Booker is shared with the whole internet, so a test that assumed booking #1 exists would break whenever someone else deleted it.
- Restful Booker returns 201 for DELETE and `/ping`. The tests assert what the API actually does, with a comment so nobody "fixes" it.

**`.github/workflows/playwright.yml`**
- Runs on push to `main`, on pull requests, nightly, and on demand.
- A matrix runs UI and API as separate parallel jobs; `fail-fast: false` keeps one failure from cancelling the other.
- `npm ci` installs exactly what the lockfile says. The browser install is skipped for the API job.
- The report upload uses `if: ${{ !cancelled() }}` so it still runs when tests fail, which is when the report matters most.

### Trade-offs rejected

- **`beforeEach` login in every spec file** instead of fixtures. It works, but setup gets copied between files and every test in a file pays for it even if it doesn't need it. Fixtures run only for the tests that ask for them.
- **CSS/XPath selectors.** Faster to write from DevTools, but they break whenever markup changes. Role and test-id locators break only when behaviour changes.
- **A single fixed booking ID for API tests.** Simpler, but the API is shared, so tests would fail for reasons that have nothing to do with the code.
- **Retries locally as well as in CI.** Retrying locally hides flakiness while you are writing the test, which is exactly when you want to see it.

### Interview questions

1. **Why fixtures instead of `beforeEach`?**
   Fixtures are composable and lazy: a test declares what it needs, it gets only that, and fixtures can build on each other (`loggedIn` uses `loginPage`). Setup lives in one place instead of being copied into every spec file.

2. **How do you keep API tests independent on a shared environment?**
   Each test creates the data it needs, with unique values, and never relies on records it didn't create. Tests can then run in parallel and in any order.

3. **Why don't your tests have explicit waits?**
   Playwright locators wait for elements to be actionable, and web-first assertions like `expect(locator).toHaveText()` retry until they pass or time out. Explicit sleeps make tests slower and still flaky.
