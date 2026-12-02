import { defineConfig } from 'vitest/config';

// API integration tests against a real Postgres (IT_DATABASE_URL). See test/support.
export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['test/**/*.it-spec.ts'],
    restoreMocks: true,
    setupFiles: ['test/setup-env.ts'],
    globalSetup: ['test/support/global-setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
