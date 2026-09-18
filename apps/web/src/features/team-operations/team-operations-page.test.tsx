import type { LeaveRequest } from '@repo/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import {
  buildTeamDashboard,
  buildUser,
  LEAVE_TYPES,
  mockApi,
  requestedUrl,
  LEAVE_REQUEST_POLICY_DEFAULTS,
} from '@/test/api-mock';

const REQUEST_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

function buildPending(overrides: Partial<LeaveRequest> = {}): LeaveRequest {
  return {
    id: REQUEST_ID,
    employee: {
      id: '99999999-9999-4999-8999-999999999999',
      employeeId: 'BL-11',
      employeeCode: 'BLT-0011',
      firstName: 'Nusrat',
      lastName: 'Jahan',
      fullName: 'Nusrat Jahan',
      designation: 'Backend Developer',
      department: 'Engineering',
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
    status: 'PENDING',
    appliedAt: '2026-09-01T04:00:00.000Z',
    reviewedBy: null,
    reviewedAt: null,
    reviewComment: null,
    cancellation: null,
    days: [],
    ...LEAVE_REQUEST_POLICY_DEFAULTS,
    ...overrides,
  };
}

function renderQueue(user = buildUser('HR'), pending: LeaveRequest[] = [buildPending()]): void {
  const dashboard = buildTeamDashboard();

  mockApi({
    user,
    routes: {
      '/dashboard/team': { ...dashboard, pendingLeaveRequests: pending },
      [`/leave/requests/${REQUEST_ID}/approve`]: buildPending({ status: 'APPROVED' }),
      [`/leave/requests/${REQUEST_ID}/reject`]: buildPending({ status: 'REJECTED' }),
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
}

/** The request the queue sent, once it has been sent. */
async function sentTo(suffix: string): Promise<Record<string, unknown>> {
  return waitFor(() => {
    const call = vi
      .mocked(fetch)
      .mock.calls.find(
        ([url, init]) => requestedUrl(url).endsWith(suffix) && init?.method === 'POST',
      );

    expect(call).toBeDefined();

    const body = call?.[1]?.body;

    return JSON.parse(typeof body === 'string' ? body : '{}') as Record<string, unknown>;
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the approval queue', () => {
  it('shows who is asking, for what, and for how long', async () => {
    renderQueue();

    expect(await screen.findByText('Nusrat Jahan')).toBeInTheDocument();
    expect(screen.getByText('Annual Leave')).toBeInTheDocument();
    expect(screen.getByText('Family trip')).toBeInTheDocument();
  });

  it('approves through the approve endpoint', async () => {
    renderQueue();

    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));

    await expect(sentTo(`/leave/requests/${REQUEST_ID}/approve`)).resolves.toBeDefined();
  });

  it('asks for a reason before it will decline, because the API requires one', async () => {
    /*
     * A rejection with no reason is refused by the server, so sending one and surfacing the
     * error would be a round trip to learn what the form already knows. The dialog collects
     * it first.
     */
    renderQueue();

    await userEvent.click(await screen.findByRole('button', { name: 'Decline' }));

    const dialog = await screen.findByRole('dialog');

    await userEvent.type(within(dialog).getByRole('textbox'), 'Cover is already thin that week.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Yes' }));

    const body = await sentTo(`/leave/requests/${REQUEST_ID}/reject`);

    expect(body.comment).toBe('Cover is already thin that week.');
  });

  it('names the buttons for what they do over a cancellation', async () => {
    /*
     * One queue holds both kinds. "Approve" above a cancellation request reads as approving
     * the leave -- the opposite of its effect -- so the wording changes with the row.
     */
    renderQueue(buildUser('HR'), [
      buildPending({
        // The status the server derives while a cancellation is outstanding. The row is
        // still APPROVED underneath -- the leave is still spent and the person still away --
        // and this is what every client reads to tell the two kinds of queue item apart.
        status: 'CANCELLATION_REQUESTED',
        cancellation: {
          requestedAt: '2026-09-05T04:00:00.000Z',
          reason: 'Trip called off.',
          outcome: 'PENDING',
          reviewedBy: null,
          reviewedAt: null,
          comment: null,
        },
      }),
    ]);

    expect(await screen.findByRole('button', { name: 'Cancel leave' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep leave' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('says so plainly when there is nothing to decide', async () => {
    // Unlike the dashboard panel, this screen keeps its empty state: somebody who navigated
    // here has asked the question and deserves an answer.
    renderQueue(buildUser('HR'), []);

    expect(await screen.findByText(/nothing waiting on you/i)).toBeInTheDocument();
  });
});

describe('who reaches the queue', () => {
  it('turns an ordinary employee away', async () => {
    mockApi({ user: buildUser('EMPLOYEE') });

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

    // Bounced to the dashboard rather than shown an empty queue.
    expect(await screen.findByRole('heading', { name: /today’s status/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /team operations/i })).not.toBeInTheDocument();
  });
});
