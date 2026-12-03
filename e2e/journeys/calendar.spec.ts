import type { Page } from '@playwright/test';

import { approvedLeave, person, tag } from '../support/db';
import { choose, day, expect, pickDate, signIn, test, toast } from '../support/fixtures';

/** Two consecutive days in one month, the first a working day at least a day ahead. */
function twoDays(): [string, string] {
  for (let n = 1; ; n += 1) {
    const from = day.workingFrom(n);
    const to = day.add(from, 1);
    if (from.slice(0, 7) === to.slice(0, 7)) return [from, to];
  }
}

const LONG = (iso: string) =>
  new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`));

/** The calendar of `iso`'s month; on phones, also selects that day in the day list. */
async function openDay(page: Page, phone: boolean, iso: string): Promise<void> {
  await page.goto(`/calendar?m=${iso.slice(0, 7)}`);
  if (phone) await page.getByRole('button', { name: new RegExp(`^${LONG(iso)},`) }).click();
}

/** What the visible calendar shows for that day (grid cell on desktop, day list on phones). */
const shown = (page: Page, text: string) =>
  page.getByText(text, { exact: true }).locator('visible=true');

test.describe('calendar (SPEC §9.3 #12)', () => {
  test('HR creates a two-day event, edits it; both days show it; Export PDF prints', async ({
    page,
    phone,
  }) => {
    const hr = await person({ first: 'Cal', role: 'HR' });
    const [from, to] = twoDays();
    const title = `Offsite ${tag()}`;
    await signIn(page, hr);

    await page.goto(`/calendar?d=event&m=${from.slice(0, 7)}`);
    const dialog = page.getByRole('dialog', { name: 'Create new event' });
    await dialog.getByLabel('Event title').fill(title);
    await choose(page, 'Event type', 'Training');
    await pickDate(page, 'Start date', from);
    await pickDate(page, 'End date', to);
    await dialog.getByRole('button', { name: 'Save event' }).click();
    await toast(page, 'Event saved');

    for (const d of [from, to]) {
      await openDay(page, phone, d);
      await expect(shown(page, title).first()).toBeVisible();
    }
    if (!phone) await expect(shown(page, title)).toHaveCount(2);

    await openDay(page, phone, from);
    await shown(page, title).first().click();
    await page
      .getByRole('dialog', { name: 'Event details' })
      .getByRole('link', { name: 'Edit event' })
      .click();
    const edit = page.getByRole('dialog', { name: 'Edit event' });
    await edit.getByLabel('Event title').fill(`${title} moved`);
    await edit.getByRole('button', { name: 'Save event' }).click();
    await toast(page, 'Event saved');
    await openDay(page, phone, to);
    await expect(shown(page, `${title} moved`).first()).toBeVisible();

    if (!phone) {
      await page.evaluate(() => {
        window.print = () => document.body.setAttribute('data-printed', 'yes');
      });
      await page.getByRole('button', { name: 'Export PDF' }).click();
      await expect(page.locator('body')).toHaveAttribute('data-printed', 'yes');
    }
  });

  test('approved leave: colleagues see "On leave", HR sees the type', async ({
    page,
    phone,
    as,
  }) => {
    const away = await person({ first: `Away${tag()}` });
    const colleague = await person({ first: 'Coco' });
    const hr = await person({ first: 'Hal', role: 'HR' });
    const [date] = twoDays();
    await approvedLeave(away.id, date);

    // Desktop grid: a photo chip titled "Full name: On leave"; phone day list: "Full name … On leave".
    const line = (p: Page) =>
      phone
        ? p.getByRole('listitem').filter({ hasText: away.fullName })
        : p.getByTitle(new RegExp(`^${away.fullName}: `));

    await signIn(page, colleague);
    await openDay(page, phone, date);
    await expect(line(page)).toContainText('On leave');
    await expect(line(page)).not.toContainText('Annual');

    const hrPage = await as(hr);
    await openDay(hrPage, phone, date);
    await expect(line(hrPage)).toContainText('Annual');
  });
});
