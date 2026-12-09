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

---

## Phase 1: Depth (Dec 9)

### What was built

| Task | Files |
| --- | --- |
| Lint and format | `eslint.config.mjs`, `.prettierrc.json`, `.prettierignore`, `checks` job in the workflow |
| Saved login state | `tests/setup/auth.setup.ts`, `src/auth.ts`, `setup` project, `inventory` fixture |
| Network mocking | `tests/ui/network-mocking.spec.ts`, contract test in `tests/api/booking.spec.ts` |
| Accessibility | `src/a11y.ts`, `tests/a11y/a11y.spec.ts`, `tests/a11y/baseline.json`, `a11y` project and CI job |
| Known product defects | `tests/ui/known-defects.spec.ts` |
| More coverage | `src/pages/MenuComponent.ts`, `src/pages/ProductPage.ts`, `tests/ui/navigation.spec.ts` |

The suite went from 16 to 32 tests (plus setup).

### 1.1 ESLint and Prettier

- **Type-aware linting.** `@typescript-eslint/no-floating-promises` is the most valuable rule in a Playwright repo. A missing `await` on `page.click()` means the test moves on before the click happens, which shows up as random, hard-to-debug failures. The linter turns it into a build error. Checked by planting a missing `await`: lint exits 1.
- **`eslint-plugin-playwright` recommended rules** catch Playwright-specific mistakes: tests with no assertions, `page.waitForTimeout`, focused tests. `expect-expect` is told that the page-object helpers `expectError` and `expectLoaded` count as assertions.
- **Warnings fail the build** (`--max-warnings 0`). A warning nobody has to fix gets ignored forever.
- **Prettier owns formatting** and `eslint-config-prettier` switches off ESLint's style rules so the two never argue. Markdown is excluded so the plan documents keep their hand formatting.
- **A separate `checks` job runs first.** The test jobs `need` it, so a lint error fails in about 30 seconds without spending browser minutes.
- **TypeScript pinned to 6.0.** typescript-eslint supports TypeScript up to 6.0, not 7. Pinning keeps type-aware lint rules. The alternative, dropping type-aware rules to stay on 7, would lose the missing-`await` check.

### 1.2 Saved login state (storageState)

- A `setup` project logs in once and saves cookies and localStorage to `.auth/standard.json` (gitignored). `ui-chromium` and `a11y` list it under `dependencies`, so it always runs first, and use the file as their starting `storageState`.
- Tests about logging in opt out with `test.use({ storageState: LOGGED_OUT })`.
- The new `inventory` fixture opens `/inventory.html` with the saved session. The `loggedIn` fixture still logs in through the UI, for tests where the login is part of what's being tested.

**Measured, not assumed.** On Sauce Demo this made the UI suite about 1 second *slower*: 9.2 s → 11.0 s with one worker, 6.2 s → 7.2 s in parallel. Sauce Demo's login is a client-side route change, so it costs about the same as the full page load needed to open `/inventory.html` directly, and the setup project adds a fixed cost.

It's kept because:
- On a real app, login is often SSO, MFA or a slow backend call taking seconds. storageState pays that once instead of once per test.
- It separates "can a user log in?" (tested once, in `login.spec.ts`) from "can a logged-in user check out?" A login bug then fails one place, not every test.

**When to use which:**
- storageState for tests that need a logged-in user but aren't about login.
- A UI login fixture when the login flow itself, or what happens straight after it, is under test.
- An API login (POST to the auth endpoint, then save the cookies) when the UI login is slow and the app has an auth API. Sauce Demo has none.

### 1.3 Network mocking

- **Images blocked.** `page.route` aborts every image request, then the test checks the product list and the cart still work. It also checks that images *were* blocked, so the test can't pass by accident if image URLs change. This is a resilience test: a CDN outage shouldn't break checkout.
- **Stubbed API.** `route.fulfill` answers a browser `fetch` to the booking API with a canned body (200, then a 503). Playwright's API client (`request`) is not intercepted by `page.route`, so stubbing has to happen on browser traffic.
- **Keeping the stub honest.** The stub is typed as `Booking`, the same type the real API tests use, and a contract test checks that the real API returns exactly those fields. If the real API adds or renames a field, the contract test fails and the stub gets updated. Without that, a stub can drift until the mocked tests pass against an API that no longer exists.

