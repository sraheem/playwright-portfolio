# Failure demo suite

These tests fail on purpose. They give the failure-triage agent (Phase 3) one
real example of each failure category, produced on demand.

They are skipped unless `DEMO_FAILURES=1` is set:

```bash
DEMO_FAILURES=1 npx playwright test tests/demo
```

In CI, run the workflow from the Actions tab with **demo_failures** ticked.

| File | Category | How the failure is produced |
| --- | --- | --- |
| `sorting.spec.ts` | product bug | Asserts correct sorting for `problem_user`, whose sort is broken. No `test.fail()`, so it fails like a real regression. |
| `cart-badge.spec.ts` | test bug | The locator has a typo (`shopping-cart-badges`). The badge is on the page; the test can't find it. |
| `login-render.spec.ts` | flaky | Delays the app's script bundle by 3 s on the first attempt only (`testInfo.retry === 0`). Fails, then passes on the retry. |
| `storefront.spec.ts` | environment | `page.route` refuses every request to the site, so navigation fails with `net::ERR_CONNECTION_REFUSED`. |

The category is recorded here rather than in the test titles or comments,
because the classifier reads the test source. Labels in the code would hand it
the answer and make the evals meaningless.

The `demo` project has `retries: 1` locally and in CI, so the expected result
is 3 failed and 1 flaky.
