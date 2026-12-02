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
    // Each file boots a Nest app on its own cloned database; at full parallelism the burst of
    // connections gets reset (ECONNRESET), locally through Docker's port proxy and in CI. Two
    // workers proved stable; IT_MAX_WORKERS overrides it.
    maxWorkers: Number(process.env.IT_MAX_WORKERS ?? 2),
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
