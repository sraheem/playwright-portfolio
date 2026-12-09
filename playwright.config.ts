import { defineConfig, devices } from '@playwright/test';
import { STANDARD_USER_STATE } from './src/auth';

const isCI = !!process.env.CI;
// Honour a corporate/sandbox proxy if one is set; unset on GitHub Actions.
const proxyServer = process.env.HTTPS_PROXY ?? process.env.https_proxy;
const proxy = proxyServer ? { server: proxyServer } : undefined;

const sauceDemo = {
  baseURL: process.env.UI_BASE_URL ?? 'https://www.saucedemo.com',
  testIdAttribute: 'data-test',
};

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  workers: isCI ? 2 : undefined,
  // json output feeds the failure-triage agent (Week 3)
  reporter: [['list'], ['html', { open: 'never' }], ['json', { outputFile: 'test-results/results.json' }]],
  use: {
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      // Logs in once and saves the session for the UI projects.
      name: 'setup',
      testDir: './tests/setup',
      testMatch: /.*\.setup\.ts/,
      use: { ...devices['Desktop Chrome'], ...sauceDemo },
    },
    {
      name: 'ui-chromium',
      testDir: './tests/ui',
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], ...sauceDemo, storageState: STANDARD_USER_STATE },
    },
    {
      name: 'a11y',
      testDir: './tests/a11y',
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], ...sauceDemo, storageState: STANDARD_USER_STATE },
    },
    {
      // Deliberate failures for the triage agent. Skipped unless DEMO_FAILURES=1;
      // see tests/demo/README.md. One retry everywhere so the flaky case can recover.
      name: 'demo',
      testDir: './tests/demo',
      retries: 1,
      use: { ...devices['Desktop Chrome'], ...sauceDemo },
    },
    {
      name: 'api',
      testDir: './tests/api',
      use: {
        baseURL: process.env.API_BASE_URL ?? 'https://restful-booker.herokuapp.com',
        extraHTTPHeaders: { Accept: 'application/json' },
        proxy,
      },
    },
  ],
});
