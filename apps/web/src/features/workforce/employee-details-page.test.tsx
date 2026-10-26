import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import {
  buildUser,
  EMPLOYEE_TYPES,
  LEAVE_REQUEST_POLICY_DEFAULTS,
  LEAVE_TYPES,
  mockApi,
  requestedUrl,
} from '@/test/api-mock';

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
    manualAllocated: null,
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
      ...LEAVE_REQUEST_POLICY_DEFAULTS,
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
  /** The employee's own record, for the tests that turn on a field of it. */
  target: unknown = TARGET,
  /** Their balances, for the tests about an allowance set by hand. */
  balances: unknown = BALANCES,
): void {
  const routes: Record<string, unknown> = {
    [`/users/${TARGET_ID}`]: target,
    [`/leave/balances/${TARGET_ID}`]: balances,
    [`/leave/balances/${TARGET_ID}/allocation`]: balances,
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

/** The request the allowance dialog sent, once it has been sent. */
async function allocationCall(): Promise<[unknown, unknown] | undefined> {
  return waitFor(() => {
    const call = vi
      .mocked(fetch)
      .mock.calls.find(([url]) => requestedUrl(url).endsWith('/allocation'));

    expect(call).toBeDefined();

    return call as unknown as [unknown, unknown];
  });
}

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

  it('says what kind of employment this is and when annual leave starts counting', async () => {
    /*
     * The pair HR checks after recording somebody's history.
     *
     * Neither was on this page. Annual leave is counted in office working days from the
     * eligibility date, so a probation recorded as ending on the wrong day is a wrong
     * balance -- and the difference between counting from the joining date and counting from
     * the end of a six-month probation is most of a year of entitlement, with nothing on
     * screen to tell the two apart.
     */
    renderDetails('HR', [], {
      ...TARGET,
      employeeTypeName: 'Full-Time',
      employmentPeriodEndDate: '2025-08-16',
      annualLeaveEligibleFrom: '2025-08-16',
    });

    expect(await screen.findByText('Full-Time')).toBeInTheDocument();
    expect(screen.getByText('Aug 16, 2025')).toBeInTheDocument();
    // Their joining date is also on the page, so the eligibility date has to be the other
    // one -- the whole point being that they differ.
    expect(screen.getByText('Feb 17, 2025')).toBeInTheDocument();
  });

  it('says an internship earns none rather than showing a blank', async () => {
    renderDetails('HR', [], {
      ...TARGET,
      employeeTypeName: 'Intern',
      employmentDurationMonths: 6,
      annualLeaveEligibleFrom: null,
    });

    expect(await screen.findByText('Earns none')).toBeInTheDocument();
    expect(screen.getByText('Intern · 6 months')).toBeInTheDocument();
  });

  it('asks when probation ended, for somebody who served one before this system existed', async () => {
    /*
     * The reason this field exists.
     *
     * An organisation adopting this software has staff who joined years ago and finished
     * probation long before any of it was installed. There is no earlier record to inherit
     * the date from, and their joining date is the wrong answer -- months of it carried no
     * annual leave. So they are recorded as Full-Time, which is what they are now, with the
     * day probation ended stated outright.
     */
    const user = userEvent.setup();
    renderDetails('HR', [], { ...TARGET, employeeTypeId: EMPLOYEE_TYPES[0]!.id });

    await user.click(await screen.findByRole('button', { name: /edit details/i }));

    const field = await screen.findByLabelText(/probation ended on/i);

    expect(field).toBeInTheDocument();
    /*
     * Required, and that is the point rather than a detail.
     *
     * Optional was the wrong shape: left blank it fell back to the joining date, which grants
     * a year of entitlement for months somebody spent on probation earning none -- and
     * nothing can detect it afterwards, because the period is over and no row describes it.
     */
    expect(field).toBeRequired();
    // The hint an empty field carries: it says what the date is for, and what it is for
    // somebody who served no probation at all.
    expect(screen.getByText(/annual leave is counted from this date/i)).toBeInTheDocument();
  });

  it('offers the joining date for somebody permanent from their first day', async () => {
    // The commonest answer, and making HR retype a date the form already knows is how a
    // required field becomes an annoyance rather than a safeguard.
    const user = userEvent.setup();
    renderDetails('HR', [], {
      ...TARGET,
      employeeTypeId: EMPLOYEE_TYPES[0]!.id,
      employmentPeriodEndDate: '2025-08-16',
    });

    await user.click(await screen.findByRole('button', { name: /edit details/i }));
    await user.click(await screen.findByRole('button', { name: /use the joining date/i }));

    expect(await screen.findByLabelText(/probation ended on/i)).toHaveValue(TARGET.joinedOn);
  });

  it('asks for a duration instead when the period has not finished', async () => {
    // A probation still running derives its own end date from its months. Asking for both
    // would let the row hold a duration and an end date that disagree.
    const user = userEvent.setup();
    renderDetails('HR', [], { ...TARGET, employeeTypeId: EMPLOYEE_TYPES[1]!.id });

    await user.click(await screen.findByRole('button', { name: /edit details/i }));

    expect(await screen.findByLabelText(/duration \(months\)/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/probation ended on/i)).not.toBeInTheDocument();
  });

  it('shows their real leave balances and leave history', async () => {
    renderDetails();

    await screen.findByRole('heading', { name: 'Mukta Rahman' });

    expect(screen.getByRole('heading', { name: /leave balances/i })).toBeInTheDocument();
    expect(screen.getByText('11')).toBeInTheDocument();
    expect(screen.getByText(/2 day\(s\) awaiting a decision/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /leave history/i })).toBeInTheDocument();
  });

  it('reserves the two leave controls for an administrator', async () => {
    /*
     * Both capabilities are held by ADMIN alone, so HR seeing either button would be a
     * button that fails. They are two buttons because they answer two questions: what this
     * person is entitled to, and what they had already taken before the system existed.
     */
    renderDetails('ADMIN');
    await screen.findByRole('heading', { name: 'Mukta Rahman' });

    expect(screen.getByRole('button', { name: 'Set allowance' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Already taken' })).toBeInTheDocument();

    cleanup();
    vi.unstubAllGlobals();
    renderDetails('HR');
    await screen.findByRole('heading', { name: 'Mukta Rahman' });

    expect(screen.queryByRole('button', { name: 'Set allowance' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Already taken' })).not.toBeInTheDocument();
  });

  it('sets an allowance by hand, and says what the leave type would give', async () => {
    renderDetails('ADMIN');
    await screen.findByRole('heading', { name: 'Mukta Rahman' });

    await userEvent.click(screen.getByRole('button', { name: 'Set allowance' }));

    const dialog = await screen.findByRole('dialog');
    const field = within(dialog).getByLabelText('Annual Leave');

    // Empty, not pre-filled with the derived figure: the one thing the dialog has to say is
    // which employees are on the leave type's terms and which are not.
    expect(field).toHaveValue(null);
    expect(
      within(dialog).getByText(/Currently 15 day\(s\), from the leave type/),
    ).toBeInTheDocument();

    await userEvent.type(field, '20');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    const call = await allocationCall();
    expect(call?.[1]).toMatchObject({ method: 'PUT' });
    expect(JSON.parse(String((call?.[1] as { body: string }).body))).toMatchObject({
      leaveTypeId: LEAVE_TYPES[0]!.id,
      days: 20,
    });
  });

  it('clears an allowance by emptying the field, which sends null rather than zero', async () => {
    /*
     * The reversibility of the whole feature. Zero would be an allowance of no days -- a
     * different answer -- so an emptied field has to send null, or an employee once given a
     * figure could never be put back on the leave type's terms.
     */
    renderDetails('ADMIN', [], TARGET, [{ ...BALANCES[0], manualAllocated: 20, allocated: 20 }]);
    await screen.findByRole('heading', { name: 'Mukta Rahman' });

    await userEvent.click(screen.getByRole('button', { name: 'Set allowance' }));

    const dialog = await screen.findByRole('dialog');
    const field = within(dialog).getByLabelText('Annual Leave');
    expect(field).toHaveValue(20);

    await userEvent.clear(field);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    const call = await allocationCall();
    expect(JSON.parse(String((call?.[1] as { body: string }).body))).toMatchObject({ days: null });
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
