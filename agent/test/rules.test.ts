import { describe, expect, it } from 'vitest';
import type { Failure } from '../src/parse';
import { applyRules } from '../src/rules';

function failure(
  overrides: Partial<Failure> = {},
  message = 'Error: expect(locator).toHaveText(expected) failed',
): Failure {
  return {
    key: 'ui-chromium › ui/x.spec.ts › a test',
    titlePath: ['a test'],
    project: 'ui-chromium',
    file: 'ui/x.spec.ts',
    sourceFile: 'tests/ui/x.spec.ts',
    line: 10,
    status: 'unexpected',
    expectedStatus: 'passed',
    finalStatus: 'failed',
    retries: 2,
    error: { message, stack: message },
    errorContextPath: null,
    tracePath: null,
    ...overrides,
  };
}

describe('known-defect-passed rule', () => {
  it('fires for a test.fail() test that passed', () => {
    const t = applyRules(failure({ expectedStatus: 'failed', finalStatus: 'passed', error: null }));
    expect(t).toMatchObject({ category: 'product-bug-fixed', rule: 'known-defect-passed', confidence: 1 });
  });

  it('does not fire for a test.fail() test that failed as expected (Playwright reports that as passing anyway)', () => {
    expect(applyRules(failure({ expectedStatus: 'failed', finalStatus: 'failed' }))).toBeNull();
  });
});

describe('passed-on-retry rule', () => {
  it('classifies a flaky test and quotes the first failure', () => {
    const t = applyRules(
      failure(
        { status: 'flaky', finalStatus: 'passed', retries: 1 },
        'Error: expect(locator).toBeVisible() failed\nmore',
      ),
    );
    expect(t).toMatchObject({ category: 'flaky', rule: 'passed-on-retry' });
    expect(t?.evidence).toContain('1 retry');
    expect(t?.evidence).toContain('toBeVisible() failed');
  });

  it('wins over an environment signal: it recovered, so it was intermittent', () => {
    const t = applyRules(
      failure({ status: 'flaky', finalStatus: 'passed' }, 'page.goto: net::ERR_CONNECTION_RESET'),
    );
    expect(t?.category).toBe('flaky');
  });
});

describe('environment rules', () => {
  it.each([
    ['connection-error', 'Error: apiRequestContext.get: connect ECONNREFUSED 127.0.0.1:443'],
    ['connection-error', 'Error: getaddrinfo ENOTFOUND restful-booker.herokuapp.com'],
    ['browser-network-error', 'Error: page.goto: net::ERR_CONNECTION_REFUSED at https://www.saucedemo.com/'],
    ['browser-network-error', 'Error: page.goto: net::ERR_NAME_NOT_RESOLVED at https://example.invalid/'],
    [
      'navigation-timeout',
      'TimeoutError: page.goto: Timeout 30000ms exceeded.\nCall log:\n  - navigating to "https://www.saucedemo.com/"',
    ],
    ['server-error', 'Error: expect(response).toBeOK()\n← 503 Service Unavailable'],
    ['server-error', 'Error: expect(received).toBe(expected)\n\nExpected: 200\nReceived: 502'],
  ])('%s: %s', (rule, message) => {
    expect(applyRules(failure({}, message))).toMatchObject({ category: 'environment', rule, source: 'rule' });
  });

  it('quotes the matched signal as evidence', () => {
    const t = applyRules(failure({}, 'Error: page.goto: net::ERR_CONNECTION_REFUSED at https://x/'));
    expect(t?.evidence).toContain('net::ERR_CONNECTION_REFUSED');
  });
});

describe('everything else goes to Claude', () => {
  it.each([
    'Error: expect(locator).toHaveText(expected) failed\nExpected: "$7.99"\nReceived: "$29.99"',
    'Error: expect(locator).toHaveText(expected) failed\nError: element(s) not found',
    // A timeout on an assertion is not a navigation timeout.
    'Error: expect(locator).toBeVisible() failed\nTimeout: 5000ms',
    // waitForURL timing out usually means the app did not navigate: product or test, not environment.
    'TimeoutError: page.waitForURL: Timeout 5000ms exceeded.',
    // A 4xx is the API answering, not the API being down.
    'Expected: 200\nReceived: 404',
  ])('%s', (message) => {
    expect(applyRules(failure({}, message))).toBeNull();
  });

  it('returns null for a failure with no error at all', () => {
    expect(applyRules(failure({ error: null }))).toBeNull();
  });
});
