import type { LeaveRequest } from '@repo/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import {
  buildUser,
  LEAVE_TYPES,
  mockApi,
  requestedUrl,
  LEAVE_REQUEST_POLICY_DEFAULTS,
} from '@/test/api-mock';

/** The signed-in employee, so the request below is their own. */
const ME = buildUser('EMPLOYEE');
const REQUEST_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

/** Approved leave in the future, which is the case an employee asks to cancel. */
function buildApproved(overrides: Partial<LeaveRequest> = {}): LeaveRequest {
  return {
    id: REQUEST_ID,
    employee: {
      id: ME.id,
      employeeId: ME.employeeId,
      employeeCode: ME.employeeCode,
      firstName: ME.firstName,
      lastName: ME.lastName,
      fullName: ME.fullName,
      designation: ME.designation,
      department: ME.department,
      avatarUrl: null,
    },
    leaveTypeId: LEAVE_TYPES[0]!.id,
    leaveTypeName: 'Annual Leave',
    color: '#0048b5',
    leaveYear: 2026,
    startDate: '2026-12-21',
    endDate: '2026-12-22',
    requestedDays: 2,
    urgency: 'REGULAR',
    reason: 'Family trip',
    status: 'APPROVED',
    appliedAt: '2026-09-01T04:00:00.000Z',
    reviewedBy: null,
    reviewedAt: '2026-09-02T04:00:00.000Z',
    reviewComment: null,
    cancellation: null,
    days: [],
    ...LEAVE_REQUEST_POLICY_DEFAULTS,
    ...overrides,
  };
}

function renderMyLeaves(request: LeaveRequest): void {
  mockApi({
    user: ME,
    routes: {
      '/leave/requests': { items: [request], total: 1, page: 1, pageSize: 20, totalPages: 1 },
      [`/leave/requests/${REQUEST_ID}/cancel`]: { ...request, status: 'CANCELLED' },
      [`/leave/requests/${REQUEST_ID}/proposal/respond`]: request,
    },
  });

  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/leaves']}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Opens the detail dialog for the one request on the page. */
async function openRequest(): Promise<HTMLElement> {
  await userEvent.click(await screen.findByRole('button', { name: /Annual Leave request$/ }));

  return screen.findByRole('dialog');
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('cancelling your own approved leave', () => {
  it('cancels outright, and says the days come straight back', async () => {
    /*
     * The rule this changed to. Giving days back needs nobody's agreement: the employee is
     * the one person a refusal would be protecting, and making them wait on a decision to
     * *not* take time off produced a queue item that was approved every time. So the button
     * cancels, and the sentence beside it says the days come back rather than stay booked.
     */
    renderMyLeaves(buildApproved());

    const dialog = await openRequest();

    expect(within(dialog).getByRole('button', { name: 'Cancel leave' })).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: 'Request cancellation' }),
    ).not.toBeInTheDocument();
    expect(within(dialog).getByText(/the days come straight back/i)).toBeInTheDocument();
  });

  it('asks the cancel endpoint, not the old request-cancellation one', async () => {
    renderMyLeaves(buildApproved());

    const dialog = await openRequest();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel leave' }));

    const call = await waitFor(() => {
      const found = vi
        .mocked(fetch)
        .mock.calls.find(([url]) =>
          requestedUrl(url).endsWith(`/leave/requests/${REQUEST_ID}/cancel`),
        );

      expect(found).toBeDefined();

      return found as unknown as [unknown, { method: string }];
    });

    expect(call[1].method).toBe('POST');
    expect(
      vi
        .mocked(fetch)
        .mock.calls.some(([url]) => requestedUrl(url).endsWith('/request-cancellation')),
    ).toBe(false);
  });

  it('says who oversees the leave, and whether the handover is confirmed', async () => {
    /*
     * The handover is the manager's to answer and the score deducts for it, so the employee
     * has to be able to see where it stands and who to ask -- a deduction with no visible
     * cause is a dispute waiting to happen.
     */
    renderMyLeaves(
      buildApproved({
        manager: {
          id: 'manager-id',
          employeeId: 'EMP-0009',
          employeeCode: 'BLT-0009',
          firstName: 'Farhana',
          lastName: 'Karim',
          fullName: 'Farhana Karim',
          designation: null,
          department: null,
          avatarUrl: null,
        },
        handover: { done: false, markedBy: null, markedAt: null },
      }),
    );

    const dialog = await openRequest();

    expect(within(dialog).getByText('Farhana Karim')).toBeInTheDocument();
    expect(within(dialog).getByText('Not confirmed')).toBeInTheDocument();
    expect(within(dialog).getByText('Farhana Karim marks this')).toBeInTheDocument();
    // The employee reads it; they do not get to answer it.
    expect(within(dialog).queryByRole('radio')).not.toBeInTheDocument();
  });

  it('shows which rule a late request missed, and what it costs', async () => {
    renderMyLeaves(
      buildApproved({
        status: 'PENDING',
        autoApproved: false,
        policyVerdict: 'OUT_OF_POLICY',
        outOfPolicyReason: "One day of this leave needs 3 days' notice, and 1 was given.",
      }),
    );

    const dialog = await openRequest();

    expect(
      within(dialog).getByText(/One day of this leave needs 3 days' notice, and 1 was given/),
    ).toBeInTheDocument();
  });

  it('offers the manager’s suggested dates for an answer', async () => {
    renderMyLeaves(
      buildApproved({
        proposal: {
          kind: 'CHANGE',
          startDate: '2026-12-28',
          endDate: '2026-12-29',
          note: 'The release is that week.',
          proposedBy: {
            id: 'manager-id',
            employeeId: 'EMP-0009',
            employeeCode: 'BLT-0009',
            firstName: 'Farhana',
            lastName: 'Karim',
            fullName: 'Farhana Karim',
            designation: null,
            department: null,
            avatarUrl: null,
          },
          proposedAt: '2026-09-10T04:00:00.000Z',
          outcome: 'PENDING',
          decidedAt: null,
        },
      }),
    );

    const dialog = await openRequest();

    expect(within(dialog).getByText(/Farhana Karim suggested moving this to/)).toBeInTheDocument();
    expect(within(dialog).getByText('The release is that week.')).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Accept new dates' }));

    const call = await waitFor(() => {
      const found = vi
        .mocked(fetch)
        .mock.calls.find(([url]) => requestedUrl(url).endsWith('/proposal/respond'));

      expect(found).toBeDefined();

      return found as unknown as [unknown, { body: string }];
    });

    expect(JSON.parse(call[1].body)).toEqual({ accepted: true });
  });

  it('offers the manager’s request to cancel for an answer, and keeps the leave on no', async () => {
    /*
     * The manager cannot cancel somebody's leave alone; they ask, and the employee's answer
     * is what cancels it. "Keep my leave" is as plain a button as "Agree and cancel",
     * because the leave was approved and staying put is the default.
     */
    renderMyLeaves(
      buildApproved({
        proposal: {
          kind: 'CANCEL',
          startDate: null,
          endDate: null,
          note: 'We need you for the audit that week.',
          proposedBy: {
            id: 'manager-id',
            employeeId: 'EMP-0009',
            employeeCode: 'BLT-0009',
            firstName: 'Farhana',
            lastName: 'Karim',
            fullName: 'Farhana Karim',
            designation: null,
            department: null,
            avatarUrl: null,
          },
          proposedAt: '2026-09-10T04:00:00.000Z',
          outcome: 'PENDING',
          decidedAt: null,
        },
      }),
    );

    const dialog = await openRequest();

    expect(
      within(dialog).getByText('Farhana Karim asked you to cancel this leave'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('We need you for the audit that week.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Agree and cancel' })).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep my leave' }));

    const call = await waitFor(() => {
      const found = vi
        .mocked(fetch)
        .mock.calls.find(([url]) => requestedUrl(url).endsWith('/proposal/respond'));

      expect(found).toBeDefined();

      return found as unknown as [unknown, { body: string }];
    });

    expect(JSON.parse(call[1].body)).toEqual({ accepted: false });
  });
});

