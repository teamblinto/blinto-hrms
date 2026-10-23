import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildLeaveRequest, buildUser, LEAVE_TYPES, mockApi, requestedUrl } from '@/test/api-mock';
import type {
  LeaveConflictEntry,
  LeaveConflictGroup,
  LeavePreview,
  LeaveType,
  PersonSummary,
  SessionUser,
  Team,
} from '@repo/types';

const ME = buildUser('EMPLOYEE');
const HR = buildUser('HR', { id: '88888888-8888-4888-8888-888888888888' });

const CASUAL: LeaveType = {
  ...LEAVE_TYPES[0]!,
  id: '55555555-5555-4555-8555-555555555555',
  code: 'CASUAL',
  name: 'Casual Leave',
  monthlyLimitDays: 2,
  halfDayFundingOrder: 1,
};
const SICK: LeaveType = {
  ...LEAVE_TYPES[0]!,
  id: '66666666-6666-4666-8666-666666666666',
  code: 'SICK',
  name: 'Sick Leave',
  autoApproval: 'ALWAYS',
  policyTiers: [],
  monthlyLimitDays: null,
  halfDayFundingOrder: null,
};

function person(id: string, fullName: string): PersonSummary {
  const [firstName = '', lastName = ''] = fullName.split(' ');

  return {
    id,
    employeeId: null,
    employeeCode: null,
    firstName,
    lastName,
    fullName,
    designation: null,
    department: null,
    avatarUrl: null,
  };
}

function preview(overrides: Partial<LeavePreview> = {}): LeavePreview {
  return {
    requestedDays: 0.5,
    durationType: 'HALF_DAY',
    halfDayPeriod: 'FIRST_HALF',
    chargedLeaveType: { id: LEAVE_TYPES[0]!.id, name: 'Annual Leave', code: 'ANNUAL' },
    deductionMessage:
      'You do not have sufficient Casual Leave balance. This half-day leave will be deducted from Annual Leave. Annual Leave balance will be reduced by 0.5 day once HR approves it.',
    balance: { leaveTypeName: 'Annual Leave', availableDays: 5, afterDays: 4.5 },
    monthlyAllowance: {
      leaveTypeName: 'Casual Leave',
      months: [
        {
          month: '2026-12',
          limitDays: 2,
          usedDays: 1,
          requestedDays: 0.5,
          remainingDays: 0.5,
          exceeded: false,
        },
      ],
    },
    policy: { verdict: 'IN_POLICY', reason: null, scoreImpact: 0 },
    teamConflict: {
      teamName: 'Development',
      approved: [{ employeeName: 'Rafi Ahmed', dates: ['2026-12-21'] }],
      pending: [{ employeeName: 'Sumi Akter', dates: ['2026-12-21'] }],
      message:
        'One of your team members is already on leave on your selected date. Please coordinate with your team before submitting your request.',
    },
    blockers: [],
    ...overrides,
  };
}

