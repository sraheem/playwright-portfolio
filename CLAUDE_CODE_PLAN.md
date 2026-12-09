# Claude Code work plan: playwright-portfolio, Weeks 2–4

Repo: https://github.com/sraheem/playwright-portfolio
Owner: Syed Raheem (Senior QA/SDET, 16 yrs; PMP, CSM)
Status at handoff (Dec 9, 2026): Week 1 of PLAN.md complete (15 tests, POM + fixtures, UI and API projects, GitHub Actions matrix with a nightly run). Nothing built since Nov 23.
New target: done by **Wed Dec 23, 2026**.

---

## Read this first (rules for every session)

1. **One phase per session.** Read this file and PLAN.md, do the phase you were given, then stop. Do not start the next phase.
2. **Small commits, one per task**, using Conventional Commit messages (`feat(agent): …`, `test(ui): …`, `ci: …`, `docs: …`). The commit history has to show the work being built step by step; three commits in two minutes reads as a code dump.
3. **One branch and one PR per phase** (`phase-0-cleanup`, `phase-1-depth`, and so on). Syed reviews and merges each PR. Never push straight to `main` after Phase 0.
4. **Explain before you finish.** End every phase by adding a section to `docs/WALKTHROUGH.md`: what you built, why each design choice was made, the trade-off you rejected, and three questions an interviewer might ask about it, with short answers. Syed has to be able to defend every line in an interview.
5. **Keep CI green.** Run `npm run typecheck`, `npm run lint` (once Phase 1 adds it) and the affected tests before every commit. Never weaken an assertion to make a test pass. If a public demo site misbehaves, say so; don't work around it silently.
6. **No secrets in code.** The Claude API key comes from the `ANTHROPIC_API_KEY` environment variable or GitHub secret only. Every agent code path must exit cleanly, with a clear message, when the key is missing.
7. **Keep spend low.** Use model `claude-haiku-5-5`, set a `max_tokens` cap on every call, triage at most 10 failures per run, and use deterministic rules before any call to Claude (see Phase 3).
8. **Update PLAN.md checkboxes and the README** in the same PR as the work they describe.

---

## Phase 0: Cleanup (about 30 min, before anything else)

| # | Task | Done when |
|---|---|---|
| 0.1 | Rename the API test `rejects update without a token` to `rejects update with an invalid token` (it sends a bad token). Add a real no-token case that sends no Cookie header. | Both cases pass; the test names match what they do |
| 0.2 | Fill in `package.json`: `description`, `author` ("Syed Raheem"), `license` "MIT", `repository` URL. Add a `LICENSE` file (MIT). | `npm pkg get description author` returns real values |
| 0.3 | Rewrite PLAN.md dates: Week 2 trimmed (Dec 9–11), agent (Dec 12–16), MCP and launch (Dec 17–23). Mark Week 2 items that are dropped as "deferred", with the reason. | PLAN.md matches this file |
| 0.4 | Create an empty `docs/WALKTHROUGH.md` with a short intro, plus a Week 1 section written after the fact (POM and fixtures, locator strategy, API tests that own their data, CI matrix). | File exists; the Week 1 section covers every file in `src/` and `tests/` |

---

## Phase 1: Depth, trimmed Week 2 (one session)

Goal: 25+ meaningful tests, and the building blocks the demo in Phase 2 needs. **Deferred:** visual regression (flaky across operating systems), Firefox/WebKit/mobile projects, GitHub Pages report. Record these under "What I'd do next" in the README.

| # | Task | Done when |
|---|---|---|
| 1.1 | **ESLint + Prettier.** Flat config, `@typescript-eslint`, `eslint-plugin-playwright` (recommended rules). Add `npm run lint` and `npm run format:check`, and a lint step in CI before the tests. | CI fails on a lint error; the codebase is clean |
| 1.2 | **Auth state reuse.** Add a `setup` project that logs in as `standard_user` once and saves `storageState` to `.auth/standard.json` (gitignored). UI tests that need a logged-in user depend on it. Keep the `loggedIn` fixture for tests that must start from the login page. | UI suite is faster; the walkthrough explains when to use storageState versus a login fixture |
| 1.3 | **Network mocking.** Two tests that use `page.route`: (a) inventory images fail to load and the page still renders; (b) an API test that uses `route.fulfill` against a mocked endpoint to show contract-style stubbing. | Two new tests; the walkthrough explains why you mock and when not to |
| 1.4 | **Accessibility with `@axe-core/playwright`.** Scan the login, inventory, cart and checkout pages. Sauce Demo has real violations, so **record today's violations as a baseline** in `tests/a11y/baseline.json` and fail only on *new* ones (match on rule id plus target). Tag the scans `@a11y`, add `npm run test:a11y`, and add an `a11y` project to the CI matrix. | 4 scans run; the README lists the violations found as a "findings" table (this ties to WCAG/AODA) |
| 1.5 | **Real product bugs as known failures.** Sauce Demo's `problem_user` and `error_user` have deliberate defects. Add 3–4 tests that assert the *correct* behaviour (product images match, sort works, checkout finishes) and mark them `test.fail()` with a comment naming the defect. | They show up as "expected to fail" in the report, and they become fixtures for the Phase 4 evals |
| 1.6 | Bring the total to **25+** with tests that add coverage, not padding (for example: logout, reset app state, item detail page, cart persists across navigation, API PATCH validation). | `npx playwright test --list` shows 25 or more, excluding setup |

