import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import {
  buildLeaveRequest,
  buildTeamDashboard,
  buildUser,
  mockApi,
  requestedUrl,
} from '@/test/api-mock';

/** The manager the fixture names, so the dialog opens with somebody who may read it. */
const MANAGER = buildUser('EMPLOYEE', {
  id: '99999999-9999-4999-8999-999999999999',
  permissions: [...buildUser('EMPLOYEE').permissions, 'leave:approve:reports'],
});

const MANAGER_SUMMARY = {
  id: MANAGER.id,
  employeeId: MANAGER.employeeId,
  employeeCode: MANAGER.employeeCode,
  firstName: MANAGER.firstName,
  lastName: MANAGER.lastName,
  fullName: MANAGER.fullName,
  designation: MANAGER.designation,
  department: MANAGER.department,
  avatarUrl: null,
};

function renderOverseen(status: 'APPROVED' | 'PENDING' = 'APPROVED'): void {
  const request = buildLeaveRequest({ manager: MANAGER_SUMMARY, status });

  mockApi({
    user: MANAGER,
    routes: {
      '/dashboard/team': { ...buildTeamDashboard(), pendingLeaveRequests: [] },
      '/leave/requests/overseen': [request],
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

/** Renders the page and opens the one request it lists. */
async function openRequest(): Promise<HTMLElement> {
  renderOverseen();

  await screen.findByRole('heading', { name: 'Leave You Oversee' });
  await userEvent.click(await screen.findByRole('button', { name: 'Manage' }));

  return screen.findByRole('dialog');
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('downloading the certificate for a leave request', () => {
  it('offers it on approved leave, and asks the server for that request’s own', async () => {
    const dialog = await openRequest();

    await userEvent.click(within(dialog).getByRole('button', { name: /download noc/i }));

    await waitFor(() => {
      expect(
        vi
          .mocked(fetch)
          .mock.calls.some(([url]) => /\/leave\/requests\/[^/]+\/noc$/.test(requestedUrl(url))),
      ).toBe(true);
    });
  });

  it('is absent while the leave is still waiting for a decision', async () => {
    /*
     * The certificate states that the company has no objection, which is only true once the
     * company has said so. Offering it on a pending request would be offering to certify a
     * decision nobody has made.
     */
    renderOverseen('PENDING');

    await screen.findByRole('heading', { name: 'Leave You Oversee' });

    expect(screen.queryByRole('button', { name: /download noc/i })).not.toBeInTheDocument();
  });

  it('says so when the server refuses, rather than failing silently', async () => {
    /*
     * A download that does nothing is indistinguishable from a download that worked and went
     * somewhere unexpected. The route is not in the mock, so the request 404s -- which is the
     * shape of every failure here as far as the button is concerned.
     */
    const dialog = await openRequest();

    await userEvent.click(within(dialog).getByRole('button', { name: /download noc/i }));

    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
  });
});
