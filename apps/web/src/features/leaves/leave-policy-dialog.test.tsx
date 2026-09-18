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
  },
  {
    ...LEAVE_TYPES[0]!,
    id: 'casual-id',
    code: 'CASUAL',
    name: 'Casual Leave',
    autoApproval: 'BY_NOTICE',
    policyTiers: [
      { upToDays: 1, noticeDays: 3 },
      { upToDays: 3, noticeDays: 10 },
    ],
  },
  {
    ...LEAVE_TYPES[0]!,
    id: 'maternity-id',
    code: 'MATERNITY',
    name: 'Maternity Leave',
    autoApproval: 'NEVER',
    policyTiers: [],
  },
];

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
    renderAt('/leaves');

    await userEvent.click((await screen.findAllByRole('button', { name: 'See leave policy' }))[0]!);

    const dialog = await screen.findByRole('dialog', { name: 'Leave Policy' });

    // Read live from the leave types, so the guide is the policy that is actually enforced.
    const casual = await within(dialog).findByTestId('policy-CASUAL');

    expect(
      within(casual).getByText('1 day: apply at least 3 days before the leave starts'),
    ).toBeInTheDocument();
    expect(
      within(casual).getByText('2–3 days: apply at least 10 days before the leave starts'),
    ).toBeInTheDocument();
    expect(within(casual).getByText('Auto-approved with notice')).toBeInTheDocument();

    const sick = within(dialog).getByTestId('policy-SICK');

    expect(within(sick).getByText('Auto-approved')).toBeInTheDocument();
    // Whether a type needs a handover is the manager's business, not a tag on the guide.
    expect(within(sick).queryByText('No handover')).not.toBeInTheDocument();

    expect(
      within(within(dialog).getByTestId('policy-MATERNITY')).getByText('Manager decides'),
    ).toBeInTheDocument();
  });

  it('states the score arithmetic with its worked example', async () => {
    renderAt('/leaves');

    await userEvent.click((await screen.findAllByRole('button', { name: 'See leave policy' }))[0]!);

    const dialog = await screen.findByRole('dialog', { name: 'Leave Policy' });

    expect(within(dialog).getByText('Each refused leave taken anyway')).toBeInTheDocument();
    expect(within(dialog).getByText('−20')).toBeInTheDocument();
    expect(within(dialog).getByText(/100 − 10 − 10 =/)).toBeInTheDocument();
  });

  it('is one click from the leave score on the dashboard', async () => {
    renderAt('/dashboard');

    const heading = await screen.findByRole('heading', { name: 'Leave Score' });
    const card = heading.closest<HTMLElement>('div[class*="rounded"]')!;

    await userEvent.click(within(card).getByRole('button', { name: 'See leave policy' }));

    expect(await screen.findByRole('dialog', { name: 'Leave Policy' })).toBeInTheDocument();
  });
});
