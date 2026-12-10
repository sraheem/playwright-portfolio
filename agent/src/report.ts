/**
 * Renders the triage as Markdown for the GitHub Actions job summary: a
 * summary line, a table, a details block per failure and the flaky-test
 * section. Written to $GITHUB_STEP_SUMMARY when set, otherwise to stdout.
 */
import fs from 'node:fs';
import type { Usage } from './classify';
import type { FlakyReport } from './flaky';
import type { Failure } from './parse';
import type { Category, Triage } from './types';

export interface TriagedFailure {
  failure: Failure;
  triage: Triage;
}

export interface ReportInput {
  triaged: TriagedFailure[];
  /** The flaky report, or why there isn't one. */
  flaky: FlakyReport | { unavailable: string };
  classifier: {
    /** "claude" when a key was set and used; otherwise why only rules ran. */
    mode: 'claude' | 'rules-only';
    note?: string;
    model?: string;
    calls: number;
    usage: Usage;
  };
  /** Link to the run, shown in the header when known. */
  runUrl?: string;
}

const LABEL: Record<Category, string> = {
  'product-bug': 'product bug',
  'test-bug': 'test bug',
  flaky: 'flaky',
  environment: 'environment',
  'product-bug-fixed': 'known defect passed',
  unknown: 'unclassified',
};

// Haiku 5.5 list prices per million tokens, for prompts up to 100K tokens.
const PRICE_PER_MTOK = { input: 0.1, output: 0.5 };

export function estimateCost(usage: Usage): number {
  return (
    (usage.input_tokens * PRICE_PER_MTOK.input + usage.output_tokens * PRICE_PER_MTOK.output) / 1_000_000
  );
}

/** Makes text safe for one table cell. */
function cell(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const short = flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
  return short.replace(/\|/g, '\\|');
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function testName(f: Failure): string {
  return f.titlePath.join(' › ');
}

export function summaryLine(triaged: TriagedFailure[]): string {
  const count = (c: Category) => triaged.filter((t) => t.triage.category === c).length;
  const n = triaged.length;
  const parts = [
    `${count('product-bug')} product`,
    `${count('test-bug')} test`,
    `${count('environment')} env`,
    `${count('flaky')} flaky`,
  ];
  if (count('product-bug-fixed')) parts.push(`${count('product-bug-fixed')} known defect passed`);
  if (count('unknown')) parts.push(`${count('unknown')} unclassified`);
  return `**${n} ${n === 1 ? 'failure' : 'failures'}**: ${parts.join(', ')}`;
}

function confidence(t: Triage): string {
  if (t.source === 'rule') return '1.00 (rule)';
  if (t.source === 'none') return '–';
  return t.confidence.toFixed(2);
}

function decidedBy(t: Triage, model?: string): string {
  if (t.source === 'rule') return `rule \`${t.rule}\``;
  if (t.source === 'claude') return `Claude (${model ?? 'classifier'})`;
  return 'nobody';
}

function details(t: TriagedFailure, model?: string): string {
  const { failure: f, triage } = t;
  const lines = [
    `<details><summary><b>${escapeHtml(testName(f))}</b>: ${LABEL[triage.category]}</summary>`,
    '',
    `- **Where:** \`${f.sourceFile}:${f.line}\` in project \`${f.project}\`, ${f.retries + 1} attempt(s), last ${f.finalStatus}`,
    `- **Decided by:** ${decidedBy(triage, model)}`,
    `- **Evidence:** ${triage.evidence}`,
    `- **Suggested fix:** ${triage.suggested_fix}`,
  ];
  if (f.error) {
    const excerpt = f.error.message.split('\n').slice(0, 12).join('\n').trim();
    lines.push('', '```', excerpt, '```');
  }
  lines.push('', '</details>');
  return lines.join('\n');
}

function flakySection(flaky: ReportInput['flaky']): string {
  const out = ['### Flaky tests from run history', ''];
  if ('unavailable' in flaky) {
    out.push(`Run history not available: ${flaky.unavailable}`);
    return out.join('\n');
  }
  if (flaky.flagged.length === 0) {
    out.push(`No flaky tests in the last ${flaky.runsInWindow} runs.`);
    return out.join('\n');
  }
  out.push(
    `Flagged when flaky in 2 or more of the last ${flaky.window} runs, or when it passed and failed on the same commit. ` +
      `The window holds ${flaky.runsInWindow} runs.`,
    '',
    '| Test | Flake rate | Last flaked | Why |',
    '| --- | --- | --- | --- |',
  );
  for (const t of flaky.flagged) {
    const rate = `${Math.round(t.flakeRate * 100)}% (${t.flakes} of ${t.runs} runs)`;
    const last = `${t.lastFlake.timestamp.slice(0, 16).replace('T', ' ')} UTC, run ${t.lastFlake.run_id} (${t.lastFlake.sha.slice(0, 7)})`;
    out.push(`| ${cell(t.key, 200)} | ${rate} | ${last} | ${cell(t.reasons.join('; '))} |`);
  }
  return out.join('\n');
}

function classifierNote(c: ReportInput['classifier'], unknownCount: number): string {
  if (c.mode === 'rules-only') {
    const left = unknownCount
      ? ` ${unknownCount} failure(s) that no rule could decide are listed as unclassified.`
      : '';
    return `> **Rules only.** ${c.note ?? 'Claude was not called.'}${left}`;
  }
  const cost = estimateCost(c.usage);
  const parts = [
    `Classifier: ${c.model}, ${c.calls} call(s), ${c.usage.input_tokens} input + ${c.usage.output_tokens} output tokens (about $${cost.toFixed(4)}).`,
  ];
  if (c.note) parts.push(c.note);
  return `<sub>${parts.join(' ')}</sub>`;
}

export function renderReport(input: ReportInput): string {
  const { triaged, classifier } = input;
  const out = ['## Failure triage', ''];
  if (input.runUrl) out.push(`Run: ${input.runUrl}`, '');

  if (triaged.length === 0) {
    out.push('No failed or flaky tests in this run.');
  } else {
    out.push(
      summaryLine(triaged),
      '',
      '| Test | Category | Confidence | Evidence |',
      '| --- | --- | --- | --- |',
    );
    for (const t of triaged) {
      out.push(
        `| ${cell(testName(t.failure), 120)} | ${LABEL[t.triage.category]} | ${confidence(t.triage)} | ${cell(t.triage.evidence)} |`,
      );
    }
    out.push('', ...triaged.map((t) => details(t, classifier.model) + '\n'));
  }

  out.push('', flakySection(input.flaky), '');
  const unknownCount = triaged.filter((t) => t.triage.category === 'unknown').length;
  out.push(classifierNote(classifier, unknownCount), '');
  return out.join('\n');
}

/** Appends to the job summary in CI, prints locally. */
export function writeReport(markdown: string, env: NodeJS.ProcessEnv = process.env): string {
  const target = env.GITHUB_STEP_SUMMARY;
  if (target) {
    fs.appendFileSync(target, markdown);
    return target;
  }
  process.stdout.write(markdown);
  return 'stdout';
}