describe('deciding a cancellation', () => {
  it('names the two outcomes for what they do, and asks the cancellation endpoint', async () => {
    /*
     * One queue holds both kinds, so the buttons have to say which thing they decide.
     * "Approve" over a cancellation reads as approving the leave -- the opposite of what it
     * does -- and the endpoint it calls has to match the label. Read on Employee Leaves,
     * which is where every decision is taken now.
     */
    mockApi({
      user: buildUser('HR'),
      routes: {
        '/leave/requests/pending': [
          buildApproved({
            status: 'CANCELLATION_REQUESTED',
            cancellation: {
              requestedAt: '2026-09-05T04:00:00.000Z',
              reason: 'Trip cancelled.',
              outcome: 'PENDING',
              reviewedBy: null,
              reviewedAt: null,
              comment: null,
            },
          }),
        ],
        '/leave/requests': { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 },
        '/users': { items: [], total: 0, page: 1, pageSize: 100, totalPages: 1 },
        [`/leave/requests/${REQUEST_ID}/cancellation/approve`]: buildApproved({
          status: 'CANCELLED',
        }),
      },
    });

    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter initialEntries={['/leave-history']}>
          <SessionProvider>
            <App />
          </SessionProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Wants to cancel')).toBeInTheDocument();
    expect(screen.getByText('Trip cancelled.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep leave' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Cancel leave' }));

    await waitFor(() => {
      const call = vi
        .mocked(fetch)
        .mock.calls.find(([url]) => requestedUrl(url).endsWith('/cancellation/approve'));

      expect(call).toBeDefined();
    });
  });
});