---

## Phase 2: Failure demo and run history (one session)

Goal: a repeatable way to produce each failure type, and a record of past runs so flaky tests can be detected.

| # | Task | Done when |
|---|---|---|
| 2.1 | **Demo failure suite** in `tests/demo/`, skipped unless `DEMO_FAILURES=1`. One test of each kind: **product bug** (an assertion against `problem_user` without `test.fail()`), **test bug** (wrong locator or wrong expected text), **flaky** (fails on the first attempt and passes on retry, using `testInfo.retry`), **environment** (`page.route` aborts the base URL to simulate an outage). | `DEMO_FAILURES=1 npx playwright test tests/demo` gives one failure of each type, plus one "flaky" |
| 2.2 | Add a `workflow_dispatch` input `demo_failures` (boolean) to the workflow, wired to the env var. | Syed can trigger a demo run from the Actions tab |
| 2.3 | **Run history.** After each run, a small script (`scripts/record-run.ts`) turns `test-results/results.json` into one JSON line (run id, sha, timestamp, and per-test status: `expected`, `unexpected`, `flaky` or `skipped`) and appends it to `history/runs.jsonl` on a dedicated `ci-history` branch. Workflow permission: `contents: write` for that job only. Keep the last 60 runs. | After two runs, the `ci-history` branch has two lines; the walkthrough explains why a branch was chosen over artifacts (visible, free, diff-able) |

---

## Phase 3: Claude failure-triage agent (one to two sessions)

Goal: when CI fails, the job summary explains each failure, classifies it and suggests a fix.

Layout: `agent/` (TypeScript, run with `tsx`), using `@anthropic-ai/sdk` and `zod`.

| # | Task | Done when |
|---|---|---|
| 3.1 | **Parser** (`agent/src/parse.ts`). Read the Playwright JSON report (suites → specs → tests → results). For every test whose status is `unexpected` or `flaky`, collect: title path, file and line, project, retry count, final status, error message and stack (trimmed to 2 KB), and the paths of any `error-context.md` or trace attachments. | Unit tests (vitest) against saved fixture reports in `agent/fixtures/` |
| 3.2 | **Deterministic rules first** (`agent/src/rules.ts`). Classify without calling Claude when the signal is clear: passed on retry → `flaky`; `ECONNREFUSED`, `ENOTFOUND`, `net::ERR_*`, a 5xx on navigation, or a navigation timeout → `environment`; a `test.fail()` that unexpectedly passed → `product-bug-fixed`. Everything else goes to Claude. | Each rule has unit tests; the walkthrough explains that rules come first for cost and predictability |
| 3.3 | **Claude classifier** (`agent/src/classify.ts`). Send one failure per call, with the test source (read from file and line, ±30 lines), the error, and the page snapshot from error-context if there is one. Use **tool use with a JSON schema** for structured output: `{ category: product-bug | test-bug | flaky | environment, confidence: 0–1, evidence: string, suggested_fix: string }`, validated with zod. Retry once on a schema failure, then fall back to `unknown`. Use `claude-haiku-5-5` with `max_tokens` 600. | Works on the Phase 2 demo run; the prompt lives in `agent/prompts/classify.md`, not inline |
| 3.4 | **Flaky report** (`agent/src/flaky.ts`). Read `history/runs.jsonl`. A test is flagged when it was `flaky` in 2 or more of the last 20 runs, or when it switches between pass and fail on the same SHA. Output the test, its flake rate and when it last flaked. | Unit tests with a fabricated history file |
| 3.5 | **Report** (`agent/src/report.ts`). Markdown with a summary line (N failures: x product, y test, z env, w flaky), a table (test, category, confidence, one-line evidence), a details block per failure with the suggested fix, and a flaky-test section. Write it to `$GITHUB_STEP_SUMMARY` when that is set, otherwise to stdout. | Demo run shows a readable summary in the Actions UI |
| 3.6 | **CI wiring.** New job `triage` that `needs` the test matrix, runs `if: failure()`, downloads the results artifacts, and runs `npx tsx agent/src/index.ts`. Add the secret `ANTHROPIC_API_KEY`. With no key, it still prints the rules-only report. | Green runs never call Claude; a failed run gets a summary |

