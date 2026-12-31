import { defineConfig, devices, type Project } from '@playwright/test';

import { BASE_URL, WEB_PORT } from './support/env.mjs';

/**
 * E2E against the built API + web on a fresh `hrms_e2e` database (migrations + seed-demo).
 * Browsers: E2E_BROWSERS (comma list; default chromium — the PR job). Each browser runs at
 * desktop 1280×800 and phone 390×844. E2E_CHANNEL=chrome uses the installed Chrome.
 */
const browsers = (process.env.E2E_BROWSERS ?? 'chromium').split(',').map((b) => b.trim());
const DEVICE = {
  chromium: devices['Desktop Chrome'],
  firefox: devices['Desktop Firefox'],
  webkit: devices['Desktop Safari'],
} as const;

const projects: Project[] = browsers.flatMap((browser) => {
  const base = DEVICE[browser as keyof typeof DEVICE];
  if (!base) throw new Error(`Unknown browser in E2E_BROWSERS: ${browser}`);
  return [
    {
      name: `${browser}-desktop`,
      use: { ...base, viewport: { width: 1280, height: 800 } },
    },
    {
      name: `${browser}-phone`,
      use: {
        ...base,
        viewport: { width: 390, height: 844 },
        // Firefox has no mobile emulation; the viewport alone drives the phone layout.
        hasTouch: browser !== 'firefox',
        isMobile: browser === 'chromium',
      },
    },
  ];
});

export default defineConfig({
  testDir: './journeys',
  outputDir: '../test-results/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 2 : 4,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never', outputFolder: '../playwright-report' }]]
    : [['list']],
  use: {
    ...(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {}),
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    timezoneId: 'Asia/Dhaka',
    locale: 'en-US',
  },
  projects,
  webServer: [
    {
      command: 'node e2e/support/start-api.mjs',
      cwd: '..',
      url: `${BASE_URL.replace(String(WEB_PORT), String(process.env.E2E_API_PORT ?? 3100))}/api/v1/health`,
      timeout: 180_000,
      reuseExistingServer: Boolean(process.env.E2E_REUSE),
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      command:
        'pnpm --filter @repo/web exec vite preview --config ../../e2e/support/preview.config.mjs',
      cwd: '..',
      url: `${BASE_URL}/login`,
      timeout: 60_000,
      reuseExistingServer: Boolean(process.env.E2E_REUSE),
    },
  ],
});
