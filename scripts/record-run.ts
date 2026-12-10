/**
 * Turns one CI run's Playwright JSON report(s) into a single history line and
 * appends it to a JSONL file, keeping the newest MAX_RUNS lines.
 *
 *   npx tsx scripts/record-run.ts <history.jsonl> <results.json> [more results.json...]
 *
 * CI runs one job per project, so a run has several results.json files; they
 * are merged into one line. Run metadata comes from the standard GitHub Actions
 * environment variables, with local fallbacks so the script can be tried by hand.
 */
import fs from 'node:fs';
import path from 'node:path';

export const MAX_RUNS = 60;

export type TestStatus = 'expected' | 'unexpected' | 'flaky' | 'skipped';

export interface RunRecord {
  run_id: string;
  run_attempt: number;
  sha: string;
  branch: string;
  event: string;
  /** True when the failure demo suite ran; its failures are deliberate. */
  demo: boolean;
  timestamp: string;
  stats: Record<TestStatus, number>;
  /** Key: "project › file › describe › title". */
  tests: Record<string, TestStatus>;
}

// The parts of Playwright's JSON report this script reads. The triage agent
// (agent/src/parse.ts) extends these with the fields it needs.
export interface JsonTest {
  projectName: string;
  status: TestStatus;
}
export interface JsonSpec {
  title: string;
  file: string;
  tests: JsonTest[];
}
export interface JsonSuite {
  title: string;
  file: string;
  specs?: JsonSpec[];
  suites?: JsonSuite[];
}
export interface JsonReport {
  stats: { startTime: string };
  suites: JsonSuite[];
}

/** The history key of one test: "project › file › describe › title". */
export function testKey(project: string, file: string, describes: string[], title: string): string {
  return [project, file, ...describes, title].join(' › ');
}

/** Flattens a report to "project › file › describe › title" → status. */
export function collectTests(report: JsonReport): Record<string, TestStatus> {
  const out: Record<string, TestStatus> = {};
  const walk = (suite: JsonSuite, titles: string[]) => {
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests) {
        out[testKey(t.projectName, spec.file, titles, spec.title)] = t.status;
      }
    }
    for (const child of suite.suites ?? []) walk(child, [...titles, child.title]);
  };
  // A top-level suite is a file; its title is the file path, already in the key.
  for (const fileSuite of report.suites) walk(fileSuite, []);
  return out;
}

// When the same test ran in more than one job (the setup project runs in both
// the ui-chromium and a11y jobs), the worse status is kept.
const SEVERITY: Record<TestStatus, number> = { skipped: 0, expected: 1, flaky: 2, unexpected: 3 };

export function buildRecord(reports: JsonReport[], env: NodeJS.ProcessEnv): RunRecord {
  const tests: Record<string, TestStatus> = {};
  for (const r of reports) {
    for (const [key, status] of Object.entries(collectTests(r))) {
      const prev = tests[key];
      if (!prev || SEVERITY[status] > SEVERITY[prev]) tests[key] = status;
    }
  }

  const stats: Record<TestStatus, number> = { expected: 0, unexpected: 0, flaky: 0, skipped: 0 };
  for (const s of Object.values(tests)) stats[s]++;

  const starts = reports.map((r) => r.stats.startTime).sort();
  return {
    run_id: env.GITHUB_RUN_ID ?? `local-${Date.now()}`,
    run_attempt: Number(env.GITHUB_RUN_ATTEMPT ?? 1),
    // On pull_request events GITHUB_SHA is a temporary merge commit that changes
    // whenever main moves; CI passes the PR's head commit as HEAD_SHA instead.
    sha: env.HEAD_SHA || env.GITHUB_SHA || 'local',
    // GITHUB_HEAD_REF is the PR branch; GITHUB_REF_NAME is "<n>/merge" on PRs.
    branch: env.GITHUB_HEAD_REF || env.GITHUB_REF_NAME || 'local',
    event: env.GITHUB_EVENT_NAME ?? 'local',
    demo: env.DEMO_FAILURES === '1',
    timestamp: starts[0] ?? new Date().toISOString(),
    stats,
    tests,
  };
}

/**
 * Appends a record to existing JSONL text and keeps the newest `max` lines.
 * A re-run of the same run attempt replaces its earlier line instead of adding a duplicate.
 */
export function appendRecord(existing: string, record: RunRecord, max = MAX_RUNS): string {
  const lines = existing
    .split('\n')
    .filter((l) => l.trim() !== '')
    .filter((l) => {
      const r = JSON.parse(l) as RunRecord;
      return !(r.run_id === record.run_id && r.run_attempt === record.run_attempt);
    });
  lines.push(JSON.stringify(record));
  return lines.slice(-max).join('\n') + '\n';
}

function main(argv: string[]) {
  const [historyFile, ...resultFiles] = argv;
  if (!historyFile || resultFiles.length === 0) {
    console.error('Usage: tsx scripts/record-run.ts <history.jsonl> <results.json> [...]');
    process.exit(2);
  }

  const reports = resultFiles.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')) as JsonReport);
  const record = buildRecord(reports, process.env);

  const existing = fs.existsSync(historyFile) ? fs.readFileSync(historyFile, 'utf8') : '';
  fs.mkdirSync(path.dirname(historyFile), { recursive: true });
  fs.writeFileSync(historyFile, appendRecord(existing, record));

  const { expected, unexpected, flaky, skipped } = record.stats;
  console.log(
    `Recorded run ${record.run_id} (attempt ${record.run_attempt}) from ${resultFiles.length} report(s): ` +
      `${expected} passed, ${unexpected} failed, ${flaky} flaky, ${skipped} skipped → ${historyFile}`,
  );
}

if (require.main === module) main(process.argv.slice(2));
