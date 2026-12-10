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

---

## Phase 2: Failure demo and run history (Dec 9)

### What was built

| Task | Files |
| --- | --- |
| Failure demo suite | `tests/demo/*.spec.ts`, `tests/demo/README.md`, `demo` project in `playwright.config.ts` |
| Manual demo trigger | `demo_failures` input on `workflow_dispatch` in `.github/workflows/playwright.yml` |
| Run history | `scripts/record-run.ts`, `scripts/publish-history.sh`, `history` job in the workflow |

### 2.1 Failure demo suite

The triage agent (Phase 3) needs real failures to work on, and they have to be reproducible on demand. The demo suite produces one of each kind:

| Test | Kind | How it fails |
| --- | --- | --- |
| `sorting.spec.ts` | Product bug | Asserts that `problem_user` can sort by price. The sort is broken for that user, so it fails with `expected "$7.99", received "$29.99"`. Unlike the Phase 1 tests, there's no `test.fail()`, so it looks like a real regression. |
| `cart-badge.spec.ts` | Test bug | The locator has a typo, `shopping-cart-badges`. The badge is on the page; the page snapshot in the failure shows it with the right id. |
| `login-render.spec.ts` | Flaky | On the first attempt only (`testInfo.retry === 0`), `page.route` delays the app's script bundle by 3 seconds, so the login button doesn't render within the 2-second assertion. The retry has no delay and passes. |
| `storefront.spec.ts` | Environment | `page.route` refuses every request to the site, so `page.goto` fails with `net::ERR_CONNECTION_REFUSED`, as it would during an outage. |

Design choices:

- **Off by default.** Each file starts with `test.skip(process.env.DEMO_FAILURES !== '1', ...)`. A normal run lists the four tests as skipped, so nobody wonders where they went, and CI stays green. The lint rule against skipped tests now allows a conditional skip with a reason (`allowConditional`), which is the pattern for opt-in suites.
- **Its own project.** A `demo` project with `retries: 1`, locally and in CI. Locally the suite would otherwise run with no retries, and the flaky test could never pass on a retry. No `setup` dependency: the tests log in themselves, so the demo doesn't rely on the saved session.
- **The flaky test is realistic, not random.** A random failure would make the demo itself unreliable. Instead it reproduces a real flake pattern (a slow script bundle on a cold cache) on attempt one only. The failure message is the same timeout a real flake would give.
- **The category is not in the code.** Phase 3 sends the test's source to Claude. A title like "product bug: sorting" or a comment saying "this is a test bug" would hand the classifier the answer, and the evals in Phase 4 would measure nothing. Titles describe what the test checks, and the mapping lives in `tests/demo/README.md`. The flaky test's retry check is visible in the code, which is fair: in real life that signal comes from the run (failed, then passed), not the source.
- **One `eslint-disable` line.** The flaky test needs a conditional on `testInfo.retry`, which the Playwright lint rules flag. It's disabled on that one line with a reason, not for the file.

**Checked:** `DEMO_FAILURES=1 npx playwright test tests/demo` gives 3 failed and 1 flaky locally, each failing on the intended line with the intended error. Without the variable, all 4 are skipped.

### 2.2 Manual demo trigger

- `workflow_dispatch` has a boolean input, `demo_failures`. Ticking it does two things: it adds `demo` to the test matrix, and it sets `DEMO_FAILURES=1` for the test jobs.
- The matrix is built with `fromJSON(inputs.demo_failures && '[..., "demo"]' || '[...]')`. On push, pull request and schedule events `inputs` is empty, so the matrix is the usual three projects.
- A demo run still runs the real suites. That's what a real red run looks like: mostly passes, a few failures, and the triage summary has to pick out the failures.

### 2.3 Run history

After every CI run, a `history` job:

1. Downloads every test job's artifact (`playwright-report-*`), each with its own `results.json`.
2. Runs `scripts/record-run.ts`, which merges them into one JSON line: run id and attempt, commit SHA, branch, event, a `demo` flag, the start time, counts, and every test's status (`expected`, `unexpected`, `flaky` or `skipped`, Playwright's own words). Tests are keyed `project › file › describe › title`.
3. Appends the line to `history/runs.jsonl` on the `ci-history` branch and keeps the newest 60 lines.

