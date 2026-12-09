import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'],
    exclude: ['**/*.golden.test.ts', '**/node_modules/**'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts', 'apps/api/src/**/*.ts', 'apps/studio/src/lib/**/*.ts'],
      exclude: [
        '**/index.ts',
        'packages/render/src/browser.ts',
        'packages/render/src/node/**',
        'apps/api/src/main.ts',
      ],
      thresholds: { lines: 85, functions: 85, branches: 75, statements: 85 },
      reporter: ['text-summary', 'lcov'],
    },
  },
});
