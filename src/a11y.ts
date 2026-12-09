import fs from 'node:fs';
import path from 'node:path';
import { AxeBuilder } from '@axe-core/playwright';
import { type Page, type TestInfo, expect } from '@playwright/test';

/** AODA requires WCAG 2.0 AA; 2.1 AA is the current common target. */
export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
/** Best-practice rules are not WCAG failures but are worth tracking (e.g. a missing h1). */
export const SCAN_TAGS = [...WCAG_TAGS, 'best-practice'];

export const BASELINE_PATH = path.join(__dirname, '..', 'tests', 'a11y', 'baseline.json');

export interface BaselineEntry {
  rule: string;
  level: 'wcag' | 'best-practice';
  impact: string | null;
  target: string;
  help: string;
}
type Baseline = Record<string, BaselineEntry[]>;

const keyOf = (e: Pick<BaselineEntry, 'rule' | 'target'>) => `${e.rule} @ ${e.target}`;

function readBaseline(): Baseline {
  return fs.existsSync(BASELINE_PATH) ? (JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8')) as Baseline) : {};
}

/**
 * Scans the page with axe and fails only on violations that are not in the
 * committed baseline (matched on rule id + element target).
 * Set UPDATE_A11Y_BASELINE=1 to record the current violations as the baseline.
 */
export async function expectNoNewViolations(page: Page, pageName: string, testInfo: TestInfo) {
  const results = await new AxeBuilder({ page }).withTags(SCAN_TAGS).analyze();

  const found: BaselineEntry[] = results.violations.flatMap((v) =>
    v.nodes.map((n) => ({
      rule: v.id,
      level: v.tags.some((t) => WCAG_TAGS.includes(t)) ? ('wcag' as const) : ('best-practice' as const),
      impact: v.impact ?? null,
      target: n.target.join(' '),
      help: v.help,
    })),
  );
  await testInfo.attach(`axe-${pageName}.json`, {
    body: JSON.stringify({ violations: results.violations, incomplete: results.incomplete }, null, 2),
    contentType: 'application/json',
  });
  // "Incomplete" means axe could not decide (often colour contrast over images): a person must check.
  if (results.incomplete.length) {
    testInfo.annotations.push({
      type: 'a11y-needs-review',
      description: `${pageName}: ${results.incomplete.map((i) => i.id).join(', ')}`,
    });
  }

  if (process.env.UPDATE_A11Y_BASELINE) {
    const baseline = readBaseline();
    baseline[pageName] = found.sort((a, b) => keyOf(a).localeCompare(keyOf(b)));
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(baseline, null, 2) + '\n');
    return;
  }

  const known = new Set((readBaseline()[pageName] ?? []).map(keyOf));
  const current = new Set(found.map(keyOf));
  const fixed = [...known].filter((k) => !current.has(k));
  if (fixed.length) {
    testInfo.annotations.push({
      type: 'a11y-fixed',
      description: `No longer found on ${pageName} (remove from baseline): ${fixed.join('; ')}`,
    });
  }

  const added = found.filter((e) => !known.has(keyOf(e)));
  expect(
    added.map((e) => `${e.level}/${e.impact ?? 'unknown'}: ${keyOf(e)} (${e.help})`),
    `New accessibility violations on ${pageName}`,
  ).toEqual([]);
}