Design choices:

- **A branch, not artifacts.** Artifacts expire (14 days here), have to be downloaded one run at a time through the API, and can't be read in a browser. A branch is visible on GitHub, free, and every run is a commit, so `git log -p` shows exactly what changed between runs. The cost is noisy commits, which is why it's a separate orphan branch that never merges into `main`.
- **One line per run, not per job.** CI runs one job per project. Merging the reports gives one record of the whole run, which is what "was this test flaky in run N?" needs.
- **Not keyed by line number.** Keys use titles, not line numbers, so adding a test above another doesn't make its history look like a new test.
- **The `demo` flag.** Demo runs fail on purpose. They're recorded (the history should be complete) but flagged, so the flaky report in Phase 3 can leave them out.
- **Runs even when tests fail.** `if: !cancelled()` overrides the default "only if everything before passed". Failed runs are the most important ones to record. The exception is a run where the tests never started (the `checks` job failed and the matrix was skipped): there is nothing to record, and a second red job would only confuse.
- **The tested commit, not the merge commit.** On pull requests, `GITHUB_SHA` is a temporary merge commit that changes whenever `main` moves. The job records the PR's head commit instead, so "passed and failed on the same SHA" (Phase 3's flake signal) means the same code.
- **Concurrent runs.** Two runs can finish together and both push. The script retries up to 5 times, each time rebuilding its line on top of the other run's commit, so neither line is lost. A `concurrency` group was considered and rejected: GitHub keeps only one pending job per group and cancels the others, which would drop history lines.
- **Re-runs replace, not duplicate.** A re-run of the same run attempt replaces its earlier line.
- **Same test in two jobs.** The `setup` project runs in both the `ui-chromium` and `a11y` jobs, so the same key appears twice. The worse status wins (failed beats flaky beats passed), so a setup failure in one job can't be hidden by a pass in the other.
- **Least privilege.** The workflow is now `contents: read` at the top, and only the `history` job gets `contents: write`. PRs from forks skip the job, because their token can't push.
- **Bot identity.** History commits are made by `github-actions[bot]`, not a person, so they're clearly machine-written.
- **`tsx`** runs the TypeScript script directly. Phase 3 needs it for the agent anyway.

