import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['website/src/**/*.test.ts', 'packages/*/src/**/*.test.ts', 'scripts/**/*.test.ts'],
    // `yarn test:coverage`: what the unit tests run of the packages (the site's share is the e2e suite's).
    coverage: {
      provider: 'v8',
      include: ['packages/core/src/**/*.ts', 'packages/cli/src/**/*.ts', 'packages/mcp/src/**/*.ts'],
      exclude: ['**/*.test.ts', '**/index.ts', 'packages/*/src/i18n/*.json'],
      reporter: ['text-summary', 'text', 'html'],
      reportsDirectory: 'coverage',
    },
  },
});
