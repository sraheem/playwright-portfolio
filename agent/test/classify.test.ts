import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import {
  MAX_TOKENS,
  MODEL,
  TRIAGE_TOOL,
  buildUserMessage,
  classifyFailure,
  loadPrompt,
  readSnapshot,
  readSource,
  type MessagesClient,
} from '../src/classify';
import { parseReportFiles, type Failure } from '../src/parse';

const repoRoot = path.join(__dirname, '..', '..');
const demoReport = path.join(__dirname, '..', 'fixtures', 'demo-run', 'report.json');
const failures = parseReportFiles([demoReport]);
const cartBadge = failures.find((f) => f.titlePath.at(-1) === 'cart badge counts the item just added')!;

function toolResponse(input: unknown): Anthropic.Message {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: MODEL,
    stop_reason: 'tool_use',
    stop_sequence: null,
    content: [{ type: 'tool_use', id: 'toolu_1', name: TRIAGE_TOOL.name, input }],
    usage: { input_tokens: 1000, output_tokens: 100 },
  } as unknown as Anthropic.Message;
}

/** A fake client that returns the queued responses in order and records each request. */
function fakeClient(responses: (Anthropic.Message | Error)[]) {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const client: MessagesClient = {
    messages: {
      create(body) {
        requests.push(body);
        const next = responses.shift();
        if (!next) throw new Error('no more fake responses');
        return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
      },
    },
  };
  return { client, requests };
}

const valid = {
  category: 'test-bug',
  confidence: 0.9,
  evidence: "The badge's test id is shopping-cart-badge, not shopping-cart-badges.",
  suggested_fix: "Use getByTestId('shopping-cart-badge').",
};

describe('classifyFailure', () => {
  it('sends one failure with the prompt, the model, the token cap and a forced tool', async () => {
    const { client, requests } = fakeClient([toolResponse(valid)]);
    const result = await classifyFailure(client, cartBadge, { repoRoot });

    expect(result.triage).toEqual({ ...valid, source: 'claude' });
    expect(result.usage).toEqual({ input_tokens: 1000, output_tokens: 100 });
    expect(requests).toHaveLength(1);
    const req = requests[0];
    expect(req.model).toBe('claude-haiku-5-5');
    expect(req.max_tokens).toBe(MAX_TOKENS);
    expect(req.system).toBe(loadPrompt());
    expect(req.tool_choice).toEqual({ type: 'tool', name: 'record_triage' });
    expect(req.messages).toHaveLength(1);
  });

  it('retries once when the answer does not match the schema, then succeeds', async () => {
    const { client, requests } = fakeClient([
      toolResponse({ ...valid, category: 'banana' }),
      toolResponse(valid),
    ]);
    const result = await classifyFailure(client, cartBadge, { repoRoot });
    expect(requests).toHaveLength(2);
    expect(result.triage.category).toBe('test-bug');
    expect(result.usage.input_tokens).toBe(2000);
  });

  it('falls back to unknown after two invalid answers', async () => {
    const { client, requests } = fakeClient([
      toolResponse({ ...valid, confidence: 7 }),
      toolResponse({ category: 'flaky' }),
    ]);
    const result = await classifyFailure(client, cartBadge, { repoRoot });
    expect(requests).toHaveLength(2);
    expect(result.triage).toMatchObject({ category: 'unknown', source: 'none', confidence: 0 });
    expect(result.triage.evidence).toContain('unusable twice');
  });

  it('treats a response with no tool call or a refusal as invalid', async () => {
    const text = {
      ...toolResponse(valid),
      content: [{ type: 'text', text: 'hmm' }],
      stop_reason: 'end_turn',
    };
    const refusal = { ...toolResponse(valid), stop_reason: 'refusal' };
    const { client } = fakeClient([text as Anthropic.Message, refusal as Anthropic.Message]);
    const result = await classifyFailure(client, cartBadge, { repoRoot });
    expect(result.triage.category).toBe('unknown');
    expect(result.triage.evidence).toContain('declined');
  });

  it('does not retry an API error, and flags an auth failure', async () => {
    const authError = Object.assign(new Error('401 invalid x-api-key'), { status: 401 });
    const { client, requests } = fakeClient([authError]);
    const result = await classifyFailure(client, cartBadge, { repoRoot });
    expect(requests).toHaveLength(1);
    expect(result.authFailed).toBe(true);
    expect(result.triage).toMatchObject({ category: 'unknown' });
    expect(result.triage.evidence).toContain('401 invalid x-api-key');
  });
});

describe('what Claude is shown', () => {
  it('includes the error and ±30 lines of numbered source with the failing line marked', () => {
    const source = readSource(cartBadge, repoRoot)!;
    expect(source).toContain(">  8 |   await expect(page.getByTestId('shopping-cart-badges'))");
    expect(source.split('\n')[0]).toMatch(/^ {3}1 \| import/);

    const msg = buildUserMessage(cartBadge, source, null);
    expect(msg).toContain('cart badge counts the item just added');
    expect(msg).toContain("Locator: getByTestId('shopping-cart-badges')");
    expect(msg).toContain('Attempts: 2');
    expect(msg).not.toContain('Page snapshot');
  });

  it('limits the source window to 30 lines either side', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'src-'));
    fs.writeFileSync(
      path.join(dir, 'long.spec.ts'),
      Array.from({ length: 200 }, (_, i) => `line ${i + 1}`).join('\n'),
    );
    const f = { ...cartBadge, sourceFile: 'long.spec.ts', line: 100 } as Failure;
    const lines = readSource(f, dir)!.split('\n');
    expect(lines).toHaveLength(61);
    expect(lines[0]).toContain('line 70');
    expect(lines[60]).toContain('line 130');
  });

  it('returns null when the source file is missing', () => {
    expect(readSource({ ...cartBadge, sourceFile: 'nope.spec.ts' }, repoRoot)).toBeNull();
  });

  it('sends only the page snapshot section of error-context.md', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-'));
    const file = path.join(dir, 'error-context.md');
    fs.writeFileSync(
      file,
      '# Instructions\n\n- Explain why\n\n# Page snapshot\n\n```yaml\n- button "Login"\n```\n\n# Test source\n\n```ts\nfoo\n```\n',
    );
    const snap = readSnapshot(file)!;
    expect(snap).toContain('- button "Login"');
    expect(snap).not.toContain('Explain why');
    expect(snap).not.toContain('foo');
  });

  it('returns null when error-context has no snapshot (as in the demo run)', () => {
    expect(readSnapshot(cartBadge.errorContextPath)).toBeNull();
    expect(readSnapshot(null)).toBeNull();
  });

  it('never shows Claude the demo README, which names the answers', () => {
    const { client, requests } = fakeClient(failures.map(() => toolResponse(valid)));
    return Promise.all(failures.map((f) => classifyFailure(client, f, { repoRoot }))).then(() => {
      const readme = fs.readFileSync(path.join(repoRoot, 'tests', 'demo', 'README.md'), 'utf8');
      const distinctive = readme.split('\n').filter((l) => l.trim().length > 40);
      for (const req of requests) {
        const sent = JSON.stringify(req);
        for (const line of distinctive) expect(sent).not.toContain(line.trim());
      }
    });
  });
});
