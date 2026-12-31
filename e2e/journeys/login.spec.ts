import { person } from '../support/db';
import { PASSWORD } from '../support/env.mjs';
import { expect, test, toast } from '../support/fixtures';

test.describe('login (SPEC §9.3 #1)', () => {
  test('wrong password, then password sign-in, then log out', async ({ page, phone }) => {
    const me = await person({ first: 'Lina' });
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login$/);
    // People sign in with Google; the password form is for the system account.
    await page.goto('/login?password');
    await expect(page.getByText('Forgot password?')).toHaveCount(0);

    await page.getByRole('textbox', { name: 'Email' }).fill(me.email);
    await page.getByRole('textbox', { name: 'Password' }).fill('Wrong-password-9');
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page.getByText('Email or password is incorrect.')).toBeVisible();

    await page.getByRole('textbox', { name: 'Password' }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page.getByRole('heading', { level: 1, name: /, Lina$/ })).toBeVisible();
    await expect(page).toHaveURL(/\/dashboard$/);

    if (phone) await page.getByRole('button', { name: 'Open menu' }).click();
    await page.getByRole('button', { name: new RegExp(`^${me.fullName}`) }).click();
    await page.getByRole('link', { name: 'Log out' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto('/attendance');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('forced password change gate', async ({ page }) => {
    const me = await person({ first: 'Gina', mustChangePassword: true });
    await page.goto('/login?password');
    await page.getByRole('textbox', { name: 'Email' }).fill(me.email);
    await page.getByRole('textbox', { name: 'Password' }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Log in' }).click();

    await expect(page.getByRole('heading', { name: 'Change password' })).toBeVisible();
    await page.getByLabel('Current password').fill(PASSWORD);
    await page.getByLabel('New password', { exact: true }).fill('Fresh-password-77');
    await page.getByLabel('Confirm new password').fill('Fresh-password-77');
    await page.getByRole('button', { name: /change password|update password|save/i }).click();
    await toast(page, 'Password updated');
    await expect(page.getByRole('heading', { level: 1, name: /, Gina$/ })).toBeVisible();
  });
});
