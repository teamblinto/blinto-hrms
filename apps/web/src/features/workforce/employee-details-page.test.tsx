import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildUser, LEAVE_TYPES, mockApi } from '@/test/api-mock';

const TARGET_ID = '99999999-9999-4999-8999-999999999999';

/** The employee being looked at — deliberately not the signed-in user. */
const TARGET = buildUser('EMPLOYEE', {
  id: TARGET_ID,
  // Both identifiers, because the point of several assertions below is that only one of
  // them ever reaches the screen.
  employeeId: 'EMP-0042',
  employeeCode: 'BLT-0042',
  firstName: 'Mukta',
  lastName: 'Rahman',
  fullName: 'Mukta Rahman',
  email: 'mukta.rahman@blinto.co',
  phone: '+880 1900 123456',
  department: 'Engineering',
  designation: 'Backend Engineer',
  joinedOn: '2025-02-17',
});

const BALANCES = [
  {
    leaveTypeId: LEAVE_TYPES[0]!.id,
    leaveTypeName: 'Annual Leave',
    leaveTypeCode: 'ANNUAL',
    color: '#0048b5',
    leaveYear: 2026,
    allocated: 15,
    carriedForward: 0,
    used: 4,
    // The days-awaiting-a-decision figure the panel shows; named `reserved` on the wire.
    reserved: 2,
    adjustments: 0,
    remaining: 11,
  },
];

const ATTENDANCE = [
  {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    attendanceDate: '2026-08-19',
    firstClockInAt: '2026-08-19T03:20:00.000Z',
    lastClockOutAt: '2026-08-19T12:00:00.000Z',
    attendanceStatus: 'LATE',
    totalWorkSeconds: 31_200,
    requiresReview: false,
    note: null,
  },
];

const LEAVE_HISTORY = {
  items: [
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      employee: {
        id: TARGET_ID,
        fullName: 'Mukta Rahman',
        employeeId: 'EMP-0042',
        employeeCode: 'BLT-0042',
        avatarUrl: null,
        designation: 'Backend Engineer',
        department: 'Engineering',
      },
      leaveTypeId: LEAVE_TYPES[0]!.id,
      leaveTypeName: 'Annual Leave',
      leaveTypeCode: 'ANNUAL',
      color: '#0048b5',
      startDate: '2026-07-06',
      endDate: '2026-07-08',
      totalDays: 3,
      reason: 'Family trip',
      status: 'APPROVED',
      urgency: 'REGULAR',
      createdAt: '2026-06-20T00:00:00.000Z',
      reviewedAt: '2026-06-21T00:00:00.000Z',
      reviewedBy: null,
      reviewComment: null,
    },
  ],
  total: 1,
  page: 1,
  pageSize: 10,
  totalPages: 1,
};

function renderDetails(
  role: 'ADMIN' | 'HR' | 'EMPLOYEE' = 'HR',
  /** Paths to leave unmocked, so the mock refuses them the way the server would. */
  refuse: readonly string[] = [],
): void {
  const routes: Record<string, unknown> = {
    [`/users/${TARGET_ID}`]: TARGET,
    [`/leave/balances/${TARGET_ID}`]: BALANCES,
    [`/attendance/users/${TARGET_ID}`]: ATTENDANCE,
    '/leave/requests': LEAVE_HISTORY,
  };

  // Deleted rather than set to `undefined`: the mock tests key presence, so an explicit
  // `undefined` answers 200 with an empty body and the page never sees a refusal at all.
  for (const path of refuse) {
    delete routes[path];
  }

  mockApi({ user: buildUser(role), routes });

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/workforce/${TARGET_ID}`]}>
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

describe('employee details', () => {
  it('shows the employee named in the URL, not a hard-coded one', async () => {
    // The page this replaces ignored the route parameter entirely and rendered one fixture
    // employee for every id, so this is the assertion that matters most.
    renderDetails();

    expect(await screen.findByRole('heading', { name: 'Mukta Rahman' })).toBeInTheDocument();
    expect(screen.getByText('EMP-0042')).toBeInTheDocument();
    expect(screen.getByText('mukta.rahman@blinto.co')).toBeInTheDocument();
    expect(screen.getByText('Engineering')).toBeInTheDocument();
    expect(screen.getByText('+880 1900 123456')).toBeInTheDocument();
  });

  it("shows the company's employee ID and never the generated code", async () => {
    /*
     * The identifier a person reads is the one HR entered, not the `BLT-0042` this
     * application generated for itself.
     *
     * Asserting the absence as well as the presence, because the two are easy to confuse in a
     * mapper and the wrong one looks perfectly plausible on screen -- both are short strings
     * with a prefix and a number, and nobody reviewing a screenshot would catch it.
     */
    renderDetails();

    expect(await screen.findByText('EMP-0042')).toBeInTheDocument();
    expect(screen.queryByText('BLT-0042')).not.toBeInTheDocument();
    expect(screen.queryByText('#BLT-0042')).not.toBeInTheDocument();
  });

  it('shows their real leave balances and leave history', async () => {
    renderDetails();

    await screen.findByRole('heading', { name: 'Mukta Rahman' });

    expect(screen.getByRole('heading', { name: /leave balances/i })).toBeInTheDocument();
    expect(screen.getByText('11')).toBeInTheDocument();
    expect(screen.getByText(/2 day\(s\) awaiting a decision/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /leave history/i })).toBeInTheDocument();
  });

  it('shows their attendance for the last 30 days', async () => {
    renderDetails();

    await screen.findByRole('heading', { name: 'Mukta Rahman' });
    expect(await screen.findByRole('heading', { name: /^attendance$/i })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: /attendance for mukta rahman/i })).toBeInTheDocument();
  });

  it('says so when attendance history is refused, and still shows the rest', async () => {
    // Attendance needs `attendance:read:any`, which the other three queries do not. A refusal
    // there must not blank the page -- an empty table would read as "never came in".
    renderDetails('HR', [`/attendance/users/${TARGET_ID}`]);

    await screen.findByRole('heading', { name: 'Mukta Rahman' });
    expect(
      await screen.findByText(/do not have access to this person’s attendance history/i),
    ).toBeInTheDocument();

    // The rest of the record survived.
    expect(screen.getByRole('heading', { name: /leave balances/i })).toBeInTheDocument();
    expect(screen.getByText('EMP-0042')).toBeInTheDocument();
  });

  it('reports a missing employee rather than rendering an empty shell', async () => {
    renderDetails('HR', [`/users/${TARGET_ID}`]);

    expect(await screen.findByText(/employee not found/i)).toBeInTheDocument();
  });
});
