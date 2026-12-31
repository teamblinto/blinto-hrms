import { person, query, tag, team } from '../support/db';
import { choose, expect, signIn, test, toast } from '../support/fixtures';

test('first day: information, then the SOPs, then the HRMS opens; HR checks it (info.js, sop.js)', async ({
  page,
  as,
}) => {
  const t = await team();
  const hr = await person({ first: 'Hilda', role: 'HR' });
  const last = tag().replace(/^./, (c) => c.toUpperCase());
  const name = `Nia ${last}`;
  const email = `nia.${last.toLowerCase()}@example.test`;

  const hrPage = await as(hr, '/workforce/new');
  await hrPage.getByLabel('Full name').fill(name);
  await expect(hrPage.getByLabel('Employee ID')).toHaveValue(/^BLT-\d{4,}$/);
  await hrPage.getByLabel('Work email').fill(email);
  await hrPage.getByLabel('Job title', { exact: true }).fill('Designer');
  await choose(hrPage, 'Department', t.name);
  await choose(hrPage, 'Employee checklist', 'First day information');
  await choose(hrPage, 'HR checklist', 'General HR checklist');
  await hrPage.getByRole('button', { name: 'Add team member' }).click();
  await toast(hrPage, `${name} added to the team`);
  // The test person signs in with the demo password; real people use Google.
  const [row] = await query<{ id: string }>(
    `UPDATE users SET password_hash = (SELECT password_hash FROM users
       WHERE email = 'hr.person@example.test') WHERE email = $1 RETURNING id`,
    [email],
  );

  await signIn(page, { email });
  await page.goto('/leaves');
  await expect(page).toHaveURL(/\/information$/);
  await page.getByLabel('Phone number', { exact: true }).fill('+880 1700 000001');
  await choose(page, 'Blood group', 'B+');
  await choose(page, 'Day of birth', '8');
  await choose(page, 'Month of birth', 'April');
  await choose(page, 'Year of birth', '1998');
  await page.getByLabel('Address').fill('House 4, Dhanmondi, Dhaka');
  await page.getByLabel('Emergency phone number').fill('+880 1800 000001');
  await choose(page, 'Relation with this person', 'Mother');
  await page.getByRole('button', { name: 'Save and continue' }).click();

  await expect(page).toHaveURL(/\/reading$/);
  await expect(page.getByText('0 of 4 read')).toBeVisible();
  for (let i = 1; i <= 3; i += 1) {
    await page.getByRole('button', { name: /^I have read this, next: / }).click();
    await expect(page.getByText(`${String(i)} of 4 read`)).toBeVisible();
  }
  await page.getByRole('button', { name: 'I have read this, open the HRMS' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/leaves');
  await expect(page).toHaveURL(/\/leaves$/);

  await hrPage.goto(`/onboarding/${row!.id}`);
  await hrPage.getByRole('link', { name: `Check the information of ${name}` }).click();
  await hrPage.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await toast(hrPage, 'Information approved');
  await hrPage.getByRole('button', { name: 'Mark done: Welcome cake cutting' }).click();
  await toast(hrPage, 'Checklist completed');
  await expect(hrPage.getByText('All done')).toBeVisible();
});

test('offboarding: set a last working day, and undo it', async ({ page }) => {
  const hr = await person({ first: 'Hugo', role: 'HR' });
  const leaver = await person({ first: 'Lars' });
  await signIn(page, hr);
  await page.goto(`/workforce/${leaver.id}/edit`);
  await page.getByRole('link', { name: 'Offboard team member' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Offboard', exact: true }).click();
  await toast(page, `${leaver.fullName} is being offboarded`);
  await expect(page.getByText(/Sign-in is blocked after that day/)).toBeVisible();
  await page.getByRole('button', { name: 'Undo offboarding' }).click();
  await toast(page, 'Offboarding undone');
  await expect(page.getByRole('link', { name: 'Offboard team member' })).toBeVisible();
});
