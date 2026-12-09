# Project plan: Playwright + AI agent portfolio

Kickoff Mon Nov 23, 2026 · re-planned Dec 9 · target finish **Wed Dec 23, 2026**

Task-level detail for each phase lives in [CLAUDE_CODE_PLAN.md](CLAUDE_CODE_PLAN.md); this file tracks progress.

## Objectives

1. **Show a production-grade Playwright TypeScript framework.** Page Object Model, typed fixtures, UI and API layers, data-driven tests, and clean config a hiring manager can read in five minutes.
2. **Show CI/CD ownership.** Tests run in GitHub Actions on every push and nightly, with HTML reports, traces and a green status badge on the README.
3. **Close the AI-agent gap.** A Claude-powered agent reads failed CI runs, classifies each failure (product bug, test bug, flaky, environment) and flags flaky tests from run history.
4. **Close the MCP gap.** Expose the triage agent's tools as an MCP server, so Claude Code or Claude Desktop can ask "why did last night's run fail?"
5. **Make it interview-ready.** A README that tells the story (problem, design decisions, trade-offs), plus a 2-minute demo GIF and talking points tied to QA Lead postings.

## Success criteria

- 25+ meaningful tests across UI, API and accessibility; full suite under 2 minutes in CI.
- Classifier accuracy measured on a labelled eval set, with a CI gate against regressions.
- Nightly CI green, with any flaky test caught by the agent rather than by hand.
- Agent output: a Markdown triage summary posted to the GitHub Actions job summary.
- MCP server usable from Claude Code with a one-line config.
- Repo public on GitHub, pinned on profile, linked from LinkedIn and resume.

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| UI target | Sauce Demo (saucedemo.com) | Stable public demo, login/cart/checkout flows, `data-test` ids |
| API target | Restful Booker | Public CRUD API with token auth |
| Framework | Playwright Test 1.63 + TypeScript | Matches current SDET postings |
| CI | GitHub Actions | Free for public repos, artifacts for reports/traces |
| Agent | Claude API (TypeScript SDK) | Failure triage and flaky-test detection |
| MCP | `@modelcontextprotocol/sdk` | Exposes triage tools to Claude Code/Desktop |

## Schedule

### Week 1 (Nov 23–29): Framework foundation (done)
- [x] Scaffold project: TypeScript, Playwright config with `ui-chromium` and `api` projects
- [x] Page objects: Login, Inventory, Cart, Checkout; custom fixtures (`loggedIn`)
- [x] UI tests: login (positive, locked-out, data-driven negatives, auth guard), cart, sorting, checkout end to end
- [x] API tests: typed `BookingClient`, create/read, full CRUD with auth, negative auth cases
- [x] GitHub Actions workflow (matrix per project, nightly schedule, report/trace artifacts)
- [x] Create public GitHub repo and push
- [x] Confirm first green CI run (Nov 23)
- [x] Add README status badge

### Phase 0 (Dec 9): Cleanup
- [x] Split the API token test into invalid-token and no-token cases
- [x] Package metadata and MIT license
- [x] Re-plan dates in this file
- [x] Start `docs/WALKTHROUGH.md` with a Week 1 section

### Phase 1 (Dec 9–11): Depth, trimmed Week 2
- [x] ESLint + Prettier, lint step in CI
- [x] Auth state reuse via a `storageState` setup project (measured: ~1s slower on Sauce Demo; see walkthrough)
- [x] Network mocking with `page.route` (UI and API examples)
- [x] Accessibility scans with `@axe-core/playwright`, baseline of known violations, `a11y` CI job
- [x] Known product bugs (`problem_user`, `error_user`) as `test.fail()` tests
- [x] 25+ meaningful tests (32)
- Deferred: visual regression (snapshots are flaky across operating systems; not worth it in the time left)
- Deferred: Firefox, WebKit and mobile projects (more CI minutes, little new learning; easy to add later)
- Deferred: GitHub Pages report (the HTML report is already a CI artifact)

### Phase 2 (Dec 12): Failure demo and run history
- [x] Demo failure suite, one of each type, behind `DEMO_FAILURES=1`
- [x] `demo_failures` input on the workflow's manual trigger
- [x] Run history appended to `history/runs.jsonl` on a `ci-history` branch

### Phase 3 (Dec 12–16): Claude failure-triage agent
- [ ] Parse the Playwright JSON report
- [ ] Deterministic rules before any call to Claude
- [ ] Claude classifier with structured (tool-use) output
- [ ] Flaky-test report from run history
- [ ] Markdown report in the GitHub job summary
- [ ] `triage` CI job that runs only on failure

### Phase 4 (Dec 16–17): Agent evals
- [ ] Labelled dataset of 20–30 failures
- [ ] `npm run eval` with accuracy, confusion matrix and cost
- [ ] One prompt change measured before and after
- [ ] CI gate on eval accuracy for changes to `agent/`

### Phase 5 (Dec 17–21): MCP server
- [ ] Tools: `list_runs`, `get_failures`, `triage_failure`, `flaky_report`
- [ ] Setup documented in the README; tested from a clean clone
- [ ] Scripted MCP client test in CI

### Phase 6 (Dec 22–23): Launch
- [ ] README rewrite with architecture diagram and eval results
- [ ] Demo GIF
- [ ] Draft interview talking points
- [ ] Tag `v1.0.0`

## Risks

| Risk | Mitigation |
| --- | --- |
| Public demo sites go down or change | Env-configurable base URLs; nightly run catches it; agent should classify as "environment" |
| Restful Booker is shared, data can be mutated by others | Each test creates its own booking; unique last names |
| Claude API cost | Run agent only on failure; small model; token limit |
| Scope creep | Cut order is fixed in CLAUDE_CODE_PLAN.md: extra tests, network mocking, eval CI gate, MCP CI test. Never cut the agent, the MCP tools, the README or the demo |
