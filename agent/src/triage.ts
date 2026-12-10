/**
 * Runs every failure through the rules, then sends what is left to Claude,
 * up to a per-run cap. With no client (no API key) the rules still run and
 * the rest are reported as unclassified.
 */
import { MAX_TOKENS, MODEL, classifyFailure, loadPrompt, type MessagesClient, type Usage } from './classify';
import type { Failure } from './parse';
import type { ReportInput, TriagedFailure } from './report';
import { applyRules } from './rules';
import type { Triage } from './types';

/** At most this many failures go to Claude per run; the rest are left unclassified. */
export const MAX_CLAUDE_FAILURES = 10;

function notSent(reason: string): Triage {
  return {
    category: 'unknown',
    confidence: 0,
    evidence: `Not sent to Claude: ${reason}.`,
    suggested_fix: 'Triage by hand: open the HTML report and the trace.',
    source: 'none',
  };
}

export async function triageFailures(
  failures: Failure[],
  options: { client: MessagesClient | null; repoRoot: string; maxClaude?: number; noClientReason?: string },
): Promise<{ triaged: TriagedFailure[]; classifier: ReportInput['classifier'] }> {
  const max = options.maxClaude ?? MAX_CLAUDE_FAILURES;
  const usage: Usage = { input_tokens: 0, output_tokens: 0 };
  const noClientReason = options.noClientReason ?? 'no ANTHROPIC_API_KEY is set';
  let sent = 0;
  let overCap = 0;
  let authFailed = false;
  const system = options.client ? loadPrompt() : '';

  const triaged: TriagedFailure[] = [];
  for (const failure of failures) {
    const byRule = applyRules(failure);
    if (byRule) {
      triaged.push({ failure, triage: byRule });
    } else if (!options.client) {
      triaged.push({ failure, triage: notSent(noClientReason) });
    } else if (authFailed) {
      triaged.push({ failure, triage: notSent('the API key was rejected') });
    } else if (sent >= max) {
      overCap++;
      triaged.push({ failure, triage: notSent(`over the limit of ${max} failures per run`) });
    } else {
      sent++;
      const result = await classifyFailure(options.client, failure, { repoRoot: options.repoRoot, system });
      usage.input_tokens += result.usage.input_tokens;
      usage.output_tokens += result.usage.output_tokens;
      authFailed ||= !!result.authFailed;
      triaged.push({ failure, triage: result.triage });
    }
  }

  if (!options.client) {
    return {
      triaged,
      classifier: { mode: 'rules-only', note: `Claude was not called: ${noClientReason}.`, calls: 0, usage },
    };
  }
  const notes: string[] = [];
  if (overCap) notes.push(`${overCap} failure(s) were over the limit of ${max} per run and were not sent.`);
  if (authFailed) notes.push('The API key was rejected (401/403); check the ANTHROPIC_API_KEY secret.');
  return {
    triaged,
    classifier: {
      mode: 'claude',
      model: `${MODEL}, max_tokens ${MAX_TOKENS}`,
      calls: sent,
      usage,
      note: notes.join(' ') || undefined,
    },
  };
}