**Checked locally** against a throwaway bare repository: the branch is created on first use; two runs give two lines; a push that loses a race (simulated with a git hook that pushes another run's line first) is retried and keeps both lines; 65 runs are trimmed to the newest 60.

**Checked in CI** with a manual demo run on this branch (run 48433750150): the `demo` job failed with 3 failed and 1 flaky, the other three jobs passed, and the `history` job created the `ci-history` branch with its first line (37 tests, `demo: true`).

### Finding: the Phase 1 flaky test, caught

That first history line had a second flaky test that wasn't part of the demo: `product detail page matches the product card`, the one that failed once during Phase 1 and couldn't be reproduced. This time the error was kept:

```
Error: strict mode violation: getByTestId('inventory-item-name') resolved to 6 elements
  > 21 |     await expect(productPage.name).toHaveText(name);
```

The cause is a **test bug**: `ProductPage.name` uses `getByTestId('inventory-item-name')`, the same id as the name on each of the six inventory cards. Sauce Demo changes the URL before the product list unmounts, so for a few milliseconds after `toHaveURL` passes, the locator matches six elements. A strict-mode violation fails straight away instead of retrying, which is why it took the run about 0.5 s and happens rarely.

It is deliberately **not fixed in this phase**. It's a real, recorded flake for the Phase 3 flaky report to find. The fix is to scope the product page locators to the detail container, or wait for the inventory list to be gone before asserting.

### Trade-offs rejected

- **Random flakiness (`Math.random() < 0.5`).** Shows flakiness, but the demo then fails or passes by chance. Failing on attempt one only is deterministic.
- **Storing history in artifacts or a database.** Artifacts expire and aren't browsable; a database is something to host and pay for. A git branch is enough for 60 lines.
- **Recording only `main` runs.** Cleaner history, but flaky tests show up on PR branches too, and fewer runs means slower detection. Branch and event are recorded, so the reader can filter.
- **Putting the category in test titles.** Easier to read, but it would leak the answer to the classifier.

### Interview questions

1. **How do you make a flaky test on purpose without making the demo itself flaky?**
   Make it fail deterministically on the first attempt and pass on the retry, using `testInfo.retry`. It delays the app's script bundle once, which is a real cause of flakes. Playwright reports it as "flaky", which is exactly what the triage agent should recognise.

2. **Why keep run history on a git branch?**
   It's free, visible in the browser, and each run is a diff. Artifacts expire and have to be downloaded one by one. The trade-off is commit noise, so it's an orphan branch that never merges. At larger scale I'd move to a database or a test analytics service.

3. **Two CI runs finish at the same moment. What happens to the history?**
   Both try to push. One wins; the other's push is rejected, so it fetches the new branch, re-applies its line on top and pushes again, up to five times. I tested it by forcing a race with a git hook. I didn't use a concurrency group because GitHub cancels queued jobs in a group, which would silently drop runs.

## Phase 3: Claude failure-triage agent (Dec 10)

### What was built

When a CI run fails, a `triage` job writes a report into the GitHub Actions job summary: one line per failure with a category (product bug, test bug, flaky, environment), a confidence, the evidence and a suggested fix, plus a section of flaky tests found in the run history.

```
results.json (one per CI job) ──► parse.ts ──► rules.ts ──► classify.ts (Claude, only if no rule fired)
history/runs.jsonl (ci-history) ──► flaky.ts ─────────────────────────────┐
                                              triage.ts ──► report.ts ──► $GITHUB_STEP_SUMMARY
```

| File | Job |
| --- | --- |
| `agent/src/parse.ts` | Reads the JSON report(s) and returns one record per `unexpected` or `flaky` test |
| `agent/src/rules.ts` | Classifies the clear cases without Claude |
| `agent/src/classify.ts` | Sends one undecided failure to Claude and validates the answer |
| `agent/prompts/classify.md` | The classifier's system prompt |
| `agent/src/flaky.ts` | Flags flaky tests from the run history |
| `agent/src/triage.ts` | Rules first, then Claude, with the per-run cap and the no-key path |
| `agent/src/report.ts` | Renders the Markdown and writes it to the job summary |
| `agent/src/index.ts` | The CLI the CI job runs |

There are 63 unit tests (vitest) in `agent/test/`, run by `npm run test:unit` in the CI `checks` job. None of them call the real API.

### 3.1 Parser

Walks `suites → specs → tests → results` and, for every test whose status is `unexpected` or `flaky`, keeps: the history key, title path, project, spec file and failing line, retries, final status, the error trimmed to 2 KB, and the paths of the `error-context.md` and trace attachments.

- **The failing line is taken from the stack frame inside the spec file**, not from `error.location`. When the failure happens inside a page object, the location points at `src/pages/…`, but the useful line for a reader (and for Claude) is the test step that called it.
- **Attachment paths are re-rooted.** The report stores absolute paths from the runner that ran the tests (`/home/runner/work/…`). The triage job downloads the artifact into a different folder, so the parser re-roots each path next to the report: Playwright writes the report and the per-test folders into the same output folder.
- **Reuses the history types.** `scripts/record-run.ts` now exports its report types and a `testKey()` helper, so a failure and its history line use exactly the same key. Without that, the report couldn't line up a failure with its flake rate.
- **ANSI colour codes are stripped.** Playwright colours its messages; the codes are noise to a reader and cost tokens.
- **The fixture is a real report.** `agent/fixtures/demo-run/report.json` is a demo-suite run with its `error-context.md` files, paths rewritten to look like a CI runner so the re-rooting is exercised. (The CI artifacts couldn't be downloaded from this sandbox, so it was produced by running the same demo suite locally.)

### 3.2 Rules first

| Rule | Signal | Category |
| --- | --- | --- |
| `known-defect-passed` | `expectedStatus` is `failed` (a `test.fail()` test) and the last attempt passed | product-bug-fixed |
| `passed-on-retry` | Playwright's own `flaky` status | flaky |
| `connection-error` | `ECONNREFUSED`, `ENOTFOUND`, `ECONNRESET`, `EAI_AGAIN` | environment |
| `browser-network-error` | `net::ERR_*` | environment |
| `navigation-timeout` | `page.goto/reload/goBack/goForward: Timeout …ms exceeded` | environment |
| `server-error` | A 5xx status line, or `Expected: 2xx` / `Received: 5xx` | environment |

Why rules first:

- **Cost.** Each of these is free; Claude is called only for the failures that need judgement. In the demo run, two of the four failures never reach Claude.
- **Predictability.** A rule gives the same answer every time and can be unit-tested line by line. Nobody has to wonder whether the model was having an off day when it called an outage a test bug.
- **They only fire when the signal is unambiguous.** `page.waitForURL` timing out is deliberately *not* an environment rule: it usually means the app didn't navigate, which is a product or test question. A 4xx isn't either: that's the API answering.
- **Order matters.** `passed-on-retry` runs before the environment rules: a test that hit `net::ERR_CONNECTION_RESET` and then passed was intermittent, and "flaky" is the more useful answer.

### 3.3 Claude classifier

- **One failure per call.** Batching would be cheaper in requests but lets one failure's evidence bleed into another's answer, and a single bad answer would spoil the batch.
- **Input:** the title, project, file and line, the error message, the test source ±30 lines with the failing line marked `>`, and the `# Page snapshot` section of `error-context.md` when there is one. Only that section: the file also contains Playwright's own instructions to an AI and duplicates of the error and source.
- **Structured output through tool use.** A `record_triage` tool with `strict: true` and a JSON schema (`category` enum, `confidence`, `evidence`, `suggested_fix`), and `tool_choice` forcing that tool. On Haiku 5.5 a forced tool call skips thinking, which also keeps the answer inside `max_tokens: 600`.
- **zod validates anyway.** Strict mode guarantees the shape; zod also checks that confidence is between 0 and 1 and the strings aren't empty. An invalid answer (or a refusal, or no tool call) is retried once, then reported as `unknown`. API errors are not retried by this code, because the SDK already retries transient ones; a 401/403 stops all further calls for the run.
- **The prompt lives in `agent/prompts/classify.md`**, so a prompt change is a reviewable diff on its own, which Phase 4's evals depend on.
- **The classifier never sees the answers.** The demo categories are written only in `tests/demo/README.md`. The classifier reads test source, so that README is never sent, and a unit test checks that no line of it appears in any request. The prompt describes the categories in general terms and doesn't mention the demo tests or which Sauce Demo users have defects.
- **Cap:** at most 10 failures go to Claude per run; the rest are listed as unclassified with the reason. A run where everything broke is almost always one cause (the site is down), and the rules catch most of those anyway.
- **No key, no problem.** Without `ANTHROPIC_API_KEY` the rules still run and the report says, at the top of its footer, that it is rules only and how many failures were left unclassified.

### 3.4 Flaky report

Reads `history/runs.jsonl` and flags a test when, within the last 20 runs, it was flaky in 2 or more runs, or it passed and failed on the same commit. The output is the test, its flake rate (flaky runs ÷ runs it ran in), when it last flaked, and why it was flagged.

- **Same commit, different result** catches flakiness that retries hide in a different way: a test that failed all three attempts on one run and passed on a re-run of the same commit. A failure on one commit followed by a pass on the next is *not* flagged; that's a fix.
- **Demo tests are left out**, because they fail on purpose. The rule is data-driven, not a hard-coded project name: a test that has run only in `demo: true` runs, in a window that also has ordinary runs, is a demo test. Real tests that happen to run in a demo run still count, which matters below.

### Finding: the flaky test, found by the tooling, root-caused and fixed

Run against a snapshot of the real `ci-history` branch (3 runs), the flaky report flags exactly one test:

| Test | Flake rate | Why |
| --- | --- | --- |
| ui-chromium › ui/navigation.spec.ts › Session and navigation › product detail page matches the product card | 67% (2 of 3 runs) | flaky in 2 of the last 3 runs |

That snapshot is a unit-test fixture, so this is checked on every CI run. One of the two flaky runs was a demo run, which is why demo runs aren't simply thrown away.

**Root cause.** Every failed attempt had the same error: `strict mode violation: getByTestId('inventory-item-name') resolved to 6 elements`. The product detail page reuses the inventory list's test ids (`inventory-item-name`, `-price`, `-desc`, even `inventory-container` and `inventory-item`). Sauce Demo changes the URL before the product list unmounts, so for a few milliseconds after `toHaveURL` passes, the unscoped locator matches all six cards. A strict-mode violation fails at once instead of retrying, which is why it only happens sometimes. It's a test bug, not a product bug: the page is fine once it settles.

**Fix** (its own commit): `ProductPage` locators are scoped to `#inventory_item_container`, the one element only the detail page has (I checked both pages' DOM; the shared `data-test` values rule out a test-id scope). Locally the old code failed 1 of 41 repeats with the same strict-mode error; the fixed code passed 81 of 81.

The old history lines still count: until 20 newer runs push them out of the window, the report will keep showing this test, with a falling flake rate. That's the honest behaviour; the alternative, deleting history, would hide the record of the flake.

### 3.5 Report

A summary line (`4 failures: 1 product, 1 test, 1 env, 1 flaky`), a table (test, category, confidence, one-line evidence), a collapsible details block per failure with where it failed, who decided (which rule, or Claude), the evidence, the suggested fix and the first lines of the error, then the flaky-test section, then a footer with the number of Claude calls, the tokens and an estimated cost. It appends to `$GITHUB_STEP_SUMMARY` in CI and prints locally, so the same command works on a laptop.

### 3.6 CI wiring

```yaml
triage:
  needs: [test, history]
  if: ${{ !cancelled() && needs.test.result == 'failure' && (not a fork PR) }}
  permissions:
    contents: read
```

- **Runs only when tests failed**, so green runs never call Claude.
- **Needs `history` too**, so the current run is already in the flaky report. It still runs if the history job failed.
- **Security.** It reads the API secret, so it never runs for pull requests from forks (their code could print it). It has read-only `contents` and its only output is the job summary: it can't push, comment or label.
- **Exit code 0** once a report is written. The test job already turned the run red; a second red X for the same failures would only add noise. A missing artifact is reported in the summary rather than failing silently.

### Trade-offs rejected

- **Sending everything to Claude.** Simpler code, but it pays for answers a regex gets right every time, and makes those answers non-deterministic.
- **JSON in a text reply instead of tool use.** Works most of the time; tool use with a strict schema works every time and is easier to validate.
- **Batching failures into one call.** Fewer requests, but answers contaminate each other and one bad reply loses the whole batch.
- **Sending the trace or screenshot.** More evidence, but a trace is a zip of megabytes and a screenshot costs far more tokens than the accessibility snapshot, which says the same thing in text.
- **Failing the triage job when Claude can't be reached.** The report is a helper, not a gate.

### Interview questions

1. **Why not just ask the model to classify every failure?**
   Cost and predictability. Some failures carry an unambiguous signal: Playwright already knows a test passed on retry, and `net::ERR_CONNECTION_REFUSED` is an outage. Rules answer those for free, the same way every time, and each one has a unit test. Claude only gets the cases that need judgement, like "is this locator wrong or is the element missing?". In the demo run that halves the calls.

2. **How do you know the classifier isn't just guessing?**
   Today: structured output with a strict schema, zod validation, a confidence the prompt asks to be calibrated, and evidence that must quote the locator or value it relied on, so a reviewer can check it in seconds. Next phase: a labelled eval set with accuracy per category and a CI gate. I also kept the demo answers away from it: the categories are written in one README that is never sent, and a test enforces that.

3. **What did the tooling actually find?**
   A real flaky test. The flaky report flagged "product detail page matches the product card" as flaky in 2 of 3 runs from the recorded history. The errors showed a strict-mode violation: the detail page reuses the list's test ids and the list is still mounted for a moment after the URL changes. I scoped the page object to the detail container, reproduced the old failure locally (1 in 41) and confirmed the fix (81 of 81).