---

## Phase 4: Agent evals (one session; this closes the "AI testing/evals" gap from job postings)

Goal: prove the classifier is measured, not trusted on faith.

| # | Task | Done when |
|---|---|---|
| 4.1 | Build `agent/evals/dataset.jsonl`: 20–30 labelled failures taken from the demo suite, the `problem_user` tests, and hand-made variants (a renamed locator, a changed price, a timeout, a 503). Each case: input (as the parser produces it) plus the expected category. | Dataset is committed; every category has at least 4 cases |
| 4.2 | `npm run eval`: runs every case through rules plus classifier, then prints accuracy overall, per category, a confusion matrix, the average confidence of right versus wrong answers, and the token cost of the run. | Output is readable and saved to `agent/evals/results/<date>.md` |
| 4.3 | Make one prompt change, re-run, and record the before and after in the walkthrough. | Shows the habit: change, measure, keep or revert |
| 4.4 | Add a CI job that runs the evals on any PR that touches `agent/`, and fails if accuracy drops below the committed baseline minus 5 points. | A prompt regression is caught by CI |

---

## Phase 5: MCP server (one to two sessions)

Goal: from Claude Code, Syed can ask "why did last night's run fail?" and get an answer from these tools.

Layout: `mcp-server/` using `@modelcontextprotocol/sdk`, stdio transport, and the GitHub REST API through `GITHUB_TOKEN` (read-only). Reuse the `agent/` modules; don't copy them.

| # | Tool | Behaviour |
|---|---|---|
| 5.1 | `list_runs(limit=10)` | Recent workflow runs: id, branch, sha, conclusion, started at, URL |
| 5.2 | `get_failures(run_id)` | Downloads that run's results artifact and returns the parsed failures |
| 5.3 | `triage_failure(run_id, test_title)` | Runs rules plus classifier on one failure and returns the structured result |
| 5.4 | `flaky_report(window=20)` | Reads `history/runs.jsonl` from the `ci-history` branch and returns flagged tests |

| # | Task | Done when |
|---|---|---|
| 5.5 | Input schemas with zod. Errors are clear text ("run 123 has no results artifact"), never stack traces. | Each tool has unit tests with a mocked GitHub client |
| 5.6 | Document the setup in the README: `claude mcp add playwright-triage -- npx tsx mcp-server/src/index.ts`, plus the env vars needed. | Syed runs it from a clean clone using the README alone |
| 5.7 | A test with the MCP Inspector, or a small scripted client, that lists the tools and calls `list_runs`. | It runs in CI |

---

## Phase 6: Launch (one session)

| # | Task | Done when |
|---|---|---|
| 6.1 | README rewrite: the problem (people triage CI failures by hand and flaky tests erode trust), an architecture diagram (Mermaid: tests → JSON report → history → agent → job summary, with the MCP server on the side), design decisions, eval results, how to run, and "What I'd do at scale". | A hiring manager gets the story in two minutes |
| 6.2 | Demo GIF (about 2 min): trigger a demo run, show the job summary, then ask Claude Code through MCP "why did the last run fail?". Save it to `docs/demo.gif` and embed it in the README. | GIF plays in the README |
| 6.3 | `docs/TALKING_POINTS.md`: a **draft** of 5 interview stories in situation–action–result form. Each one opens with the concrete outcome (the eval accuracy, the cost per triage, the flaky tests found), not the background. Syed rewrites them in his own words. | Draft committed and marked as a draft |
| 6.4 | Tag `v1.0.0` with release notes. | Release published |

Syed then does these himself, outside Claude Code: pin the repo on GitHub, add it to LinkedIn Featured, add a line to the Track A resume.

---

## Session schedule (Sprint 5)

| Session | Phase | Priority |
|---|---|---|
| 1 | Phase 0, then Phase 1 | Phase 0 must happen; Phase 1 can drop 1.3 if short on time |
| 2 | Phase 2 | Must-have |
| 3–4 | Phase 3 | Must-have |
| 5 | Phase 4 | High value (the evals story) |
| 6–7 | Phase 5 | Must-have |
| 8 | Phase 6 | Must-have |

If time runs short, cut in this order: 1.6 padding, 1.3, 4.3–4.4, 5.7. Never cut 3.x, 5.1–5.6, or 6.1–6.2.

## How to start each session

> Read `CLAUDE_CODE_PLAN.md` and `PLAN.md`. Do **Phase N** only, on branch `phase-N-<name>`, one commit per task, then open a PR and add the Phase N section to `docs/WALKTHROUGH.md`. Stop when the PR is open.
