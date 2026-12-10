/**
 * Reads Playwright JSON reports and returns one Failure per test that ended
 * `unexpected` (failed, or a test.fail() that passed) or `flaky` (failed, then
 * passed on retry). Everything the rules and the classifier need is collected
 * here, so the later steps never touch the raw report.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  testKey,
  type JsonReport,
  type JsonSpec,
  type JsonSuite,
  type JsonTest,
} from '../../scripts/record-run';

/** Errors and stacks are trimmed to this many characters before they go anywhere. */
export const MAX_ERROR_CHARS = 2048;

// The extra parts of the report the agent reads, on top of what record-run.ts reads.
interface JsonLocation {
  file: string;
  line: number;
  column: number;
}
interface JsonError {
  message?: string;
  stack?: string;
  location?: JsonLocation;
}
interface JsonAttachment {
  name: string;
  contentType: string;
  path?: string;
}
interface JsonResult {
  retry: number;
  status: 'passed' | 'failed' | 'timedOut' | 'skipped' | 'interrupted';
  error?: JsonError;
  errors?: JsonError[];
  attachments?: JsonAttachment[];
}
interface FullTest extends JsonTest {
  expectedStatus: 'passed' | 'failed' | 'timedOut' | 'skipped';
  results: JsonResult[];
}
interface FullSpec extends JsonSpec {
  line: number;
  tests: FullTest[];
}
interface FullSuite extends JsonSuite {
  specs?: FullSpec[];
  suites?: FullSuite[];
}
export interface FullReport extends JsonReport {
  config: { configFile?: string; rootDir: string };
  suites: FullSuite[];
}

export interface Failure {
  /** Same key as the run history: "project › file › describe › title". */
  key: string;
  /** describe blocks then the test title. */
  titlePath: string[];
  project: string;
  /** Spec file relative to the Playwright testDir, as the report gives it. */
  file: string;
  /** Spec file relative to the repository root, for reading the test source. */
  sourceFile: string;
  /** The line in the spec file where it failed (or the test's own line if unknown). */
  line: number;
  status: 'unexpected' | 'flaky';
  /** "failed" for a test.fail() test. */
  expectedStatus: string;
  /** Status of the last attempt. */
  finalStatus: string;
  /** Number of retries that ran (attempts - 1). */
  retries: number;
  /** From the last failed attempt; null when no attempt failed (a test.fail() that passed). */
  error: { message: string; stack: string } | null;
  errorContextPath: string | null;
  tracePath: string | null;
}

// Playwright colours its error messages; the codes are noise to a reader and to Claude.
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*m/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI, '');
}

export function trim(text: string, max = MAX_ERROR_CHARS): string {
  return text.length <= max ? text : `${text.slice(0, max)}\n…[trimmed ${text.length - max} chars]`;
}

/**
 * Attachment paths in the report are absolute on the machine that ran the
 * tests. After CI uploads and another job downloads the artifact, they point
 * nowhere, so they are re-rooted next to the report: Playwright writes the
 * report and the per-test folders into the same output directory.
 */
export function resolveAttachment(attachmentPath: string, reportFile: string): string | null {
  if (fs.existsSync(attachmentPath)) return attachmentPath;
  const parts = attachmentPath.split(/[\\/]/);
  // The per-test folder and the file name, e.g. "cart-badge-…-demo/error-context.md".
  const local = path.join(path.dirname(reportFile), ...parts.slice(-2));
  return fs.existsSync(local) ? local : null;
}

/** Where the spec files live relative to the repository: rootDir minus the config's directory. */
function testDirFromRepo(report: FullReport): string {
  const { configFile, rootDir } = report.config;
  if (!configFile) return path.basename(rootDir);
  return path.relative(path.dirname(configFile), rootDir);
}

/** The deepest stack frame inside the spec file, so a failure inside a page object still points at the test step. */
function failingLine(spec: FullSpec, error: JsonError | undefined): number {
  const stack = error?.stack ?? '';
  const escaped = spec.file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`${escaped}:(\\d+):\\d+`).exec(stack);
  if (match) return Number(match[1]);
  if (error?.location?.file.endsWith(spec.file)) return error.location.line;
  return spec.line;
}

function findAttachment(results: JsonResult[], name: string, reportFile: string): string | null {
  for (const r of results) {
    for (const a of r.attachments ?? []) {
      if (a.name === name && a.path) {
        const resolved = resolveAttachment(a.path, reportFile);
        if (resolved) return resolved;
      }
    }
  }
  return null;
}

export function parseReport(report: FullReport, reportFile: string): Failure[] {
  const testDir = testDirFromRepo(report);
  const failures: Failure[] = [];

  const walk = (suite: FullSuite, describes: string[]) => {
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests) {
        if (t.status !== 'unexpected' && t.status !== 'flaky') continue;
        const results = [...t.results].sort((a, b) => a.retry - b.retry);
        const last = results[results.length - 1];
        const failedAttempts = results.filter((r) => r.status !== 'passed' && r.status !== 'skipped');
        const lastFailed = failedAttempts[failedAttempts.length - 1];
        const err = lastFailed?.error ?? lastFailed?.errors?.[0];

        failures.push({
          key: testKey(t.projectName, spec.file, describes, spec.title),
          titlePath: [...describes, spec.title],
          project: t.projectName,
          file: spec.file,
          sourceFile: path.join(testDir, spec.file),
          line: failingLine(spec, err),
          status: t.status,
          expectedStatus: t.expectedStatus,
          finalStatus: last?.status ?? 'unknown',
          retries: Math.max(0, results.length - 1),
          error: err
            ? {
                message: trim(stripAnsi(err.message ?? '')),
                stack: trim(stripAnsi(err.stack ?? '')),
              }
            : null,
          // Prefer the failed attempts' attachments; fall back to any attempt.
          errorContextPath:
            findAttachment([...failedAttempts].reverse(), 'error-context', reportFile) ??
            findAttachment(results, 'error-context', reportFile),
          tracePath: findAttachment(results, 'trace', reportFile),
        });
      }
    }
    for (const child of suite.suites ?? []) walk(child, [...describes, child.title]);
  };
  for (const fileSuite of report.suites) walk(fileSuite, []);
  return failures;
}

/**
 * Parses several report files (one per CI job). A test that ran in more than
 * one job (the setup project) is kept once, preferring the failed copy.
 */
export function parseReportFiles(files: string[]): Failure[] {
  const byKey = new Map<string, Failure>();
  for (const file of files) {
    const report = JSON.parse(fs.readFileSync(file, 'utf8')) as FullReport;
    for (const f of parseReport(report, file)) {
      const prev = byKey.get(f.key);
      if (!prev || (prev.status === 'flaky' && f.status === 'unexpected')) byKey.set(f.key, f);
    }
  }
  return [...byKey.values()];
}

/** Finds every results.json under a directory (CI downloads one artifact folder per job). */
export function findReportFiles(dir: string, name = 'results.json'): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile() && entry.name === name) out.push(path.join(entry.parentPath, entry.name));
  }
  return out.sort();
}
