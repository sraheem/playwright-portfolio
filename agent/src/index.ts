/**
 * Failure-triage agent. Reads the Playwright JSON report(s) of a run, classifies
 * each failed or flaky test (rules first, then Claude), adds the flaky-test
 * report from run history, and writes Markdown to the job summary.
 *
 *   npx tsx agent/src/index.ts [--reports <dir>] [--history <runs.jsonl>]
 *
 * --reports  folder searched for results.json files (default: reports, else test-results)
 * --history  history/runs.jsonl from the ci-history branch (optional)
 *
 * ANTHROPIC_API_KEY enables the Claude classifier; without it the report is
 * rules only. The process always exits 0 once it has written a report: the
 * test job has already failed the run, and triage must not add a second red X.
 */
import fs from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { flakyReport, parseHistory } from './flaky';
import { findReportFiles, parseReportFiles } from './parse';
import { renderReport, writeReport, type ReportInput } from './report';
import { triageFailures } from './triage';

function arg(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

function loadFlaky(historyFile: string | undefined): ReportInput['flaky'] {
  if (!historyFile) return { unavailable: 'no history file was given (--history).' };
  if (!fs.existsSync(historyFile)) return { unavailable: `${historyFile} does not exist.` };
  return flakyReport(parseHistory(fs.readFileSync(historyFile, 'utf8')));
}

async function main(argv: string[]) {
  const reportsDir = arg(argv, '--reports') ?? (fs.existsSync('reports') ? 'reports' : 'test-results');
  const reportFiles = findReportFiles(reportsDir);
  console.error(`Reports: ${reportFiles.length ? reportFiles.join(', ') : `none under ${reportsDir}`}`);

  const failures = parseReportFiles(reportFiles);
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  const client = apiKey ? new Anthropic({ apiKey }) : null;
  console.error(
    client
      ? `${failures.length} failure(s); classifier on.`
      : `${failures.length} failure(s); no ANTHROPIC_API_KEY, rules only.`,
  );

  const { triaged, classifier } = await triageFailures(failures, { client, repoRoot: process.cwd() });
  const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = process.env;
  const markdown = renderReport({
    triaged,
    flaky: loadFlaky(arg(argv, '--history')),
    classifier,
    runUrl:
      GITHUB_SERVER_URL && GITHUB_REPOSITORY && GITHUB_RUN_ID
        ? `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`
        : undefined,
  });
  if (reportFiles.length === 0) {
    // Still write a summary, so a missing artifact is visible rather than silent.
    writeReport(`## Failure triage\n\nNo results.json found under \`${reportsDir}\`; nothing to triage.\n`);
    return;
  }
  console.error(`Report written to ${writeReport(markdown)}`);
}

main(process.argv.slice(2)).catch((err: unknown) => {
  console.error('Triage failed:', err);
  process.exit(1);
});
