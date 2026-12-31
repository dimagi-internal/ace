import { defineConfig } from 'vitest/config';
import base from './vitest.config.ts';

/** Wording, docs and bookkeeping: `npm run test:advisory`. CI reports a failure and never blocks on it. */
export default defineConfig({
  test: { ...base.test, include: ['test/**/*.advisory.test.ts'], exclude: ['test/eval/**'] },
});