function renderAt(path: string, user: SessionUser, routes: Record<string, unknown>): void {
  mockApi({ user, routes });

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

function callsTo(suffix: string, method = 'GET'): [RequestInfo | URL, RequestInit | undefined][] {
  return vi
    .mocked(fetch)
    .mock.calls.filter(
      ([url, init]) =>
        requestedUrl(url).split('?')[0]!.endsWith(suffix) &&
        (init?.method ?? 'GET').toUpperCase() === method,
    ) as [RequestInfo | URL, RequestInit | undefined][];
}

async function bodySentTo(suffix: string, method: string): Promise<Record<string, unknown>> {
  return waitFor(() => {
    const [call] = callsTo(suffix, method);
    expect(call).toBeDefined();
    const body = call?.[1]?.body;

    return JSON.parse(typeof body === 'string' ? body : '{}') as Record<string, unknown>;
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('applying for leave', () => {
  /** Picks a type once the form has loaded the ones this employee may apply for. */
  async function chooseType(type: LeaveType): Promise<void> {
    await screen.findByRole('option', { name: type.name });
    await userEvent.selectOptions(screen.getByLabelText('Leave Type'), type.id);
  }

  async function fillHalfDay(): Promise<void> {
    await chooseType(CASUAL);
    await userEvent.click(screen.getByRole('radio', { name: 'Half day (0.5 day, one date)' }));
    await userEvent.type(screen.getByLabelText('Date'), '2026-12-21');
  }

  it('always shows the half-day choice, enabled only for types that allow one', async () => {
    renderAt('/leaves', ME, { '/leave/types/available': [CASUAL, SICK] });

    // Visible before any type is chosen, with the reason it is not yet available.
    await screen.findByRole('option', { name: CASUAL.name });
    expect(screen.getByRole('radio', { name: /Half day/ })).toBeDisabled();
    expect(screen.getByText('Choose Casual Leave to take a half day.')).toBeInTheDocument();

    await chooseType(SICK);
    expect(screen.getByRole('radio', { name: /Half day/ })).toBeDisabled();
    expect(
      screen.getByText(
        'Sick Leave can only be taken in full days. Half days are available for Casual Leave.',
      ),
    ).toBeInTheDocument();

    await chooseType(CASUAL);
    expect(screen.getByRole('radio', { name: /Half day/ })).toBeEnabled();
  });

  it('hides the choice for somebody with no type that allows half days', async () => {
    renderAt('/leaves', ME, { '/leave/types/available': [SICK] });

    await screen.findByRole('option', { name: SICK.name });
    expect(screen.queryByRole('radio', { name: /Half day/ })).not.toBeInTheDocument();
  });

  it('asks which half, drops the end date, and shows the server’s deduction source and team warning', async () => {
    renderAt('/leaves', ME, {
      '/leave/types/available': [CASUAL, SICK],
      '/leave/requests/preview': preview(),
    });

    await fillHalfDay();

    expect(screen.queryByLabelText('End Date')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Which half')).toBeInTheDocument();

    expect(await screen.findByTestId('deduction-message')).toHaveTextContent(
      'You do not have sufficient Casual Leave balance. This half-day leave will be deducted from Annual Leave.',
    );
    expect(
      screen.getByText(
        'One of your team members is already on leave on your selected date. Please coordinate with your team before submitting your request.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/Also waiting for HR on these dates: Sumi Akter/)).toBeInTheDocument();
    expect(screen.getByText(/1 day of 2 days left before this request/)).toBeInTheDocument();

    const [call] = callsTo('/leave/requests/preview');
    const url = new URL(requestedUrl(call![0]), 'http://localhost');
    expect(url.searchParams.get('durationType')).toBe('HALF_DAY');
    expect(url.searchParams.get('halfDayPeriod')).toBe('FIRST_HALF');
    expect(url.searchParams.get('endDate')).toBe('2026-12-21');
  });

  it('submits a half day for HR approval and never calls it approved', async () => {
    renderAt('/leaves', ME, {
      '/leave/types/available': [CASUAL, SICK],
      '/leave/requests/preview': preview(),
      'POST /leave/requests': buildLeaveRequest({
        status: 'PENDING',
        durationType: 'HALF_DAY',
        halfDayPeriod: 'FIRST_HALF',
        requestedDays: 0.5,
        reviewedAt: null,
      }),
    });

    await fillHalfDay();
    await screen.findByTestId('deduction-message');
    await userEvent.type(screen.getByLabelText('Reason / Description'), 'Clinic visit');
    await userEvent.click(screen.getByRole('button', { name: 'Submit for HR approval' }));

    expect(await bodySentTo('/leave/requests', 'POST')).toMatchObject({
      leaveTypeId: CASUAL.id,
      startDate: '2026-12-21',
      endDate: '2026-12-21',
      durationType: 'HALF_DAY',
      halfDayPeriod: 'FIRST_HALF',
    });
    expect(await screen.findByText('Submitted — waiting for HR approval')).toBeInTheDocument();
    expect(screen.queryByText('Leave approved')).not.toBeInTheDocument();
  });

  it('will not submit what the server would refuse, and says why', async () => {
    renderAt('/leaves', ME, {
      '/leave/types/available': [CASUAL],
      '/leave/requests/preview': preview({
        blockers: [
          {
            code: 'LEAVE_MONTHLY_LIMIT_EXCEEDED',
            message:
              'You have already used your Casual Leave allowance of 2 days for December 2026. You can apply again from the start of next month.',
          },
        ],
      }),
    });

    await fillHalfDay();

    expect(
      await screen.findByText(/already used your Casual Leave allowance of 2 days/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit for HR approval' })).toBeDisabled();
  });
});

describe('leave history for the employee', () => {
  it('lists every leave date with the balance it came out of', async () => {
    renderAt('/leaves', ME, {
      '/leave/usage/me': {
        leaveYear: 2026,
        fullDayCount: 1,
        halfDayCount: 2,
        consumedDays: 2,
        pendingDays: 0.5,
        byType: [
          {
            leaveTypeId: CASUAL.id,
            leaveTypeName: 'Casual Leave',
            leaveTypeCode: 'CASUAL',
            color: '#0048b5',
            consumedDays: 0.5,
            pendingDays: 0,
          },
          {
            leaveTypeId: LEAVE_TYPES[0]!.id,
            leaveTypeName: 'Annual Leave',
            leaveTypeCode: 'ANNUAL',
            color: '#0048b5',
            consumedDays: 1.5,
            pendingDays: 0.5,
          },
        ],
        records: [
          {
            requestId: 'r1',
            date: '2026-10-16',
            leaveTypeName: 'Casual Leave',
            durationType: 'HALF_DAY',
            halfDayPeriod: 'SECOND_HALF',
            chargedLeaveTypeName: 'Annual Leave',
            amount: 0.5,
            status: 'APPROVED',
          },
          {
            requestId: 'r2',
            date: '2026-10-12',
            leaveTypeName: 'Annual Leave',
            durationType: 'FULL_DAY',
            halfDayPeriod: null,
            chargedLeaveTypeName: 'Annual Leave',
            amount: 1,
            status: 'APPROVED',
          },
          {
            requestId: 'r3',
            date: '2026-10-05',
            leaveTypeName: 'Casual Leave',
            durationType: 'HALF_DAY',
            halfDayPeriod: 'FIRST_HALF',
            chargedLeaveTypeName: 'Casual Leave',
            amount: 0.5,
            status: 'REJECTED',
          },
        ],
      },
    });

    const usage = (
      await screen.findByRole('heading', { name: 'Leave Usage' })
    ).closest<HTMLElement>('div[class*="rounded"]')!;

    expect(within(usage).getByText('Half days taken')).toBeInTheDocument();
    expect(within(usage).getByText('2 days', { selector: 'dd' })).toBeInTheDocument();
    expect(within(usage).getByText(/1\.5 days consumed · 0\.5 day pending/)).toBeInTheDocument();

    await userEvent.click(within(usage).getByRole('button', { name: 'View leave dates' }));

    const dialog = await screen.findByRole('dialog', { name: 'Your leave dates' });
    const rows = within(dialog).getAllByRole('row').slice(1);

    expect(within(rows[0]!).getByText('Half day · Second half')).toBeInTheDocument();
    expect(within(rows[0]!).getAllByText('Annual Leave')).toHaveLength(1);
    expect(within(rows[0]!).getByText('0.5 day')).toBeInTheDocument();
    // A rejected request is listed, never counted: no source and no amount.
    expect(within(rows[2]!).getAllByText('—')).toHaveLength(2);
  });

  it('offers no cancel button on leave that is already in the past', async () => {
    const past = buildLeaveRequest({
      lockState: 'HISTORICAL',
      startDate: '2026-01-05',
      endDate: '2026-01-06',
    });
    renderAt('/leaves', ME, {
      '/leave/requests': { items: [past], total: 1, page: 1, pageSize: 3, totalPages: 1 },
    });

    await userEvent.click(await screen.findByRole('button', { name: /Annual Leave request$/ }));
    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByText(/in the past, so it is read-only/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Cancel leave' })).not.toBeInTheDocument();
  });
});

describe('HR and team conflicts', () => {
  const RAFI = person('a1111111-1111-4111-8111-111111111111', 'Rafi Ahmed');
  const SUMI = person('b2222222-2222-4222-8222-222222222222', 'Sumi Akter');
  const TANI = person('c3333333-3333-4333-8333-333333333333', 'Tani Das');

  function entry(
    requestId: string,
    who: PersonSummary,
    status: LeaveConflictEntry['status'],
    extra: Partial<LeaveConflictEntry> = {},
  ): LeaveConflictEntry {
    return {
      requestId,
      employee: who,
      leaveTypeName: 'Annual Leave',
      durationType: 'FULL_DAY',
      halfDayPeriod: null,
      status,
      startDate: '2026-12-21',
      endDate: '2026-12-21',
      requestedDays: 1,
      lockState: 'OPEN',
      capacityOverride: false,
      ...extra,
    };
  }

  function group(requests: LeaveConflictEntry[]): LeaveConflictGroup {
    return {
      key: 'dev:2026-12-21',
      teamId: 'dev',
      teamName: 'Development',
      startDate: '2026-12-21',
      endDate: '2026-12-21',
      dates: ['2026-12-21'],
      pendingCount: requests.filter((row) => row.status === 'PENDING').length,
      approvedCount: requests.filter((row) => row.status === 'APPROVED').length,
      closedCount: 0,
      capacityExceeded: false,
      hasOverride: false,
      requests,
    };
  }

  it('groups the team’s requests and rejects exactly the conflicting pending ones, after confirming', async () => {
    renderAt('/leave-history', HR, {
      '/leave/team-conflicts': [
        group([
          entry('a-kept', RAFI, 'APPROVED'),
          entry('b-pending', SUMI, 'PENDING'),
          entry('c-pending', TANI, 'PENDING', {
            leaveTypeName: 'Casual Leave',
            durationType: 'HALF_DAY',
            halfDayPeriod: 'SECOND_HALF',
            requestedDays: 0.5,
          }),
        ]),
      ],
      '/leave/team-conflicts/resolve': { retained: buildLeaveRequest(), rejected: [] },
    });

    const card = await screen.findByTestId('team-conflict-group');

    expect(within(card).getByText(/Development — .* — 3 requests/)).toBeInTheDocument();
    expect(within(card).getByText('1 approved')).toBeInTheDocument();
    expect(within(card).getByText('2 pending')).toBeInTheDocument();

    await userEvent.click(
      within(card).getByRole('button', {
        name: 'One member already on leave — reject other conflicting requests',
      }),
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Reject the other conflicting requests?',
    });

    expect(within(dialog).getByText('Sumi Akter')).toBeInTheDocument();
    expect(within(dialog).getByText('Tani Das')).toBeInTheDocument();
    // Nothing has been sent yet: the confirmation comes first.
    expect(callsTo('/leave/team-conflicts/resolve', 'POST')).toHaveLength(0);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject 2 requests' }));

    expect(await bodySentTo('/leave/team-conflicts/resolve', 'POST')).toEqual({
      retainedRequestId: 'a-kept',
      rejectRequestIds: ['b-pending', 'c-pending'],
    });
  });

  it('will not reject the group until somebody is approved', async () => {
    renderAt('/leave-history', HR, {
      '/leave/team-conflicts': [
        group([entry('b-pending', SUMI, 'PENDING'), entry('c-pending', TANI, 'PENDING')]),
      ],
    });

    const card = await screen.findByTestId('team-conflict-group');

    expect(
      within(card).getByRole('button', {
        name: 'One member already on leave — reject other conflicting requests',
      }),
    ).toBeDisabled();
    expect(
      within(card).getByText(/Approve the request you want to keep first/),
    ).toBeInTheDocument();
  });

  it('needs an explicit exception and a reason to approve past the team rule', async () => {
    const pending = buildLeaveRequest({
      id: 'dddddddd-4444-4ddd-8ddd-dddddddddddd',
      status: 'PENDING',
      reviewedAt: null,
      employee: SUMI,
    });

    renderAt(`/leave-history?request=${pending.id}`, HR, {
      [`/leave/requests/${pending.id}`]: pending,
      [`/leave/requests/${pending.id}/conflicts`]: [
        group([entry('a-kept', RAFI, 'APPROVED'), entry(pending.id, SUMI, 'PENDING')]),
      ],
      [`/leave/requests/${pending.id}/approve`]: { ...pending, status: 'APPROVED' },
    });

    const dialog = await screen.findByRole('dialog');
    const panel = await within(dialog).findByTestId('team-conflict-panel');

    expect(within(panel).getByText('Rafi Ahmed')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Approve' })).toBeDisabled();

    await userEvent.click(
      within(panel).getByRole('checkbox', { name: /Authorise a team capacity exception/ }),
    );

    const approve = within(dialog).getByRole('button', { name: 'Approve with exception' });
    expect(approve).toBeDisabled();

    await userEvent.type(
      within(panel).getByLabelText(/Reason for the exception/),
      'Cover arranged.',
    );
    await userEvent.click(approve);

    expect(await bodySentTo(`/leave/requests/${pending.id}/approve`, 'POST')).toEqual({
      overrideTeamCapacity: true,
      overrideReason: 'Cover arranged.',
    });
  });
});

describe('managing teams', () => {
  it('moves an employee into a team with one click, saying where they came from', async () => {
    const dev: Team = {
      id: 'team-dev',
      name: 'Development',
      description: null,
      isActive: true,
      memberCount: 1,
      members: [person('a1111111-1111-4111-8111-111111111111', 'Rafi Ahmed')],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const sales: Team = {
      ...dev,
      id: 'team-sales',
      name: 'Sales',
      members: [person('b2222222-2222-4222-8222-222222222222', 'Sumi Akter')],
    };

    renderAt('/teams', HR, {
      '/teams': [dev, sales],
      '/users/directory': [...dev.members, ...sales.members],
      '/teams/team-dev/members/b2222222-2222-4222-8222-222222222222': dev,
    });

    const card = await screen.findByTestId('team-Development');
    const picker = within(card).getByLabelText('Add a member');

    expect(
      within(picker).getByRole('option', { name: 'Sumi Akter (moves from Sales)' }),
    ).toBeInTheDocument();

    await userEvent.selectOptions(picker, 'b2222222-2222-4222-8222-222222222222');
    await userEvent.click(within(card).getByRole('button', { name: 'Add' }));

    await waitFor(() => {
      expect(
        callsTo('/teams/team-dev/members/b2222222-2222-4222-8222-222222222222', 'PUT'),
      ).toHaveLength(1);
    });
  });

  it('is read-only for somebody without team:manage', async () => {
    const reader = buildUser('EMPLOYEE', {
      id: '77777777-7777-4777-8777-777777777777',
      permissions: [...buildUser('EMPLOYEE').permissions, 'leave:read:any'],
    });

    renderAt('/teams', reader, {
      '/teams': [
        {
          id: 'team-dev',
          name: 'Development',
          description: null,
          isActive: true,
          memberCount: 0,
          members: [],
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    });

    expect(await screen.findByTestId('team-Development')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New team' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Add a member')).not.toBeInTheDocument();
  });
});
