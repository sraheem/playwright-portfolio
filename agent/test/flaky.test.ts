import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RunRecord, TestStatus } from '../../scripts/record-run';
import { flakyReport, parseHistory } from '../src/flaky';

const A = 'ui-chromium › ui/a.spec.ts › a';
const B = 'ui-chromium › ui/b.spec.ts › b';
const DEMO = 'demo › demo/d.spec.ts › d';

let n = 0;
/** A fabricated history line; only the fields flaky.ts reads matter. */
function run(tests: Record<string, TestStatus>, opts: Partial<RunRecord> = {}): RunRecord {
  n++;
  return {
    run_id: String(1000 + n),
    run_attempt: 1,
    sha: `sha${String(n).padStart(4, '0')}abcdef`,
    branch: 'main',
    event: 'push',
    demo: false,
    timestamp: new Date(Date.UTC(2026, 11, 1, 0, n)).toISOString(),
    stats: { expected: 0, unexpected: 0, flaky: 0, skipped: 0 },
    tests,
    ...opts,
  };
}

describe('flakyReport', () => {
  it('flags a test flaky in 2 of the last 20 runs, with rate and last flake', () => {
    const history = [
      run({ [B]: 'expected' }),
      run({ [A]: 'flaky', [B]: 'expected' }),
      run({ [A]: 'expected', [B]: 'expected' }),
      run({ [A]: 'flaky', [B]: 'expected' }),
      run({ [A]: 'expected', [B]: 'flaky' }),
    ];
    const report = flakyReport(history);
    expect(report.runsInWindow).toBe(5);
    expect(report.flagged).toHaveLength(1);
    expect(report.flagged[0]).toMatchObject({
      key: A,
      runs: 4,
      flakes: 2,
      flakeRate: 0.5,
      lastFlake: { run_id: history[3].run_id, status: 'flaky' },
      reasons: ['flaky in 2 of the last 5 runs'],
    });
  });

  it('only looks at the last 20 runs', () => {
    const old = [run({ [A]: 'flaky' }), run({ [A]: 'flaky' })];
    const recent = Array.from({ length: 20 }, () => run({ [A]: 'expected' }));
    expect(flakyReport([...old, ...recent]).flagged).toEqual([]);
    expect(flakyReport([...old, ...recent], { window: 22 }).flagged).toHaveLength(1);
  });

  it('flags a test that passed and failed on the same commit, even once', () => {
    const sha = 'deadbeefcafe';
    const history = [
      run({ [B]: 'unexpected' }, { sha }),
      run({ [B]: 'expected' }, { sha }),
      run({ [B]: 'expected' }),
    ];
    const [flagged] = flakyReport(history).flagged;
    expect(flagged).toMatchObject({
      key: B,
      flakes: 1,
      runs: 3,
      reasons: ['passed and failed on the same commit deadbee'],
    });
    expect(flagged.lastFlake).toMatchObject({ run_id: history[0].run_id, status: 'unexpected' });
  });

  it('does not flag a test that failed on one commit and passed on the next (a real fix)', () => {
    expect(flakyReport([run({ [B]: 'unexpected' }), run({ [B]: 'expected' })]).flagged).toEqual([]);
  });

  it('ignores skipped results when counting runs', () => {
    const history = [run({ [A]: 'flaky' }), run({ [A]: 'skipped' }), run({ [A]: 'flaky' })];
    expect(flakyReport(history).flagged[0]).toMatchObject({ runs: 2, flakeRate: 1 });
  });

  it('leaves out tests that only run in demo runs, but keeps real tests from those runs', () => {
    const history = [
      run({ [DEMO]: 'flaky', [A]: 'flaky' }, { demo: true }),
      run({ [DEMO]: 'flaky', [A]: 'flaky' }, { demo: true }),
      run({ [A]: 'expected' }),
    ];
    expect(flakyReport(history).flagged.map((f) => f.key)).toEqual([A]);
    // With no ordinary run to compare against, demo tests can't be told apart and are kept.
    expect(flakyReport(history.slice(0, 2)).flagged.map((f) => f.key)).toEqual([DEMO, A]);
  });

  it('sorts by flake rate, highest first', () => {
    const history = [
      run({ [A]: 'flaky', [B]: 'flaky' }),
      run({ [A]: 'flaky', [B]: 'flaky' }),
      run({ [A]: 'expected', [B]: 'flaky' }),
    ];
    expect(flakyReport(history).flagged.map((f) => f.key)).toEqual([B, A]);
  });
});

describe('parseHistory', () => {
  it('skips blank and corrupt lines', () => {
    const good = JSON.stringify(run({ [A]: 'expected' }));
    expect(parseHistory(`${good}\n\n{not json\n${good}\n`)).toHaveLength(2);
  });
});

describe('on the real ci-history branch (snapshot of Dec 9, 2026)', () => {
  const text = fs.readFileSync(
    path.join(__dirname, '..', 'fixtures', 'history', 'ci-history-2026-12-09.jsonl'),
    'utf8',
  );
  const report = flakyReport(parseHistory(text));

  it('flags the product detail test, flaky in 2 of 3 runs, and nothing from the demo suite', () => {
    expect(report.runsInWindow).toBe(3);
    expect(report.flagged.map((f) => f.key)).toEqual([
      'ui-chromium › ui/navigation.spec.ts › Session and navigation › product detail page matches the product card',
    ]);
    expect(report.flagged[0]).toMatchObject({ runs: 3, flakes: 2, lastFlake: { run_id: '48434741497' } });
  });
});
