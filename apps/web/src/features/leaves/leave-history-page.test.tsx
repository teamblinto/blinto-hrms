import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildUser, LEAVE_TYPES, mockApi } from '@/test/api-mock';

const MUKTA = {
  id: '66666666-6666-4666-8666-666666666666',
  employeeId: 'EMP-0004',
  employeeCode: 'BLT-0004',
  firstName: 'Mukta',
  lastName: 'Rahman',
  fullName: 'Mukta Rahman',
  designation: 'QA Engineer',
  department: 'Engineering',
  avatarUrl: null,
};

const ANWAR = { ...MUKTA, id: '77777777-7777-4777-8777-777777777777', fullName: 'Anwar Hossain' };

function request(id: string, employee: typeof MUKTA, status: string) {
  return {
    id,
    employee,
    leaveTypeId: LEAVE_TYPES[0]!.id,
    leaveTypeName: 'Annual Leave',
    color: '#0048b5',
    leaveYear: 2026,
    startDate: '2026-08-28',
    endDate: '2026-09-03',
    requestedDays: 5,
    urgency: 'REGULAR',
    reason: 'Family',
    status,
    appliedAt: '2026-08-01T00:00:00.000Z',
    reviewedBy: null,
    reviewedAt: null,
    reviewComment: null,
    days: [],
  };
}

function renderHistory(role: 'ADMIN' | 'HR' | 'EMPLOYEE' = 'HR'): void {
  mockApi({
    user: buildUser(role),
    routes: {
      '/leave/requests': {
        items: [request('req-1', MUKTA, 'APPROVED'), request('req-2', ANWAR, 'REJECTED')],
        total: 2,
        page: 1,
        pageSize: 20,
        totalPages: 1,
      },
      '/users': { items: [MUKTA, ANWAR], total: 2, page: 1, pageSize: 100, totalPages: 1 },
    },
  });

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/leave-history']}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Every URL the client asked for that hit the leave list. */
function leaveRequestUrls(): string[] {
  return vi
    .mocked(globalThis.fetch)
    .mock.calls.map(([input]) => {
      if (input instanceof URL) return input.href;

      return typeof input === 'string' ? input : input.url;
    })
    .filter((url) => url.includes('/leave/requests'));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the organisation’s leave history', () => {
  it('shows everybody’s leave, named', async () => {
    // The counterpart to My Leaves, which is scoped to the signed-in person. This one is
    // deliberately not, so the employee column is what makes it readable at all.
    renderHistory();

    expect(await screen.findByRole('heading', { name: /leave history/i })).toBeInTheDocument();
    // Awaited by cell: the name is also an option in the employee filter, so an unscoped
    // text query would match the dropdown and pass without a table at all.
    expect(await screen.findByRole('cell', { name: 'Mukta Rahman' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Anwar Hossain' })).toBeInTheDocument();
  });

  it('asks the server to narrow, rather than filtering the page it already has', async () => {
    /*
     * The distinction that decides whether the filters are correct past the first page.
     *
     * Filtering twenty fetched rows in the browser looks identical on a small dataset and is
     * wrong the moment there are more: page two would be drawn from rows the filter never
     * saw. So the assertion is that the choice reaches the query string.
     */
    const user = userEvent.setup();
    renderHistory();

    await screen.findByRole('heading', { name: /leave history/i });
    // The roster arrives after the first paint, so the option has to be waited for.
    await screen.findByRole('option', { name: 'Mukta Rahman' });
    await user.selectOptions(screen.getByLabelText(/employee/i), MUKTA.id);

    expect(leaveRequestUrls().some((url) => url.includes(`userId=${MUKTA.id}`))).toBe(true);
  });

  it('sends the date window as a range the leave has to touch', async () => {
    const user = userEvent.setup();
    renderHistory();

    await screen.findByRole('heading', { name: /leave history/i });
    await user.type(screen.getByLabelText(/^from$/i), '2026-09-01');

    expect(leaveRequestUrls().some((url) => url.includes('from=2026-09-01'))).toBe(true);
  });

  it('is out of reach for an employee', async () => {
    // The server refuses to widen the result for somebody without `leave:read:any`, so this
    // is the second half of the same rule rather than the only one: a screen headed with the
    // whole organisation's leave should not be reachable by somebody who would see one row.
    renderHistory('EMPLOYEE');

    expect(await screen.findByRole('heading', { name: /today’s status/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /leave history/i })).not.toBeInTheDocument();
  });
});
