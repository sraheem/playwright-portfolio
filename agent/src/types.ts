/** The four categories Claude may choose from. */
export const CLAUDE_CATEGORIES = ['product-bug', 'test-bug', 'flaky', 'environment'] as const;
export type ClaudeCategory = (typeof CLAUDE_CATEGORIES)[number];

/**
 * Every category the report can show. `product-bug-fixed` comes only from a
 * rule (a test.fail() test that passed); `unknown` means nobody could classify
 * it: no API key, the per-run cap was reached, or Claude's answer was invalid twice.
 */
export type Category = ClaudeCategory | 'product-bug-fixed' | 'unknown';

export interface Triage {
  category: Category;
  /** 0–1. Rules are certain by construction and report 1. */
  confidence: number;
  evidence: string;
  suggested_fix: string;
  /** Who decided: a named rule, Claude, or nobody. */
  source: 'rule' | 'claude' | 'none';
  /** The rule's name when source is "rule". */
  rule?: string;
}
