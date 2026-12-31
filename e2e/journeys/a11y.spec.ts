import { person } from '../support/db';
import { expect, expectAccessible, signIn, test } from '../support/fixtures';

/**
 * Accessibility smoke (SPEC §9.5): axe on every main page at both viewports, no serious or
 * critical violations. Rules listed in KNOWN are prototype design choices (WP7.md).
 */
const KNOWN = [
  // Prototype palette (CSS ported verbatim, SPEC §6.3): muted greys on white, segmented tabs.
  'color-contrast',
  // Prototype aria-labels that do not contain the visible text: "Request a correction for …"
  // (attendance.js:83), "View <name>" (people.js:26), "N … waiting for you" (home.js:55).
  'label-content-name-mismatch',
];

const PAGES = {
  employee: [
    '/dashboard',
    '/inbox',
    '/attendance',
    '/leaves',
    '/leaves?d=policy',
    '/leaves/apply',
    '/calendar',
    '/profile',
  ],
  hr: [
    '/dashboard',
    '/team',
    '/team/rules',
    '/team/balances',
    '/team-attendance',
    '/team-attendance/late',
    '/team-attendance/office-time',
    '/workforce',
    '/workforce/new',
    '/workforce?tab=depts',
    '/onboarding',
    '/onboarding?tab=tpl',
    '/onboarding?tab=tpl&d=hrlist',
    '/calendar',
    '/calendar?d=event',
  ],
};

test('a11y: login', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Welcome to Blinto' })).toBeVisible();
  await expectAccessible(page, KNOWN);
});

for (const role of Object.keys(PAGES) as (keyof typeof PAGES)[]) {
  for (const path of PAGES[role]) {
    test(`a11y: ${role} ${path}`, async ({ page }) => {
      await signIn(page, await person({ first: 'Axel', role: role === 'hr' ? 'HR' : 'EMPLOYEE' }));
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expectAccessible(page, KNOWN);
    });
  }
}
