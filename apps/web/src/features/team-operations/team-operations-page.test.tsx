import type { LeaveRequest } from '@repo/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import {
  buildTeamDashboard,
  buildUser,
  LEAVE_TYPES,
  mockApi,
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the decision queue that used to live here', () => {
  it('is gone: the manager keeps the handover and nothing that decides', async () => {
    /*
     * The decision moved to HR, and with it the queue -- to Employee Leaves, which carries
     * the history it becomes. What is left on this page is the one leave question only the
     * person responsible for the work can answer.
     */
    renderQueue(buildUser('HR'), [buildPending()]);

    expect(await screen.findByRole('heading', { name: /team operations/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Leave Requests' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Decline' })).not.toBeInTheDocument();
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
