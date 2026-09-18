import type { LeaveRequest, SessionUser } from '@repo/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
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

/**
 * Deliberately nobody who appears in another fixture on this page.
 *
 * The late-arrivals card carries its own person, and reusing that name would let this test
 * pass while the panel rendered nothing at all.
 */
const APPLICANT = buildUser('EMPLOYEE', {
  id: '88888888-8888-4888-8888-888888888888',
  firstName: 'Nusrat',
  lastName: 'Jahan',
  fullName: 'Nusrat Jahan',
});

function buildPending(): LeaveRequest {
  return {
    id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    employee: {
      id: APPLICANT.id,
      employeeId: APPLICANT.employeeId,
      employeeCode: APPLICANT.employeeCode,
      firstName: APPLICANT.firstName,
      lastName: APPLICANT.lastName,
      fullName: APPLICANT.fullName,
      designation: APPLICANT.designation,
      department: APPLICANT.department,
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
  };
}

function renderDashboard(user: SessionUser, pending: LeaveRequest[]): void {
  const dashboard = buildTeamDashboard();

  mockApi({
    user,
    routes: {
      '/dashboard/team': {
        ...dashboard,
        pendingLeaveRequests: pending,
        metrics: { ...dashboard.metrics, pendingLeaves: pending.length },
      },
    },
  });

  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/dashboard']}>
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

describe('the leave applications panel', () => {
  it('is not on the dashboard at all when nothing is waiting', async () => {
    /*
     * An empty panel on a dashboard is a standing announcement that there is nothing to
     * announce. It costs a screenful above the fold every day to say what its own absence
     * says for free.
     */
    renderDashboard(buildUser('HR'), []);

    // Waited for through something that does render, so the assertion is not just early.
    expect(await screen.findByText(/quick actions/i)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /leave applications/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/nothing waiting on you/i)).not.toBeInTheDocument();
  });

  it('appears the moment there is something to decide', async () => {
    renderDashboard(buildUser('HR'), [buildPending()]);

    expect(await screen.findByRole('heading', { name: /leave applications/i })).toBeInTheDocument();
    expect(screen.getByText('Nusrat Jahan')).toBeInTheDocument();
    expect(screen.getByText('1 waiting')).toBeInTheDocument();
  });

  it('shows a manager their own queue, not just Team Operations', async () => {
    /*
     * The panel used to be gated on `leave:approve`, which a manager does not hold: they
     * would get Team Operations in the sidebar and an empty dashboard -- one queue in two
     * places disagreeing about whether it exists.
     */
    const manager = buildUser('EMPLOYEE', {
      permissions: [...buildUser('EMPLOYEE').permissions, 'leave:approve:reports'],
    });

    renderDashboard(manager, [buildPending()]);

    expect(await screen.findByRole('heading', { name: /leave applications/i })).toBeInTheDocument();
  });

  it('keeps the panel away from somebody who decides nothing', async () => {
    renderDashboard(buildUser('EMPLOYEE'), [buildPending()]);

    expect(await screen.findByText(/quick actions/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { name: /leave applications/i }),
      ).not.toBeInTheDocument();
    });
  });
});