**Why mock, and when not to:**
- Mock to test states you can't trigger on demand (503s, timeouts, empty lists), to isolate the UI from a flaky dependency, or to make tests fast and deterministic.
- Don't mock the thing you're actually testing, and don't let mocked tests replace end-to-end coverage: they prove the UI handles a response, not that the real backend sends it.

### 1.4 Accessibility

- `@axe-core/playwright` scans four pages with the WCAG 2.0/2.1 A and AA rules (AODA requires WCAG 2.0 AA), plus axe's best-practice rules.
- **Baseline.** Each violation becomes a key, rule id plus element target, and today's keys are committed in `tests/a11y/baseline.json`. A scan fails only on keys that aren't in the baseline. Keys in the baseline that are no longer found are reported as an annotation, so the baseline can be tightened. `npm run a11y:baseline` re-records it on purpose, and the diff shows exactly what changed.
- **What was found.** No automated WCAG A/AA violations. Two best-practice issues (no `<h1>` on any page; the login logo outside a landmark), and one `color-contrast` check axe marked "incomplete", meaning a person has to look. The work plan expected WCAG violations; the honest result is recorded instead.
- **Checked both ways.** A planted image with no `alt` text is caught, so a clean result isn't a broken scanner. Removing one entry from the baseline makes the scan fail with a readable message.
- The four scans run in order in one worker (`mode: 'default'`) because they share the baseline file when re-recording.

### 1.5 Known product defects

- Four tests assert the *correct* behaviour for `problem_user` and `error_user` and are marked `test.fail()` with the defect named.
- `test.fail()` passes on *any* failure, including a typo in a locator. Two safeguards:
  - Every step before the defect has a normal assertion (cart badge says 1, URL is step two), so a broken locator fails earlier, on a different line.
  - Each test was confirmed to fail on its defect line, and to pass for `standard_user` with the marker removed.
- If a defect is ever fixed, the test unexpectedly passes and the run goes red, prompting someone to remove the marker.
- Defect assertions use a 2-second timeout so expected failures don't each wait the default 5 seconds.

### 1.6 More coverage

- **Logout** also visits `/inventory.html` afterwards: the session has to be gone, not just the page changed.
- **Product detail** reads the name and price from a card, opens it, and compares. Comparing to the source avoids hard-coding catalogue data.
- **Cart survives reload** checks that the cart is persisted (Sauce Demo uses localStorage).
- **Reset app state** empties the cart.
- `MenuComponent` is a page object for a component, not a page, because the burger menu appears on every logged-in screen.

### Open issue

During one full run, `product detail page matches the product card` failed once. It then passed alone, in three full runs, and in a stress run of 85 tests. The error output was overwritten before it was captured, so the cause is unknown. It hasn't been patched blindly. Phase 2's run history and the Phase 3 flaky-test report are designed to catch exactly this.

### Trade-offs rejected

- **Dropping type-aware lint to stay on TypeScript 7.** Newer compiler, but it loses the rule that catches missing `await`s.
- **Failing on every accessibility violation.** Strict, but known issues would block every run until fixed, and people would switch the check off. A baseline makes new regressions visible without blocking on old debt.
- **Inventing a WCAG violation to match the plan.** The point of the scan is an accurate result.
- **Skipping known defects instead of `test.fail()`.** A skipped test says nothing; an expected failure documents the bug and alerts when it's fixed.

### Interview questions

1. **Why does your linter treat a missing `await` as an error?**
   In Playwright almost every action returns a promise. Without `await`, the test moves on before the action finishes, so it fails at random or, worse, passes without checking anything. `no-floating-promises` catches it before the code runs.

2. **storageState made your suite slower. Why keep it?**
   On this demo site login is nearly instant, so there's nothing to save. I measured it rather than assuming. I kept it because on real apps login is the slow part, and because it separates login coverage from everything else: one login bug fails one test, not fifty.

3. **How do you add accessibility checks to a product that already has violations?**
   Record today's violations as a baseline and fail only on new ones, matched on rule and element. The team can fix old issues over time while every new regression is caught. Automated scans find only part of WCAG, so keyboard and screen-reader checks stay manual.
