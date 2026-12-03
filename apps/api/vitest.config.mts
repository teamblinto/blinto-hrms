import { defineConfig } from 'vitest/config';

// Unit specs only. Integration tests (real Postgres) run from vitest.it.config.mts.
export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['src/**/*.spec.ts'],
    restoreMocks: true,
    setupFiles: ['test/setup-env.ts'],
  },
});
