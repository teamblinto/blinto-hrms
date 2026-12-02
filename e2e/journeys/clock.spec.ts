import { person } from '../support/db';
import { expect, signIn, test, toast } from '../support/fixtures';

test('clock in → clock out (confirm) → My Attendance row (SPEC §9.3 #2)', async ({ page }) => {
  const me = await person({ first: 'Cleo' });
  await signIn(page, me);
  await page.goto('/dashboard');

  const card = page.getByRole('region', { name: 'Clock in and out' });
  await expect(card.getByText('Not clocked in')).toBeVisible();
  await card.getByRole('button', { name: 'Clock in' }).click();
  await expect(card.getByText('Clocked in', { exact: true })).toBeVisible();

  await card.getByRole('button', { name: 'Clock out' }).click();
  const confirm = page.getByRole('alertdialog');
  await confirm.getByRole('button', { name: 'Clock out' }).click();
  await toast(page, /^Clocked out at /);
  await expect(card.getByRole('button', { name: /Clock (in|out)/ })).toHaveCount(0);

  await page.goto('/attendance');
  const todayRow = page.getByRole('table').getByRole('row').nth(1);
  await expect(todayRow).not.toContainText('Not clocked in');
  await expect(todayRow.getByRole('cell').nth(1)).toHaveText(/\d{1,2}:\d{2} (AM|PM)/);
  await expect(todayRow.getByRole('cell').nth(2)).toHaveText(/\d{1,2}:\d{2} (AM|PM)/);
});
