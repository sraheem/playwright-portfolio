/**
 * Deterministic rules, applied before any call to Claude. Each one fires only
 * when the signal is unambiguous, so a rule is never wrong in a way a model
 * would be right. Anything no rule matches goes to the classifier.
 */
import type { Failure } from './parse';
import type { Triage } from './types';

interface EnvironmentPattern {
  name: string;
  pattern: RegExp;
  meaning: string;
}

/** Signals that the system under test (or the network to it) was down, not the test or the product. */
export const ENVIRONMENT_PATTERNS: EnvironmentPattern[] = [
  {
    name: 'connection-error',
    pattern: /\b(ECONNREFUSED|ENOTFOUND|ECONNRESET|EAI_AGAIN)\b/,
    meaning: 'the connection to the server failed',
  },
  {
    name: 'browser-network-error',
    pattern: /net::ERR_[A-Z_]+/,
    meaning: 'the browser could not reach the site',
  },
  {
    name: 'navigation-timeout',
    pattern: /page\.(goto|reload|goBack|goForward): Timeout \d+ms exceeded/,
    meaning: 'the page never finished loading',
  },
  {
    name: 'server-error',
    // A 5xx status line, or an expected 2xx that came back as a 5xx.
    pattern:
      /\b5\d\d (Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout)\b|Expected: 2\d\d\s*\n\s*Received: 5\d\d/,
    meaning: 'the server answered with a 5xx error',
  },
];

function firstLine(text: string): string {
  return (text.split('\n').find((l) => l.trim() !== '') ?? '').trim();
}

export function applyRules(f: Failure): Triage | null {
  // A test.fail() test is expected to fail; passing means the defect may be gone.
  if (f.expectedStatus === 'failed' && f.finalStatus === 'passed') {
    return {
      category: 'product-bug-fixed',
      confidence: 1,
      evidence: 'Marked test.fail() for a known defect, but it passed.',
      suggested_fix:
        'Check whether the defect was fixed in the app. If it was, remove test.fail() so the test guards the fix; if not, the test no longer reproduces the defect and needs updating.',
      source: 'rule',
      rule: 'known-defect-passed',
    };
  }

  // Playwright's own verdict: failed at least once, then passed on a retry.
  if (f.status === 'flaky') {
    const cause = f.error ? ` First failure: ${firstLine(f.error.message)}` : '';
    return {
      category: 'flaky',
      confidence: 1,
      evidence: `Failed, then passed on retry (${f.retries} ${f.retries === 1 ? 'retry' : 'retries'}).${cause}`,
      suggested_fix:
        'Find the race: look at the failed attempt in the trace and replace any timing assumption with a web-first assertion or a wait on the real condition. Check the flaky-test section for how often it happens.',
      source: 'rule',
      rule: 'passed-on-retry',
    };
  }

  const message = f.error?.message ?? '';
  for (const env of ENVIRONMENT_PATTERNS) {
    const match = env.pattern.exec(message);
    if (match) {
      return {
        category: 'environment',
        confidence: 1,
        evidence: `"${match[0].trim()}": ${env.meaning}.`,
        suggested_fix:
          'Check whether the site or API was up at the time of the run (re-run the job, or open the URL). No code change is needed if it was an outage.',
        source: 'rule',
        rule: env.name,
      };
    }
  }

  return null;
}
