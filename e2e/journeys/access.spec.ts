import { person, team } from '../support/db';
import { demo, expect, signIn, test } from '../support/fixtures';

/** SPEC §9.3 #14: forbidden routes redirect to the dashboard, per role. */
const FORBIDDEN = {
  employee: [
    '/workforce',
    '/workforce/new',
    '/team',
    '/team/rules',
    '/team-attendance',
    '/team-attendance/office-time',
  ],
  lead: ['/workforce', '/team/rules', '/team-attendance/office-time'],
  hr: [] as string[],
  owner: ['/leaves', '/leaves/apply'],
};
const ALLOWED = {
  employee: ['/attendance', '/leaves', '/calendar', '/profile'],
  lead: ['/team', '/team-attendance'],
  hr: ['/workforce', '/team/rules', '/team-attendance/office-time', '/team'],
  owner: ['/workforce', '/team', '/team/rules'],
};

for (const role of Object.keys(FORBIDDEN) as (keyof typeof FORBIDDEN)[]) {
  test(`access redirects: ${role}`, async ({ page }) => {
    const who =
      role === 'owner'
        ? demo('Owner')
        : role === 'lead'
          ? (await team()).lead
          : await person({ first: 'Ari', role: role === 'hr' ? 'HR' : 'EMPLOYEE' });
    await signIn(page, who);

    for (const path of FORBIDDEN[role]) {
      await page.goto(path);
      await expect(page, `${role} → ${path}`).toHaveURL(/\/dashboard$/);
    }
    for (const path of ALLOWED[role]) {
      await page.goto(path);
      await expect(page, `${role} → ${path}`).toHaveURL(new RegExp(`${path}$`));
    }
    if (role === 'owner') {
      await expect(page.getByRole('link', { name: 'My Leave' })).toHaveCount(0);
    }
  });
}
