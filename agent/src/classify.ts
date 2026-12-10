/**
 * Asks Claude to classify one failure that no rule could decide. One failure
 * per call, structured output through a strictly-typed tool, validated with
 * zod. An invalid answer is retried once, then reported as "unknown".
 */
import fs from 'node:fs';
import path from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import type { Failure } from './parse';
import { CLAUDE_CATEGORIES, type Triage } from './types';

export const MODEL = 'claude-haiku-5-5';
export const MAX_TOKENS = 600;
/** Lines of test source sent on each side of the failing line. */
export const SOURCE_CONTEXT_LINES = 30;
export const MAX_SNAPSHOT_CHARS = 4000;

export const PROMPT_FILE = path.join(__dirname, '..', 'prompts', 'classify.md');

export const TriageSchema = z.object({
  category: z.enum(CLAUDE_CATEGORIES),
  confidence: z.number().min(0).max(1),
  evidence: z.string().trim().min(1),
  suggested_fix: z.string().trim().min(1),
});
export type ClaudeTriage = z.infer<typeof TriageSchema>;

export const TRIAGE_TOOL: Anthropic.Tool = {
  name: 'record_triage',
  description: 'Record the classification of one failed test.',
  strict: true,
  input_schema: {
    type: 'object',
    properties: {
      category: { type: 'string', enum: [...CLAUDE_CATEGORIES] },
      confidence: { type: 'number', description: 'From 0 to 1.' },
      evidence: { type: 'string', description: 'One or two sentences quoting the evidence.' },
      suggested_fix: { type: 'string', description: 'What to change and where.' },
    },
    required: ['category', 'confidence', 'evidence', 'suggested_fix'],
    additionalProperties: false,
  },
};

/** The part of the SDK client this module uses; tests pass a fake. */
export interface MessagesClient {
  messages: { create(body: Anthropic.MessageCreateParamsNonStreaming): PromiseLike<Anthropic.Message> };
}

export interface Usage {
  input_tokens: number;
  output_tokens: number;
}

export interface ClassifyResult {
  triage: Triage;
  usage: Usage;
  /** True when the API refused the key; the caller stops calling. */
  authFailed?: boolean;
}

/** The test source around the failing line, numbered, with the failing line marked. */
export function readSource(f: Failure, repoRoot: string, context = SOURCE_CONTEXT_LINES): string | null {
  const file = path.join(repoRoot, f.sourceFile);
  if (!fs.existsSync(file)) return null;
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const start = Math.max(1, f.line - context);
  const end = Math.min(lines.length, f.line + context);
  const width = String(end).length;
  const out: string[] = [];
  for (let n = start; n <= end; n++) {
    out.push(`${n === f.line ? '>' : ' '} ${String(n).padStart(width)} | ${lines[n - 1]}`);
  }
  return out.join('\n');
}

/**
 * The "# Page snapshot" section of Playwright's error-context.md, if it has
 * one. The file's other sections (its own instructions to an AI, the error,
 * the test source) are left out: the error and source are sent separately.
 */
export function readSnapshot(errorContextPath: string | null, max = MAX_SNAPSHOT_CHARS): string | null {
  if (!errorContextPath || !fs.existsSync(errorContextPath)) return null;
  const text = fs.readFileSync(errorContextPath, 'utf8');
  const match = /^# Page snapshot\s*\n([\s\S]*?)(?=^# |(?![\s\S]))/m.exec(text);
  const snapshot = match?.[1].trim();
  if (!snapshot) return null;
  return snapshot.length <= max ? snapshot : `${snapshot.slice(0, max)}\n…[snapshot trimmed]`;
}

export function buildUserMessage(f: Failure, source: string | null, snapshot: string | null): string {
  const attempts = f.retries + 1;
  const parts = [
    `## Test\n${f.titlePath.join(' › ')}`,
    `Project: ${f.project}\nFile: ${f.sourceFile}:${f.line}\nAttempts: ${attempts}, all failed`,
    `## Error\n\`\`\`\n${f.error?.message ?? '(no error message)'}\n\`\`\``,
    `## Test source\n\`\`\`ts\n${source ?? '(source not available)'}\n\`\`\``,
  ];
  if (snapshot) parts.push(`## Page snapshot at failure\n\`\`\`yaml\n${snapshot}\n\`\`\``);
  return parts.join('\n\n');
}

export function loadPrompt(file = PROMPT_FILE): string {
  return fs.readFileSync(file, 'utf8');
}

function unknown(evidence: string): Triage {
  return {
    category: 'unknown',
    confidence: 0,
    evidence,
    suggested_fix: 'Triage by hand: open the HTML report and the trace.',
    source: 'none',
  };
}

/** Pulls the tool call out of a response and validates it; returns the problem as a string otherwise. */
export function parseResponse(message: Anthropic.Message): ClaudeTriage | string {
  if (message.stop_reason === 'refusal') return 'Claude declined to answer';
  const call = message.content.find(
    (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use' && b.name === TRIAGE_TOOL.name,
  );
  if (!call) return `no ${TRIAGE_TOOL.name} call (stop reason: ${message.stop_reason})`;
  const parsed = TriageSchema.safeParse(call.input);
  if (!parsed.success) return `invalid answer: ${parsed.error.issues.map((i) => i.message).join('; ')}`;
  return parsed.data;
}

function isAuthError(err: unknown): boolean {
  return (
    typeof err === 'object' && err !== null && 'status' in err && (err.status === 401 || err.status === 403)
  );
}

export async function classifyFailure(
  client: MessagesClient,
  f: Failure,
  options: { repoRoot: string; system?: string },
): Promise<ClassifyResult> {
  const system = options.system ?? loadPrompt();
  const content = buildUserMessage(f, readSource(f, options.repoRoot), readSnapshot(f.errorContextPath));
  const usage: Usage = { input_tokens: 0, output_tokens: 0 };
  let problem = '';

  // One try, plus one retry when the answer doesn't match the schema.
  for (let attempt = 1; attempt <= 2; attempt++) {
    let message: Anthropic.Message;
    try {
      message = await client.messages.create({
        model: MODEL,
        max_tokens: MAX_TOKENS,
        system,
        tools: [TRIAGE_TOOL],
        // Forcing the tool guarantees structured output. On Haiku 5.5 a forced
        // tool call skips thinking, which also keeps it inside max_tokens.
        tool_choice: { type: 'tool', name: TRIAGE_TOOL.name },
        messages: [{ role: 'user', content }],
      });
    } catch (err) {
      // The SDK already retries transient errors; a thrown error is final.
      const reason = err instanceof Error ? err.message : String(err);
      return { triage: unknown(`Claude call failed: ${reason}`), usage, authFailed: isAuthError(err) };
    }
    usage.input_tokens += message.usage.input_tokens;
    usage.output_tokens += message.usage.output_tokens;

    const result = parseResponse(message);
    if (typeof result !== 'string') return { triage: { ...result, source: 'claude' }, usage };
    problem = result;
  }
  return { triage: unknown(`Claude's answer was unusable twice (${problem}).`), usage };
}
