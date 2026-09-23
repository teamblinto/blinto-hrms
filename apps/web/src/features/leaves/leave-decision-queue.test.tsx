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
  LEAVE_REQUEST_POLICY_DEFAULTS,
  LEAVE_TYPES,
  mockApi,
  requestedUrl,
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

/** A line manager: somebody reports to them, and that is all it gets them here. */
const MANAGER = buildUser('EMPLOYEE', {
  id: '77777777-7777-4777-8777-777777777777',
  permissions: [...buildUser('EMPLOYEE').permissions, 'leave:approve:reports'],
});

function renderEmployeeLeaves(
  user = buildUser('HR'),
  pending: LeaveRequest[] = [buildPending()],
): void {
  mockApi({
    user,
    routes: {
      '/leave/requests/pending': pending,
      '/leave/requests': { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 },
      '/users': { items: [], total: 0, page: 1, pageSize: 100, totalPages: 1 },
      [`/leave/requests/${REQUEST_ID}/approve`]: buildPending({ status: 'APPROVED' }),
      [`/leave/requests/${REQUEST_ID}/reject`]: buildPending({ status: 'REJECTED' }),
      [`/leave/requests/${REQUEST_ID}/cancellation/approve`]: buildPending({ status: 'CANCELLED' }),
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
}

/** The request a decision sent, once it has been sent. */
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

describe('the decisions waiting on HR', () => {
  it('shows who is asking, for what, and for how long, above the history', async () => {
    renderEmployeeLeaves();

    expect(await screen.findByText('Nusrat Jahan')).toBeInTheDocument();
    expect(screen.getByText('Family trip')).toBeInTheDocument();
    // The leave type is also an option in the filter below, so it is read from the row.
    expect(screen.getByText('2 days')).toBeInTheDocument();
  });

  it('approves with one click and sends no note', async () => {
    /*
     * Approving says yes and nothing else. A comment field on it would be asking somebody to
     * justify agreeing, and the employee has nothing to read there beyond the decision.
     */
    renderEmployeeLeaves();

    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));

    await expect(sentTo(`/leave/requests/${REQUEST_ID}/approve`)).resolves.toEqual({});
  });

  it('asks for a reason before it will decline, because the API requires one', async () => {
    /*
     * A rejection with no reason is refused by the server, so sending one and surfacing the
     * error would be a round trip to learn what the form already knows -- and being told no
     * without a reason is not an answer. The dialog collects it first.
     */
    renderEmployeeLeaves();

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
    renderEmployeeLeaves(buildUser('HR'), [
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

  it('is absent entirely when nothing is waiting, leaving the history in its place', async () => {
    // A panel saying it has nothing to say is a screenful between the reader and the filters.
    renderEmployeeLeaves(buildUser('HR'), []);

    expect(await screen.findByRole('heading', { name: 'Employee Leaves' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('is not offered to a line manager, who reads the page and decides nothing', async () => {
    /*
     * The change this whole rewrite is about. A manager is told about every request their
     * reports file and answers the handover once leave is granted; the decision is one desk's,
     * and a button that the server would refuse is worse than no button at all.
     */
    renderEmployeeLeaves(MANAGER, []);

    expect(await screen.findByRole('heading', { name: 'Employee Leaves' })).toBeInTheDocument();
    expect(
      vi.mocked(fetch).mock.calls.some(([url]) => requestedUrl(url).endsWith('/requests/pending')),
    ).toBe(false);
  });
});
