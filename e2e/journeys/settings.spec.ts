import { exclusive, LOCK, person } from '../support/db';
import { day, expect, pickDate, signIn, test, toast } from '../support/fixtures';

// Office time and leave rules are org-wide: each journey holds a cross-worker lock so that
// parallel projects never see each other's pending change.

test('HR schedules an office time change, sees the banner, removes it (SPEC §9.3 #8)', async ({
  page,
}) => {
  const hr = await person({ first: 'Olga', role: 'HR' });
  await signIn(page, hr);

  await exclusive(LOCK.OFFICE_TIME, async () => {
    await page.goto('/team-attendance/office-time');
    const grace = page.getByRole('spinbutton', { name: 'Grace period in minutes' });
    const before = Number(await grace.inputValue());
    await grace.fill(String(before === 20 ? 25 : 20));
    await pickDate(page, 'New times start on', day.add(day.today(), 1));
    await page.getByRole('button', { name: 'Save office time' }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Save office time?' });
    await confirm.getByRole('button', { name: 'Save' }).click();
    await toast(page, /^Office time starts on /);

    const remove = page.getByRole('button', { name: 'Remove change' });
    await expect(remove).toBeVisible();
    await remove.click();
    await page
      .getByRole('alertdialog', { name: 'Remove the new office time?' })
      .getByRole('button', { name: 'Remove change' })
      .click();
    await toast(page, 'New office time removed');
    await expect(page.getByRole('button', { name: 'Remove change' })).toHaveCount(0);
    await expect(grace).toHaveValue(String(before));
  });
});

test('HR edits the leave rules; the change log and the employee notice show it (SPEC §9.3 #9)', async ({
  page,
  as,
}) => {
  const hr = await person({ first: 'Rula', role: 'HR' });
  const employee = await person({ first: 'Remy' });
  await signIn(page, hr);

  await exclusive(LOCK.LEAVE_RULES, async () => {
    await page.goto('/team/rules');
    const wedding = page.getByRole('spinbutton', { name: 'Notice for wedding leave in days' });
    const before = Number(await wedding.inputValue());
    const after = before >= 30 ? 20 : before + 1;
    await wedding.fill(String(after));
    await page.getByRole('button', { name: 'Save rules' }).click();
    await page
      .getByRole('alertdialog', { name: 'Save leave rules?' })
      .getByRole('button', { name: 'Save rules' })
      .click();
    await toast(page, 'Leave rules saved');

    const log = page.getByRole('row', { name: /Notice for wedding leave/ }).first();
    await expect(log).toContainText(String(before));
    await expect(log).toContainText(String(after));
  });

  const other = await as(employee, '/dashboard?d=notes');
  await expect(
    other.getByRole('dialog', { name: 'Notifications' }).getByText('Leave rules updated'),
  ).toBeVisible();
});
