import type { Page } from '@playwright/test';

import { person } from '../support/db';
import { expect, signIn, test } from '../support/fixtures';

interface Item {
  key: string;
  title: string;
  read: boolean;
}
const items = async (page: Page): Promise<Item[]> =>
  ((await (await page.request.get('/api/v1/notifications')).json()) as { items: Item[] }).items;

test('notifications: mark all as read persists across reload and a second browser (SPEC §9.3 #13)', async ({
  page,
  as,
}) => {
  const me = await person({ first: 'Nell' });
  const colleague = await person({ first: 'Nico' });
  // D11: "X clocked in" reaches everyone.
  const other = await as(colleague);
  expect((await other.request.post('/api/v1/attendance/clock-in')).status()).toBe(201);
  const mine = `${colleague.fullName} clocked in`;

  await signIn(page, me);
  await page.goto('/dashboard');
  await page.getByRole('link', { name: /^Notifications, [1-9]\d* unread$/ }).click();
  const panel = page.getByRole('dialog', { name: 'Notifications' });
  await expect(panel.getByText(mine)).toBeVisible();
  await panel.getByRole('button', { name: 'Mark all as read' }).click();
  // Other journeys keep adding "clocked in" items, so check the items that were there.
  await expect.poll(async () => (await items(page)).find((n) => n.title === mine)?.read).toBe(true);

  await page.reload();
  expect((await items(page)).find((n) => n.title === mine)?.read).toBe(true);
  const second = await as(me);
  expect((await items(second)).find((n) => n.title === mine)?.read).toBe(true);
});
