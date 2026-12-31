import type { Page } from '@playwright/test';

import { person, team } from '../support/db';
import { choose, day, expect, pickDate, signIn, test, toast } from '../support/fixtures';

const PDF = {
  name: 'plan.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.7\n%e2e\n'),
};

/** Submits through the API as the signed-in page (for journeys that start after submission). */
async function submitViaApi(page: Page, from: string, reason = 'Family visit.'): Promise<string> {
  const res = await page.request.post('/api/v1/leave/requests', {
    data: {
      type: 'ANNUAL',
      half: null,
      from,
      to: from,
      urgency: 'REGULAR',
      reason,
      handover: 'Files are in the shared folder.',
      attachmentFileId: null,
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  return ((await res.json()) as { request: { id: string } }).request.id;
}

async function decide(
  page: Page,
  id: string,
  action: 'approve' | 'reject',
  text: string | null,
  expected: string,
): Promise<void> {
  await page.goto(`/team/${id}`);
  // The line manager confirms the handover before approving.
  const handover = page.getByRole('checkbox', { name: /handed over/i });
  await expect(page.getByRole('link', { name: 'Reject request' })).toBeVisible();
  if (action === 'approve' && (await handover.count())) await handover.check();
  const name = action === 'approve' ? 'Approve request' : 'Reject request';
  await page.getByRole('link', { name }).or(page.getByRole('button', { name })).click();
  const dialog = page.getByRole('dialog', { name: /leave request\?$/ });
  if (text) await dialog.getByRole('textbox').fill(text);
  await dialog
    .getByRole('button', { name: action === 'approve' ? 'Approve request' : 'Reject request' })
    .click();
  await toast(page, expected);
}

test.describe('leave (SPEC §9.3 #4, #6, #7)', () => {
  test('draft + attachment → lead approves → HR approves with an exception reason', async ({
    page,
    as,
  }) => {
    const t = await team();
    const hr = await person({ first: 'Hedda', role: 'HR' });
    // Five days out: breaks the 21-day Annual notice rule, so approvals need a reason.
    const from = day.workingFrom(5);
    await signIn(page, t.member);
    await page.goto('/leaves/apply');

    await choose(page, 'Leave type', 'Annual');
    await pickDate(page, 'Start date', from);
    await pickDate(page, 'End date', from);
    await page.getByRole('textbox', { name: 'Reason / description' }).fill('Family wedding.');
    await page.getByRole('textbox', { name: /^Handover/ }).fill('Files are in the shared folder.');
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Attachment (optional)' }).click();
    await (await chooser).setFiles(PDF);
    await expect(page.getByText('plan.pdf')).toBeVisible();
    await page.getByRole('button', { name: 'Save as draft' }).click();
    await toast(page, 'Draft saved');

    // The draft survives a reload.
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Reason / description' })).toHaveValue(
      'Family wedding.',
    );
    await expect(page.getByText('plan.pdf')).toBeVisible();

    await page.getByRole('button', { name: 'Submit request' }).click();
    const summary = page.getByRole('dialog', { name: 'Leave summary' });
    await summary.getByRole('button', { name: 'Apply' }).click();
    await toast(page, `Request sent to ${t.lead.fullName}`);

    const lead = await as(t.lead, '/team');
    const review = lead
      .getByRole('row', { name: new RegExp(t.member.fullName) })
      .getByRole('link', {
        name: 'Review',
      });
    const id = (await review.getAttribute('href'))!.split('/').pop()!;
    await decide(lead, id, 'approve', 'Covered by the team.', 'Approved and sent to HR');

    await decide(await as(hr), id, 'approve', 'Agreed in planning.', 'Leave approved');

    await page.goto('/leaves');
    await expect(page.getByRole('row', { name: /Annual leave/ }).first()).toContainText('Approved');
  });

  test('draft discard', async ({ page }) => {
    const me = await person({ first: 'Dora' });
    await signIn(page, me);
    await page.goto('/leaves/apply');
    await choose(page, 'Leave type', 'Annual');
    await pickDate(page, 'Start date', day.workingFrom(30));
    await page.getByRole('textbox', { name: 'Reason / description' }).fill('Maybe later.');
    await page.getByRole('button', { name: 'Save as draft' }).click();
    await toast(page, 'Draft saved');
    await page.getByRole('button', { name: 'Discard' }).click();
    await toast(page, 'Draft discarded');
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Reason / description' })).toHaveValue('');
  });

  test('a partly filled form saves as a draft (PARITY H2, app.js:75)', async ({ page }) => {
    const me = await person({ first: 'Pia' });
    await signIn(page, me);
    await page.goto('/leaves/apply');
    await page.getByRole('textbox', { name: 'Reason / description' }).fill('Only a reason.');
    await page.getByRole('button', { name: 'Save as draft' }).click();
    await toast(page, 'Draft saved');
    await expect(page.getByText('This field is required.')).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Reason / description' })).toHaveValue(
      'Only a reason.',
    );
  });

  test('rejected → ask for review → HR reopens → approves (SPEC §9.3 #6)', async ({ page, as }) => {
    const t = await team();
    const hr = await person({ first: 'Hiro', role: 'HR' });
    await signIn(page, t.member);
    const id = await submitViaApi(page, day.workingFrom(30));

    await decide(await as(t.lead), id, 'reject', 'Launch week.', 'Leave rejected');

    await page.goto('/leaves');
    await page.getByRole('button', { name: 'Ask for review' }).click();
    await toast(page, 'Review requested from HR');
    await expect(page.getByText('Review requested', { exact: true })).toBeVisible();

    const hrPage = await as(hr, `/team/${id}`);
    await expect(
      hrPage.getByText('The employee asked for a review of this decision.'),
    ).toBeVisible();
    await hrPage.getByRole('button', { name: 'Reopen request' }).click();
    await toast(hrPage, 'Request reopened for a decision');

    // PARITY H1: rejected again, a second review can be asked for (leave.js:76, app.js:86).
    await decide(hrPage, id, 'reject', 'Still launch week.', 'Leave rejected');
    await page.reload();
    await page.getByRole('button', { name: 'Ask for review' }).click();
    await toast(page, 'Review requested from HR');
    await expect(page.getByText('Review requested', { exact: true })).toBeVisible();
    await hrPage.goto(`/team/${id}`);
    await hrPage.getByRole('button', { name: 'Reopen request' }).click();
    await toast(hrPage, 'Request reopened for a decision');
    await decide(hrPage, id, 'approve', null, 'Leave approved');

    // PARITY C1: the requester has no details page (app.js:26-27).
    await page.goto(`/team/${id}`);
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.goto('/leaves');
    await expect(page.getByRole('row', { name: /Annual leave/ }).first()).toContainText('Approved');
  });

  test('withdraw a pending request', async ({ page }) => {
    const t = await team();
    await signIn(page, t.member);
    await submitViaApi(page, day.workingFrom(30));

    await page.goto('/leaves');
    await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
    const confirm = page.getByRole('alertdialog');
    await expect(
      confirm.getByText('It leaves the approval queue and no balance is deducted.'),
    ).toBeVisible();
    await confirm.getByRole('button', { name: 'Withdraw', exact: true }).click();
    await toast(page, 'Request withdrawn');
    await expect(page.getByRole('button', { name: 'Withdraw', exact: true })).toHaveCount(0);
  });
});
