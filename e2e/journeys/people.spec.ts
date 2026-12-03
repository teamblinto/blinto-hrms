import { person, tag, team } from '../support/db';
import { choose, expect, signIn, test, toast } from '../support/fixtures';

test('HR adds a probation member, then makes them full time (SPEC §9.3 #11)', async ({ page }) => {
  const hr = await person({ first: 'Hilde', role: 'HR' });
  const t = await team();
  const last = tag().replace(/^./, (c) => c.toUpperCase());
  const name = `Nora ${last}`;
  await signIn(page, hr);

  await page.goto('/workforce');
  await page.getByRole('link', { name: 'Add team member' }).click();
  await expect(page).toHaveURL(/\/workforce\/new$/);
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Work email').fill(`nora.${last.toLowerCase()}@example.test`);
  await page.getByLabel('Job title').fill('Designer');
  await choose(page, 'Department', t.name);
  await page.getByRole('radio', { name: 'Probation' }).check();
  // The probation end date defaults from the joining date.
  await expect(
    page.getByRole('button', { name: /end/i }).filter({ hasText: /\d{4}/ }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Add team member' }).click();
  await toast(page, `${name} added to the team`);

  await page.goto('/workforce');
  await page.getByRole('textbox', { name: 'Search employees' }).fill(last);
  await page.getByRole('link', { name: `Edit ${name}` }).click();
  await page.getByRole('radio', { name: 'Full time' }).check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await toast(page, 'Changes saved');

  await page.goto('/workforce');
  await page.getByRole('textbox', { name: 'Search employees' }).fill(last);
  await page.getByRole('link', { name: `Edit ${name}` }).click();
  await expect(page.getByText(`Last changed by ${hr.fullName} on`)).toContainText(
    'Probation to Full time.',
  );
});

test('Admin changes a department lead; the new lead leads Team leave (SPEC §9.3 #10)', async ({
  page,
  as,
}) => {
  const admin = await person({ first: 'Ada', role: 'ADMIN' });
  const t = await team();
  await signIn(page, admin);

  await page.goto('/workforce?tab=depts');
  await page.getByRole('link', { name: `Change lead for ${t.name}` }).click();
  const dialog = page.getByRole('dialog', { name: 'Change department lead' });
  await expect(dialog).toContainText(`Current lead: ${t.lead.fullName}`);
  await dialog.getByRole('button', { name: /^New lead:/ }).click();
  await page.getByRole('option', { name: t.member.fullName }).click();
  await dialog.getByRole('button', { name: 'Assign lead' }).click();
  await toast(page, `${t.member.fullName} now leads ${t.name}`);
  await expect(page.getByRole('row', { name: new RegExp(`^${t.name} `) })).toContainText(
    t.member.fullName,
  );

  const lead = await as(t.member, '/dashboard?d=notes');
  await expect(
    lead.getByRole('dialog', { name: 'Notifications' }).getByText(`You now lead ${t.name}`),
  ).toBeVisible();
  await lead.goto('/team');
  await expect(lead.getByRole('heading', { level: 1, name: 'Team leave requests' })).toBeVisible();
});
