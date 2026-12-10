import path from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { TRIAGE_TOOL, type MessagesClient } from '../src/classify';
import { parseReportFiles, type Failure } from '../src/parse';
import { triageFailures } from '../src/triage';

const repoRoot = path.join(__dirname, '..', '..');
const demo = parseReportFiles([path.join(__dirname, '..', 'fixtures', 'demo-run', 'report.json')]);

function answering(category: string) {
  let calls = 0;
  const client: MessagesClient = {
    messages: {
      create() {
        calls++;
        return Promise.resolve({
          stop_reason: 'tool_use',
          content: [
            {
              type: 'tool_use',
              id: 't',
              name: TRIAGE_TOOL.name,
              input: { category, confidence: 0.8, evidence: 'e', suggested_fix: 'f' },
            },
          ],
          usage: { input_tokens: 500, output_tokens: 50 },
        } as unknown as Anthropic.Message);
      },
    },
  };
  return { client, calls: () => calls };
}

describe('triageFailures on the demo run', () => {
  it('without a key: rules decide two, the other two are unclassified, nothing is called', async () => {
    const { triaged, classifier } = await triageFailures(demo, { client: null, repoRoot });
    const byTitle = Object.fromEntries(triaged.map((t) => [t.failure.titlePath.at(-1), t.triage]));
    expect(byTitle['storefront home page opens']).toMatchObject({ category: 'environment', source: 'rule' });
    expect(byTitle['login form renders promptly']).toMatchObject({ category: 'flaky', source: 'rule' });
    expect(byTitle['cart badge counts the item just added']).toMatchObject({
      category: 'unknown',
      source: 'none',
    });
    expect(byTitle['problem_user can sort products by price, low to high'].category).toBe('unknown');
    expect(classifier).toMatchObject({ mode: 'rules-only', calls: 0 });
  });

  it('with a client: only the two undecided failures go to Claude', async () => {
    const fake = answering('test-bug');
    const { triaged, classifier } = await triageFailures(demo, { client: fake.client, repoRoot });
    expect(fake.calls()).toBe(2);
    expect(triaged.filter((t) => t.triage.source === 'claude')).toHaveLength(2);
    expect(classifier).toMatchObject({
      mode: 'claude',
      calls: 2,
      usage: { input_tokens: 1000, output_tokens: 100 },
    });
  });
});

describe('the per-run cap', () => {
  const many: Failure[] = Array.from({ length: 13 }, (_, i) => ({
    ...demo.find((f) => f.titlePath.at(-1) === 'cart badge counts the item just added')!,
    key: `k${i}`,
  }));

  it('sends at most 10 failures and says how many were left out', async () => {
    const fake = answering('product-bug');
    const { triaged, classifier } = await triageFailures(many, { client: fake.client, repoRoot });
    expect(fake.calls()).toBe(10);
    expect(triaged.filter((t) => t.triage.category === 'unknown')).toHaveLength(3);
    expect(classifier.note).toContain('3 failure(s) were over the limit of 10');
  });

  it('stops calling after the key is rejected', async () => {
    let calls = 0;
    const client: MessagesClient = {
      messages: {
        create() {
          calls++;
          return Promise.reject(Object.assign(new Error('401 invalid x-api-key'), { status: 401 }));
        },
      },
    };
    const { triaged, classifier } = await triageFailures(many.slice(0, 3), { client, repoRoot });
    expect(calls).toBe(1);
    expect(triaged[2].triage.evidence).toContain('API key was rejected');
    expect(classifier.note).toContain('check the ANTHROPIC_API_KEY secret');
  });
});
