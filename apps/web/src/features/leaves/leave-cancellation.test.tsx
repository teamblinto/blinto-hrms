import type { LeaveRequest } from '@repo/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildTeamDashboard, buildUser, LEAVE_TYPES, mockApi, requestedUrl } from '@/test/api-mock';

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
    ...overrides,
  };
}

function renderMyLeaves(request: LeaveRequest): void {
  mockApi({
    user: ME,
    routes: {
      '/leave/requests': { items: [request], total: 1, page: 1, pageSize: 20, totalPages: 1 },
      [`/leave/requests/${REQUEST_ID}/request-cancellation`]: request,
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

describe('asking to cancel approved leave', () => {
  it('offers the ask rather than a withdrawal, and says the days stay booked', async () => {
    /*
     * The rule this exists for. An employee used to be able to withdraw leave HR had already
     * granted, on their own, and the days went straight back onto their balance. Now they ask,
     * and the screen says outright that nothing has moved yet -- which is the part people
     * assume is not true.
     */
    renderMyLeaves(buildApproved());

    const dialog = await openRequest();

    expect(
      within(dialog).getByRole('button', { name: 'Request cancellation' }),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: /Withdraw Request/ }),
    ).not.toBeInTheDocument();
    expect(within(dialog).getByText(/the days stay booked until they decide/i)).toBeInTheDocument();
  });

  it('sends the reason with the ask', async () => {
    renderMyLeaves(buildApproved());

    const dialog = await openRequest();

    await userEvent.type(
      within(dialog).getByLabelText(/why do you want to cancel it/i),
      'Trip cancelled.',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Request cancellation' }));

    const call = await waitFor(() => {
      const found = vi
        .mocked(fetch)
        .mock.calls.find(([url]) => requestedUrl(url).endsWith('/request-cancellation'));

      expect(found).toBeDefined();

      return found as unknown as [unknown, { body: string; method: string }];
    });

    expect(call[1].method).toBe('POST');
    expect(JSON.parse(call[1].body)).toMatchObject({ reason: 'Trip cancelled.' });
  });

  it('says an ask is waiting, and offers no second one', async () => {
    // Two asks on one leave is not a state anything could render, and the server refuses it.
    const waiting = buildApproved({
      status: 'CANCELLATION_REQUESTED',
      cancellation: {
        requestedAt: '2026-09-05T04:00:00.000Z',
        reason: 'Trip cancelled.',
        outcome: 'PENDING',
        reviewedBy: null,
        reviewedAt: null,
        comment: null,
      },
    });

    renderMyLeaves(waiting);

    const dialog = await openRequest();

    expect(within(dialog).getByText('Cancellation requested')).toBeInTheDocument();
    expect(within(dialog).getByText(/has not decided yet/i)).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: 'Request cancellation' }),
    ).not.toBeInTheDocument();
  });

  it('shows a refusal with its reason, and lets them ask again', async () => {
    /*
     * A refusal has to be visible: the employee is still expected to take the days. And it
     * does not close the door -- the reason they are asking can change, so the ask is offered
     * again rather than the leave looking untouched.
     */
    renderMyLeaves(
      buildApproved({
        cancellation: {
          requestedAt: '2026-09-05T04:00:00.000Z',
          reason: 'Trip cancelled.',
          outcome: 'REFUSED',
          reviewedBy: null,
          reviewedAt: '2026-09-05T09:00:00.000Z',
          comment: 'Cover is already arranged for that week.',
        },
      }),
    );

    const dialog = await openRequest();

    expect(within(dialog).getByText(/Cancellation declined/)).toBeInTheDocument();
    expect(
      within(dialog).getByText('Cover is already arranged for that week.'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Request cancellation' }),
    ).toBeInTheDocument();
  });
});

describe('deciding a cancellation', () => {
  it('names the two outcomes for what they do, and asks the cancellation endpoint', async () => {
    /*
     * One queue holds both kinds, so the buttons have to say which thing they decide.
     * "Approve" over a cancellation reads as approving the leave -- the opposite of what it
     * does -- and the endpoint it calls has to match the label.
     */
    const dashboard = buildTeamDashboard();

    mockApi({
      user: buildUser('HR'),
      routes: {
        '/dashboard/team': {
          ...dashboard,
          pendingLeaveRequests: [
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
        },
        [`/leave/requests/${REQUEST_ID}/cancellation/approve`]: buildApproved({
          status: 'CANCELLED',
        }),
      },
    });

    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter initialEntries={['/team-operations']}>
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
