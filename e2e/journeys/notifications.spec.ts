import type { Page } from '@playwright/test';

import { person } from '../support/db';
import { expect, signIn, test, toast } from '../support/fixtures';

interface Item {
  key: string;
  title: string;
  read: boolean;
}
const items = async (page: Page): Promise<Item[]> =>
  ((await (await page.request.get('/api/v1/notifications')).json()) as { items: Item[] }).items;

test('Inbox: an announcement arrives; read and unread persist across reload and a second browser (SPEC §9.3 #13)', async ({
  page,
  as,
}) => {
  const hr = await person({ first: 'Hana', role: 'HR' });
  const me = await person({ first: 'Nell' });
  const title = `Office closes early ${me.last}`;
  const sender = await as(hr, '/inbox?d=broadcast');
  const dialog = sender.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Announcement title' }).fill(title);
  await dialog.getByRole('textbox', { name: 'Content' }).fill('We close at 3 PM.');
  await dialog.getByRole('button', { name: 'Broadcast' }).click();
  await toast(sender, 'Announcement sent');

  await signIn(page, me);
  await page.goto('/inbox');
  const mine = async (p: Page) => (await items(p)).find((n) => n.title === title)?.read;
  await expect(page.getByText(title).first()).toBeVisible();
  expect(await mine(page)).toBe(false);
  await page
    .getByRole('article')
    .filter({ hasText: title })
    .getByRole('button', { name: 'Mark as read' })
    .click();
  await expect.poll(() => mine(page)).toBe(true);

  await page.reload();
  expect(await mine(page)).toBe(true);
  expect(await mine(await as(me))).toBe(true);
});
