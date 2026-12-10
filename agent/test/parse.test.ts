import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findReportFiles, parseReportFiles, resolveAttachment, stripAnsi, trim } from '../src/parse';

const fixtures = path.join(__dirname, '..', 'fixtures');
const demoReport = path.join(fixtures, 'demo-run', 'report.json');

describe('parseReportFiles on a real demo run', () => {
  const failures = parseReportFiles([demoReport]);
  const byTitle = (t: string) => failures.find((f) => f.titlePath.at(-1) === t)!;

  it('returns every unexpected and flaky test, and nothing else', () => {
    expect(failures.map((f) => [f.titlePath.at(-1), f.status]).sort()).toEqual([
      ['cart badge counts the item just added', 'unexpected'],
      ['login form renders promptly', 'flaky'],
      ['problem_user can sort products by price, low to high', 'unexpected'],
      ['storefront home page opens', 'unexpected'],
    ]);
  });

  it('builds the same key the run history uses', () => {
    expect(byTitle('storefront home page opens').key).toBe(
      'demo › demo/storefront.spec.ts › storefront home page opens',
    );
  });

  it('records project, files, failing line and retries', () => {
    const f = byTitle('cart badge counts the item just added');
    expect(f).toMatchObject({
      project: 'demo',
      file: 'demo/cart-badge.spec.ts',
      sourceFile: path.join('tests', 'demo', 'cart-badge.spec.ts'),
      line: 8,
      retries: 1,
      finalStatus: 'failed',
      expectedStatus: 'passed',
    });
  });

  it('keeps the error of the failed attempt for a flaky test, without colour codes', () => {
    const f = byTitle('login form renders promptly');
    expect(f.finalStatus).toBe('passed');
    expect(f.error?.message).toContain('toBeVisible');
    expect(f.error?.message).not.toContain('\u001b[');
  });

  it('re-roots attachment paths from the CI runner next to the report', () => {
    const f = byTitle('storefront home page opens');
    expect(f.errorContextPath).toBe(
      path.join(
        fixtures,
        'demo-run',
        'storefront-storefront-home-page-opens-demo-retry1',
        'error-context.md',
      ),
    );
    // Traces were not copied into the fixture, so the path can't be resolved.
    expect(f.tracePath).toBeNull();
  });
});

describe('parseReportFiles on a test.fail() that passed', () => {
  const failures = parseReportFiles([path.join(fixtures, 'known-defect-passed.json')]);

  it('includes describe blocks in the title path and has no error', () => {
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({
      titlePath: ['Known product defects', 'problem_user sees the correct product images'],
      expectedStatus: 'failed',
      finalStatus: 'passed',
      status: 'unexpected',
      error: null,
      line: 9,
    });
  });
});

describe('helpers', () => {
  it('dedupes a test seen in two reports, keeping the failed copy', () => {
    const twice = parseReportFiles([demoReport, demoReport]);
    expect(twice).toHaveLength(4);
  });

  it('trims long text and says how much was cut', () => {
    const out = trim('x'.repeat(3000));
    expect(out.startsWith('x'.repeat(2048))).toBe(true);
    expect(out).toContain('[trimmed 952 chars]');
    expect(trim('short')).toBe('short');
  });

  it('strips ANSI colour codes', () => {
    expect(stripAnsi('\u001b[31mred\u001b[39m')).toBe('red');
  });

  it('returns null for an attachment that exists nowhere', () => {
    expect(resolveAttachment('/nowhere/dir/file.md', demoReport)).toBeNull();
  });

  it('finds report files recursively', () => {
    expect(findReportFiles(fixtures, 'report.json')).toEqual([demoReport]);
    expect(findReportFiles(path.join(fixtures, 'missing'))).toEqual([]);
  });
});
