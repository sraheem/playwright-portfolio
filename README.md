# Playwright TypeScript Portfolio

End-to-end UI and API test automation in **Playwright + TypeScript**, run in **GitHub Actions**, with a Claude-powered failure-triage agent and MCP server (in progress — see [PLAN.md](PLAN.md)).

[![Playwright tests](https://github.com/sraheem/playwright-portfolio/actions/workflows/playwright.yml/badge.svg)](https://github.com/sraheem/playwright-portfolio/actions/workflows/playwright.yml)

## What's covered

32 tests across three suites (plus a one-time login setup):

| Suite | Target | Tests |
| --- | --- | --- |
| UI (`tests/ui`), 21 | [Sauce Demo](https://www.saucedemo.com) | Login (happy path, locked-out, data-driven negatives, auth guard); cart add/remove; price sorting; end-to-end checkout with subtotal; checkout validation; logout ends the session; product detail matches its card; cart survives reload; reset app state; network mocking (images blocked, stubbed API, simulated 503); 4 known product defects marked `test.fail()` |
| Accessibility (`tests/a11y`), 4 | Sauce Demo | axe scans of login, inventory, cart and checkout against a baseline of known violations |
| API (`tests/api`), 7 | [Restful Booker](https://restful-booker.herokuapp.com) | Health check, create/read, response contract, full CRUD with token auth, invalid and missing token, bad credentials |

### Known product defects

Sauce Demo ships deliberate bugs for some users. These tests assert the correct behaviour and are marked `test.fail()`, so they show as "expected to fail" today and turn the run red if a defect is ever fixed.

| User | Defect |
| --- | --- |
| `problem_user` | All six products show the same image |
| `problem_user` | Sorting has no effect |
| `problem_user` | Typing a last name overwrites the First Name field |
| `error_user` | The Finish button does nothing on the last checkout step |

## Accessibility findings

Automated axe scans (WCAG 2.0/2.1 A and AA, which covers AODA's WCAG 2.0 AA requirement, plus axe best practices) on the login, inventory, cart and checkout pages. Recorded Dec 9, 2026 in [`tests/a11y/baseline.json`](tests/a11y/baseline.json); CI fails only on violations that are not in the baseline.

| Page | Rule | Level | Impact | Element | Issue |
| --- | --- | --- | --- | --- | --- |
| All four | `page-has-heading-one` | Best practice | Moderate | `html` | No `<h1>`; screen-reader users can't jump to the main heading |
| Login | `region` | Best practice | Moderate | `.login_logo` | Logo sits outside any landmark, so it is skipped by landmark navigation |
| Inventory | `color-contrast` | WCAG 1.4.3 (AA) | Needs manual review | Product text | axe could not decide automatically; a person has to check it |

**No WCAG A/AA violations were found automatically.** Automated tools catch only part of WCAG; keyboard flow, focus order and screen-reader announcements still need manual testing.

## Design

```
src/
  pages/        Page Object Model: one class per screen, plus the shared burger menu
  api/          Typed API client + test-data builder
  data/         Users and shopper data (public demo credentials)
  auth.ts       Saved-session path and a logged-out storage state
  a11y.ts       axe scan helper that compares against the baseline
  fixtures.ts   Custom fixtures: page objects injected into tests, `loggedIn` and `inventory` preconditions
tests/
  setup/        Logs in once and saves the session (project: setup)
  ui/           Browser tests (project: ui-chromium)
  a11y/         Accessibility scans + baseline.json (project: a11y)
  api/          API tests, no browser (project: api)
```

- **Page objects + fixtures** keep tests readable: `test('...', async ({ inventory, cartPage }) => ...)`.
- **Saved session**: a `setup` project logs in once; UI tests start from that session, and login tests opt out.
- **Locators** use `getByTestId` / `getByRole`, not CSS chains, for resilience.
- **Data-driven negatives** are generated from a table, so new cases are one line.
- **API tests own their data**: each creates its own booking, so runs don't collide on a shared public API.
- **Accessibility baseline**: CI fails only on new violations, so known issues are tracked without blocking every run.
- **Lint**: ESLint with type-aware rules (a missing `await` is an error) and Playwright's recommended rules; Prettier for formatting.
- **CI** runs typecheck, lint and format checks first, then UI, accessibility and API as a parallel matrix. Retries twice, keeps traces on first retry, and uploads the HTML report.
- **JSON reporter** output (`test-results/results.json`) is the input for the triage agent.

## Run locally

```bash
npm ci
npx playwright install chromium
npm test              # everything
npm run test:ui       # UI only
npm run test:a11y     # accessibility scans
npm run test:api      # API only
npm run test:smoke    # @smoke tagged
npm run lint          # ESLint (warnings fail)
npm run format:check  # Prettier
npm run report        # open the HTML report
```

Base URLs can be overridden with `UI_BASE_URL` and `API_BASE_URL`. To re-record the accessibility baseline after a deliberate change, run `npm run a11y:baseline` and review the diff of `tests/a11y/baseline.json`.

## What I'd do next

Deferred to keep the project focused; each is a small, well-understood addition:

- **Visual regression** (`toHaveScreenshot`): skipped because snapshots differ between operating systems and font versions, so they need a fixed Docker image to be reliable.
- **Firefox, WebKit and mobile projects**: three more config entries, but they triple CI minutes for a demo site that behaves the same everywhere.
- **HTML report on GitHub Pages**: the report is already a downloadable CI artifact.

## Learn more

- [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md): how each part was built and why, with interview questions
- [PLAN.md](PLAN.md): progress and schedule

## License

[MIT](LICENSE)
