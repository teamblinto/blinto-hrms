import { person, team } from '../support/db';
import { demo, expect, signIn, test } from '../support/fixtures';

/** SPEC §9.3 #15: phone tab bar per role, bottom-sheet dialogs, drawer below 1024 px. */
const TABS = {
  employee: ['Dashboard', 'Inbox', 'Attendance', 'My Leave', 'Calendar'],
  lead: ['Dashboard', 'Inbox', 'Attendance', 'Team leave', 'My Leave'],
  hr: ['Dashboard', 'Inbox', 'Attendance', 'Requests', 'Events'],
  owner: ['Dashboard', 'Inbox', 'Attendance', 'Requests', 'Calendar'],
};

test.describe('phone layout', () => {
  test.beforeEach(({ phone }) => {
    test.skip(!phone, 'phone projects only');
  });

  for (const role of Object.keys(TABS) as (keyof typeof TABS)[]) {
    test(`tab bar: ${role}`, async ({ page }) => {
      const who =
        role === 'owner'
          ? demo('Owner')
          : role === 'lead'
            ? (await team()).lead
            : await person({ first: 'Tab', role: role === 'hr' ? 'HR' : 'EMPLOYEE' });
      await signIn(page, who);
      await page.goto('/dashboard');
      const bar = page.getByRole('navigation', { name: 'Quick actions' });
      await expect(bar.getByRole('link')).toHaveText(
        // A count can stand before the label.
        TABS[role].map((label) => new RegExp(`^\\d*${label}$`)),
      );
      await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
    });
  }

  test('dialogs open as bottom sheets; the apply screen hides the tab bar', async ({ page }) => {
    await signIn(page, await person({ first: 'Sheet' }));
    await page.goto('/leaves?d=policy');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const viewport = page.viewportSize()!;
    // A bottom sheet: it reaches the bottom edge (once its slide-in ends), full width.
    await expect
      .poll(async () => {
        const b = (await dialog.boundingBox())!;
        return Math.round(b.y + b.height);
      })
      .toBeGreaterThanOrEqual(viewport.height);
    expect((await dialog.boundingBox())!.width).toBeGreaterThanOrEqual(viewport.width - 2);

    await page.goto('/leaves/apply');
    await expect(page.getByRole('button', { name: 'Submit request' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Quick actions' })).toBeHidden();
  });
});

test('below 1024 px the sidebar becomes a drawer', async ({ page, phone }) => {
  test.skip(phone, 'desktop projects only');
  await page.setViewportSize({ width: 900, height: 800 });
  await signIn(page, await person({ first: 'Drew' }));
  await page.goto('/dashboard');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav).toBeHidden();
  await page.getByRole('button', { name: 'Open menu' }).click();
  await expect(nav).toBeVisible();
  await nav.getByRole('link', { name: 'Calendar' }).click();
  await expect(page).toHaveURL(/\/calendar$/);
});
