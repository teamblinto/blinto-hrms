import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import {
  buildAttendanceScore,
  buildLeaveScore,
  buildUser,
  LEAVE_TYPES,
  mockApi,
} from '@/test/api-mock';
import type { LeaveType } from '@repo/types';

/** Blinto's own three rules, as the migration seeds them. */
const TYPES: LeaveType[] = [
  {
    ...LEAVE_TYPES[0]!,
    id: 'sick-id',
    code: 'SICK',
    name: 'Sick Leave',
    autoApproval: 'ALWAYS',
    policyTiers: [],
    requiresHandover: false,
    monthlyLimitDays: null,
    halfDayFundingOrder: null,
  },
  {
    ...LEAVE_TYPES[0]!,
    id: 'casual-id',
    code: 'CASUAL',
    name: 'Casual Leave',
    autoApproval: 'BY_NOTICE',
    policyTiers: [
      { upToDays: 1, noticeDays: 3 },
      { upToDays: 2, noticeDays: 10 },
    ],
    monthlyLimitDays: 2,
    halfDayFundingOrder: 1,
  },
  {
    ...LEAVE_TYPES[0]!,
    id: 'annual-id',
    code: 'ANNUAL',
    name: 'Annual Leave',
    autoApproval: 'BY_NOTICE',
    policyTiers: [{ upToDays: 5, noticeDays: 21 }],
    monthlyLimitDays: null,
    halfDayFundingOrder: 2,
  },
  {
    ...LEAVE_TYPES[0]!,
    id: 'maternity-id',
    code: 'MATERNITY',
    name: 'Maternity Leave',
    autoApproval: 'NEVER',
    policyTiers: [],
    halfDayFundingOrder: null,
  },
];

async function openGuide(): Promise<HTMLElement> {
  renderAt('/leaves');

  await userEvent.click((await screen.findAllByRole('button', { name: 'See leave policy' }))[0]!);

  return screen.findByRole('dialog', { name: 'Leave Policy' });
}

function renderAt(path: string): void {
  mockApi({
    user: buildUser('EMPLOYEE'),
    routes: {
      '/configuration/leave-types': TYPES,
      '/leave/types/available': TYPES,
      '/attendance/score': buildAttendanceScore(),
      '/leave/score': buildLeaveScore(),
    },
  });

  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[path]}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the leave policy guide', () => {
  it('opens from the request form and states each type’s rule from the configuration', async () => {
    const dialog = await openGuide();

    // Read live from the leave types, so the guide is the policy that is actually enforced.
    const casual = await within(dialog).findByTestId('policy-CASUAL');

    expect(
      within(casual).getByText('1 day: apply at least 3 days before the leave starts'),
    ).toBeInTheDocument();
    expect(
      within(casual).getByText('2 days: apply at least 10 days before the leave starts'),
    ).toBeInTheDocument();
    expect(within(casual).getByText('Notice by length')).toBeInTheDocument();
    expect(within(casual).getByText('Max 2 days a month')).toBeInTheDocument();
    expect(within(casual).getByText('Half days allowed')).toBeInTheDocument();

    const sick = within(dialog).getByTestId('policy-SICK');

    expect(within(sick).getByText('Any notice')).toBeInTheDocument();
    expect(within(sick).queryByText('Half days allowed')).not.toBeInTheDocument();
    expect(
      within(within(dialog).getByTestId('policy-MATERNITY')).getByText('No notice rule'),
    ).toBeInTheDocument();

    // Every type, without exception, is approved by HR -- nothing is labelled automatic.
    for (const code of ['SICK', 'CASUAL', 'ANNUAL', 'MATERNITY']) {
      expect(
        within(within(dialog).getByTestId(`policy-${code}`)).getByText('HR approves'),
      ).toBeInTheDocument();
    }

    expect(within(dialog).queryByText(/Auto-approved/)).not.toBeInTheDocument();
  });

  it('says HR approves every request and nothing is deducted until it does', async () => {
    const dialog = await openGuide();

    expect(within(dialog).getByText('Nothing is approved automatically.')).toBeInTheDocument();
    expect(within(dialog).getByText('Meeting the policy is not an approval.')).toBeInTheDocument();
    expect(within(dialog).getByText('Nothing is deducted while you wait.')).toBeInTheDocument();
  });

  it('states the monthly casual-leave allowance, with half days counting as half', async () => {
    const dialog = await openGuide();

    expect(
      within(dialog).getByText('Up to 2 days of Casual Leave per calendar month.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('A half day counts as 0.5.')).toBeInTheDocument();
    expect(within(dialog).getByText('Pending requests count.')).toBeInTheDocument();
    expect(within(dialog).getByText(/resets on the 1st of each month/)).toBeInTheDocument();
  });

  it('states where a half day is paid from, in the configured order', async () => {
    const dialog = await openGuide();

    expect(
      within(dialog).getByText('Available for Casual Leave and Annual Leave.'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        /a half day comes out of Casual Leave while you have at least half a day of it left, and out of Annual Leave otherwise\. It is never split/,
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('There is no separate half-day balance.')).toBeInTheDocument();
  });

  it('states the team rule with the exact warning employees see', async () => {
    const dialog = await openGuide();

    expect(
      within(dialog).getByText('One person per team on approved leave at a time.'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        /One of your team members is already on leave on your selected date\. Please coordinate with your team before submitting your request\./,
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        /Team leave capacity reached; another team member’s leave was approved\./,
      ),
    ).toBeInTheDocument();
  });

  it('states the cancellation rules and the historical lock', async () => {
    const dialog = await openGuide();

    expect(
      within(dialog).getByText('You can cancel your own leave until it starts'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText('HR cannot cancel your approved leave without you.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Past leave is locked.')).toBeInTheDocument();
  });

  it('states the score arithmetic, and says nothing about a handover', async () => {
    const dialog = await openGuide();

    expect(within(dialog).getByText('Each refused leave taken anyway')).toBeInTheDocument();
    expect(within(dialog).getByText('−20')).toBeInTheDocument();
    expect(within(dialog).getByText('−10')).toBeInTheDocument();
    expect(within(dialog).queryByText(/handover/i)).not.toBeInTheDocument();
    expect(
      within(dialog).getByText(/Cancelling the request gives the 10 points back/),
    ).toBeInTheDocument();
  });

  it('is one click from the leave score on the dashboard', async () => {
    renderAt('/dashboard');

    const heading = await screen.findByRole('heading', { name: 'Leave Score' });
    const card = heading.closest<HTMLElement>('div[class*="rounded"]')!;

    await userEvent.click(within(card).getByRole('button', { name: 'See leave policy' }));

    expect(await screen.findByRole('dialog', { name: 'Leave Policy' })).toBeInTheDocument();
  });
});
