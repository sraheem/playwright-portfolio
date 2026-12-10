/**
 * Finds flaky tests in the run history that scripts/record-run.ts writes to
 * history/runs.jsonl on the ci-history branch. A test is flagged when, within
 * the last `window` runs, it was flaky (failed then passed on retry) in at
 * least `minFlaky` runs, or it both passed and failed on the same commit.
 */
import type { RunRecord, TestStatus } from '../../scripts/record-run';

export const DEFAULT_WINDOW = 20;
export const DEFAULT_MIN_FLAKY = 2;

export interface FlakeEvent {
  run_id: string;
  sha: string;
  timestamp: string;
  status: TestStatus;
}

export interface FlakyTest {
  key: string;
  /** Runs in the window in which the test ran (not skipped). */
  runs: number;
  /** Runs in which it was flaky, or failed on a commit where it also passed. */
  flakes: number;
  /** flakes / runs, 0–1. */
  flakeRate: number;
  lastFlake: FlakeEvent;
  reasons: string[];
}

export interface FlakyReport {
  window: number;
  /** How many runs the window actually held. */
  runsInWindow: number;
  flagged: FlakyTest[];
}

/** Parses JSONL history, skipping blank or corrupt lines rather than failing the whole report. */
export function parseHistory(text: string): RunRecord[] {
  const out: RunRecord[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as RunRecord);
    } catch {
      // A half-written line must not hide every other run.
    }
  }
  return out;
}

const passed = (s: TestStatus) => s === 'expected' || s === 'flaky';

export function flakyReport(
  history: RunRecord[],
  { window = DEFAULT_WINDOW, minFlaky = DEFAULT_MIN_FLAKY } = {},
): FlakyReport {
  // The file is appended in run order; the newest runs are at the end.
  const runs = history.slice(-window);

  // Per test: each run it ran in, oldest first.
  const byTest = new Map<string, { run: RunRecord; status: TestStatus }[]>();
  for (const run of runs) {
    for (const [key, status] of Object.entries(run.tests)) {
      if (status === 'skipped') continue;
      const list = byTest.get(key) ?? [];
      list.push({ run, status });
      byTest.set(key, list);
    }
  }

  // Tests that run only in demo runs (tests/demo) fail on purpose. That can be
  // told only when the window also has ordinary runs for them to be missing from.
  const hasOrdinaryRuns = runs.some((r) => !r.demo);

  const flagged: FlakyTest[] = [];
  for (const [key, entries] of byTest) {
    if (hasOrdinaryRuns && entries.every((e) => e.run.demo)) continue;

    const flakyRuns = entries.filter((e) => e.status === 'flaky');

    // Same commit, different outcome: the code didn't change, the result did.
    const bySha = new Map<string, typeof entries>();
    for (const e of entries) bySha.set(e.run.sha, [...(bySha.get(e.run.sha) ?? []), e]);
    const switchShas = [...bySha.entries()]
      .filter(([, es]) => es.some((e) => passed(e.status)) && es.some((e) => e.status === 'unexpected'))
      .map(([sha]) => sha);
    const switchFailures = entries.filter((e) => e.status === 'unexpected' && switchShas.includes(e.run.sha));

    const reasons: string[] = [];
    if (flakyRuns.length >= minFlaky) {
      reasons.push(`flaky in ${flakyRuns.length} of the last ${runs.length} runs`);
    }
    for (const sha of switchShas) reasons.push(`passed and failed on the same commit ${sha.slice(0, 7)}`);
    if (reasons.length === 0) continue;

    const events = [...flakyRuns, ...switchFailures].sort((a, b) =>
      a.run.timestamp.localeCompare(b.run.timestamp),
    );
    const last = events[events.length - 1];
    flagged.push({
      key,
      runs: entries.length,
      flakes: events.length,
      flakeRate: events.length / entries.length,
      lastFlake: {
        run_id: last.run.run_id,
        sha: last.run.sha,
        timestamp: last.run.timestamp,
        status: last.status,
      },
      reasons,
    });
  }

  flagged.sort((a, b) => b.flakeRate - a.flakeRate || b.flakes - a.flakes || a.key.localeCompare(b.key));
  return { window, runsInWindow: runs.length, flagged };
}
