import type { Page } from '@playwright/test';

import { person } from '../support/db';
import { choose, day, expect, signIn, test, toast } from '../support/fixtures';

const MONTH = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });
const label = (iso: string) =>
  new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`));

/** The latest working day before today: in the 2-day window, and wholly in the past. */
function previousWorkingDay(): string {
  let d = day.add(day.today(), -1);
  while (day.weekend(d)) d = day.add(d, -1);
  return d;
}

/** My Attendance showing the month of `iso`. */
async function showMonth(page: Page, iso: string): Promise<void> {
  await page.goto('/attendance');
  if (iso.slice(0, 4) !== day.today().slice(0, 4)) await choose(page, 'Year', iso.slice(0, 4));
  if (iso.slice(0, 7) !== day.today().slice(0, 7)) {
    await choose(page, 'Month', MONTH.format(new Date(`${iso}T00:00:00Z`)));
  }
}

async function requestCorrection(page: Page, date: string): Promise<void> {
  await page.goto('/attendance');
  // D2: only the latest 2 working days are offered (a third day back never is).
  const offered = page.getByRole('link', { name: /^Request a correction for / });
  await expect(offered.first()).toBeVisible();
  expect(await offered.count()).toBeLessThanOrEqual(2);

  await page.goto(`/attendance?d=correct&id=${date}`);
  const dialog = page.getByRole('dialog', { name: 'Request a correction' });
  await dialog.getByRole('combobox', { name: 'Correct clock in' }).fill('8:25 AM');
  await dialog.getByRole('combobox', { name: /^Correct clock out/ }).fill('5:30 PM');
  await dialog.getByRole('textbox', { name: 'Reason' }).fill('The gate scanner was down.');
  await dialog.getByRole('button', { name: 'Send to HR' }).click();
  await toast(page, 'Correction sent to HR');
}

async function review(hrPage: Page, who: string, asException: boolean): Promise<void> {
  await hrPage.goto('/team-attendance');
  await hrPage
    .getByRole('row', { name: new RegExp(who) })
    .getByRole('link', { name: 'Approve' })
    .click();
  const dialog = hrPage.getByRole('dialog', { name: 'Approve correction?' });
  if (asException) {
    await dialog.getByRole('checkbox', { name: /Mark as exception instead/ }).check();
  }
  await dialog.getByRole('button', { name: 'Approve correction' }).click();
  await toast(hrPage, asException ? 'Exception approved' : 'Attendance corrected');
}

test.describe('corrections (SPEC §9.3 #3)', () => {
  for (const asException of [false, true]) {
    test(`employee requests a correction; HR approves${asException ? ' as an exception' : ''}`, async ({
      page,
      as,
    }) => {
      const me = await person({ first: asException ? 'Esme' : 'Corin' });
      const hr = await person({ first: 'Hana', role: 'HR' });
      const date = previousWorkingDay();
      await signIn(page, me);
      await requestCorrection(page, date);

      await review(await as(hr), me.fullName, asException);

      await showMonth(page, date);
      const row = page.getByRole('row', { name: new RegExp(`^${label(date)} `) });
      if (asException) {
        await expect(row).toContainText('Exception');
      } else {
        await expect(row).toContainText('Corrected');
        await expect(row).toContainText('8:25 AM');
      }
      await expect(row.getByRole('link', { name: /^Request a correction/ })).toHaveCount(0);
    });
  }
});
