import { defineConfig } from 'vitest/config';

// Golden-image tests drive a real headless Chromium, so they run on their own
// (one worker, generous timeout) instead of inside the fast unit run.
export default defineConfig({
  test: {
    include: ['packages/render/test/**/*.golden.test.ts'],
    environment: 'node',
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    globalSetup: ['packages/render/test/golden-setup.ts'],
  },
});
