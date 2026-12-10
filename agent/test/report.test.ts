import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Failure } from '../src/parse';
import { estimateCost, renderReport, summaryLine, writeReport, type TriagedFailure } from '../src/report';
import type { Triage } from '../src/types';

function failure(title: string, overrides: Partial<Failure> = {}): Failure {
  return {
    key: `ui-chromium › ui/x.spec.ts › ${title}`,
    titlePath: [title],
    project: 'ui-chromium',
    file: 'ui/x.spec.ts',
    sourceFile: 'tests/ui/x.spec.ts',
    line: 12,
    status: 'unexpected',
    expectedStatus: 'passed',
    finalStatus: 'failed',
    retries: 2,
    error: { message: 'Error: expect(locator).toHaveText(expected) failed\nExpected: "1"', stack: '' },
    errorContextPath: null,
    tracePath: null,
    ...overrides,
  };
}

const claude = (category: Triage['category'], evidence = 'because'): Triage => ({
  category,
  confidence: 0.82,
  evidence,
  suggested_fix: 'change the locator',
  source: 'claude',
});
const rule = (category: Triage['category'], name: string): Triage => ({
  category,
  confidence: 1,
  evidence: 'net::ERR_CONNECTION_REFUSED',
  suggested_fix: 'check the site',
  source: 'rule',
  rule: name,
});
const none: Triage = {
  category: 'unknown',
  confidence: 0,
  evidence: 'not sent',
  suggested_fix: 'by hand',
  source: 'none',
};

const triaged: TriagedFailure[] = [
  { failure: failure('sorts by price'), triage: claude('product-bug') },
  { failure: failure('badge counts | items'), triage: claude('test-bug', 'locator | typo\nsecond line') },
  { failure: failure('home opens'), triage: rule('environment', 'browser-network-error') },
  {
    failure: failure('renders <form>', { status: 'flaky', finalStatus: 'passed' }),
    triage: rule('flaky', 'passed-on-retry'),
  },
];

const flaky = {
  window: 20,
  runsInWindow: 3,
  flagged: [
    {
      key: 'ui-chromium › ui/navigation.spec.ts › product detail',
      runs: 3,
      flakes: 2,
      flakeRate: 2 / 3,
      lastFlake: {
        run_id: '48434741497',
        sha: '8d8c498abc',
        timestamp: '2026-12-09T23:54:10.112Z',
        status: 'flaky' as const,
      },
      reasons: ['flaky in 2 of the last 3 runs'],
    },
  ],
};

const usage = { input_tokens: 4000, output_tokens: 400 };

describe('renderReport', () => {
  const md = renderReport({
    triaged,
    flaky,
    classifier: { mode: 'claude', model: 'claude-haiku-5-5', calls: 2, usage },
  });

  it('starts with the summary line', () => {
    expect(md).toContain('**4 failures**: 1 product, 1 test, 1 env, 1 flaky');
  });

  it('has one table row per failure, with pipes escaped and newlines flattened', () => {
    expect(md).toContain('| Test | Category | Confidence | Evidence |');
    expect(md).toContain('| badge counts \\| items | test bug | 0.82 | locator \\| typo second line |');
    expect(md).toContain('| home opens | environment | 1.00 (rule) | net::ERR_CONNECTION_REFUSED |');
  });

  it('has a details block per failure with where, who decided, evidence, fix and the error', () => {
    expect(md.match(/<details>/g)).toHaveLength(4);
    expect(md).toContain('<summary><b>renders &lt;form&gt;</b>: flaky</summary>');
    expect(md).toContain('**Decided by:** rule `browser-network-error`');
    expect(md).toContain('**Decided by:** Claude (claude-haiku-5-5)');
    expect(md).toContain('**Suggested fix:** change the locator');
    expect(md).toContain('`tests/ui/x.spec.ts:12` in project `ui-chromium`, 3 attempt(s), last failed');
    expect(md).toContain('Expected: "1"');
  });

  it('lists flagged flaky tests with rate and last flake', () => {
    expect(md).toContain('### Flaky tests from run history');
    expect(md).toContain(
      '| ui-chromium › ui/navigation.spec.ts › product detail | 67% (2 of 3 runs) | 2026-12-09 23:54 UTC, run 48434741497 (8d8c498) |',
    );
  });

  it('reports calls, tokens and estimated cost', () => {
    expect(md).toContain('claude-haiku-5-5, 2 call(s), 4000 input + 400 output tokens (about $0.0006)');
  });
});

describe('renderReport edge cases', () => {
  it('says so clearly when only rules ran', () => {
    const md = renderReport({
      triaged: [{ failure: failure('x'), triage: none }],
      flaky: { window: 20, runsInWindow: 5, flagged: [] },
      classifier: {
        mode: 'rules-only',
        note: 'No ANTHROPIC_API_KEY is set.',
        calls: 0,
        usage: { input_tokens: 0, output_tokens: 0 },
      },
    });
    expect(md).toContain('**1 failure**: 0 product, 0 test, 0 env, 0 flaky, 1 unclassified');
    expect(md).toContain(
      '> **Rules only.** No ANTHROPIC_API_KEY is set. 1 failure(s) that no rule could decide are listed as unclassified.',
    );
    expect(md).toContain('| x | unclassified | – | not sent |');
    expect(md).toContain('No flaky tests in the last 5 runs.');
    expect(md).not.toContain('tokens');
  });

  it('handles a run with no failures and no history', () => {
    const md = renderReport({
      triaged: [],
      flaky: { unavailable: 'the ci-history branch could not be fetched' },
      classifier: { mode: 'rules-only', calls: 0, usage: { input_tokens: 0, output_tokens: 0 } },
    });
    expect(md).toContain('No failed or flaky tests in this run.');
    expect(md).toContain('Run history not available: the ci-history branch could not be fetched');
  });

  it('shows a known defect that passed in the summary', () => {
    expect(
      summaryLine([{ failure: failure('img'), triage: rule('product-bug-fixed', 'known-defect-passed') }]),
    ).toBe('**1 failure**: 0 product, 0 test, 0 env, 0 flaky, 1 known defect passed');
  });
});

describe('writeReport', () => {
  it('appends to GITHUB_STEP_SUMMARY when it is set', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'summary-')), 'summary.md');
    fs.writeFileSync(file, 'earlier step\n');
    expect(writeReport('## Failure triage\n', { GITHUB_STEP_SUMMARY: file })).toBe(file);
    expect(fs.readFileSync(file, 'utf8')).toBe('earlier step\n## Failure triage\n');
  });

  it('estimates cost from Haiku 5.5 list prices', () => {
    expect(estimateCost({ input_tokens: 1_000_000, output_tokens: 1_000_000 })).toBeCloseTo(0.6);
  });
});
