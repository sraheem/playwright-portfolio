import { defineConfig } from 'vitest/config';

// Unit tests for the triage agent. Playwright specs live in tests/ and end in
// .spec.ts; vitest only looks in agent/ for .test.ts, so neither runner picks
// up the other's files.
export default defineConfig({
  test: {
    include: ['agent/test/**/*.test.ts'],
  },
});
