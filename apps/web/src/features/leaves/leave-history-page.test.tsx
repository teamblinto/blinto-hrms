import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@repo/types';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildUser, LEAVE_REQUEST_POLICY_DEFAULTS, LEAVE_TYPES, mockApi } from '@/test/api-mock';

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

function request(
  id: string,
  employee: typeof MUKTA,
  status: string,
  decision: { reviewComment?: string | null; reviewedAt?: string | null } = {},
) {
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
    reviewedBy: decision.reviewComment ? { ...MUKTA, fullName: 'Nadia Karim' } : null,
    reviewedAt: decision.reviewedAt ?? null,
    reviewComment: decision.reviewComment ?? null,
    cancellation: null,
    days: [],
    ...LEAVE_REQUEST_POLICY_DEFAULTS,
  };
}

function renderHistory(
  role: 'ADMIN' | 'HR' | 'EMPLOYEE' | SessionUser = 'HR',
  items: unknown[] = [
    request('req-1', MUKTA, 'APPROVED'),
    request('req-2', ANWAR, 'REJECTED', {
      reviewComment: 'We already have two people away that week.',
      reviewedAt: '2026-08-05T09:00:00.000Z',
    }),
  ],
  path = '/leave-history',
  extraRoutes: Record<string, unknown> = {},
): void {
  mockApi({
    user: typeof role === 'string' ? buildUser(role) : role,
    routes: {
      '/leave/requests': {
        items,
        total: items.length,
        page: 1,
        pageSize: 20,
        totalPages: 1,
      },
      '/users': { items: [MUKTA, ANWAR], total: 2, page: 1, pageSize: 100, totalPages: 1 },
      '/leave/requests/req-1/approve': request('req-1', MUKTA, 'APPROVED'),
      '/leave/requests/req-1/reject': request('req-1', MUKTA, 'REJECTED'),
      '/leave/requests/req-2': request('req-2', ANWAR, 'CANCELLED'),
      ...extraRoutes,
    },
  });

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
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

/** An ISO instant a whole number of days before now, for the day sections. */
function daysBefore(days: number): string {
  const when = new Date();
  when.setDate(when.getDate() - days);
  when.setHours(9, 0, 0, 0);

  return when.toISOString();
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the cards above the history', () => {
  const SUMMARY = {
    total: 12,
    byOutcome: {
      PENDING: 3,
      AUTO_APPROVED: 4,
      APPROVED: 2,
      REJECTED: 1,
      CANCELLED: 1,
      WITHDRAWN: 1,
    },
  };

  it('counts every outcome, including the two a status cannot tell apart', async () => {
    /*
     * "Auto approved" and "Approved by HR" are both `APPROVED` in the database, and
     * "Withdrawn" and "Cancelled" are both `CANCELLED` -- but they are four different things
     * to somebody reading a history, so they are four different cards.
     */
    renderHistory('HR', undefined, '/leave-history', { '/leave/requests/summary': SUMMARY });

    const cards = await screen.findByRole('group', { name: /what became of the request/i });

    // Awaited: the cards are drawn before the counts arrive, showing a dash until they do.
    await waitFor(() => {
      expect(within(cards).getByRole('button', { name: /auto approved/i })).toHaveTextContent('4');
    });
    expect(within(cards).getByRole('button', { name: /approved by hr/i })).toHaveTextContent('2');
    expect(within(cards).getByRole('button', { name: /withdrawn/i })).toHaveTextContent('1');
    expect(within(cards).getByRole('button', { name: /^12All/ })).toBeInTheDocument();
  });

  it('narrows the table to the card that was pressed, and back again', async () => {
    const user = userEvent.setup();
    renderHistory('HR', undefined, '/leave-history', { '/leave/requests/summary': SUMMARY });

    const cards = await screen.findByRole('group', { name: /what became of the request/i });
    const pending = within(cards).getByRole('button', { name: /pending/i });

    await user.click(pending);

    await waitFor(() => {
      expect(leaveRequestUrls().at(-1)).toMatch(/outcome=PENDING/);
    });
    expect(pending).toHaveAttribute('aria-pressed', 'true');

    // Pressing it again is the way back: the row of cards is its own "show everything".
    await user.click(pending);

    await waitFor(() => {
      expect(leaveRequestUrls().at(-1)).not.toMatch(/outcome=/);
    });
  });

  it('counts under the other filters but not under the chosen card', async () => {
    /*
     * A card is counted as though it were the one pressed, so the row never collapses to a
     * single non-zero number that says nothing about where to go next. The summary request
     * therefore carries every filter except the outcome.
     */
    const user = userEvent.setup();
    renderHistory('HR', undefined, '/leave-history', { '/leave/requests/summary': SUMMARY });

    const cards = await screen.findByRole('group', { name: /what became of the request/i });

    await user.click(within(cards).getByRole('button', { name: /rejected/i }));

    await waitFor(() => {
      expect(leaveRequestUrls().at(-1)).toMatch(/outcome=REJECTED/);
    });

    const summaryUrls = leaveRequestUrls().filter((url) => url.includes('/requests/summary'));

    expect(summaryUrls).not.toHaveLength(0);
    expect(summaryUrls.every((url) => !url.includes('outcome='))).toBe(true);
  });
});

describe('exporting the history', () => {
  /** Every URL the client asked for that hit the CSV export. */
  function exportUrls(): string[] {
    return leaveRequestUrls().filter((url) => url.includes('/requests/export'));
  }

  it('gives each day a button that exports that day, and nothing either side of it', async () => {
    /*
     * The window is on when the request was filed, which is what the sections are grouped
     * by -- so the file holds the whole day rather than the rows that happened to fit on
     * this page. Today has no far end, so anything filed while the file is being built is
     * still in it.
     */
    const user = userEvent.setup();
    renderHistory('HR', [
      { ...request('req-1', MUKTA, 'APPROVED'), appliedAt: daysBefore(0) },
      { ...request('req-2', ANWAR, 'PENDING'), appliedAt: daysBefore(1) },
    ]);

    await user.click(
      await screen.findByRole('button', { name: /export leave filed today as csv/i }),
    );

    await waitFor(() => {
      expect(exportUrls()).not.toHaveLength(0);
    });

    const today = new Date();

    today.setHours(0, 0, 0, 0);

    const asked = exportUrls().at(-1) ?? '';

    expect(asked).toContain(`filedFrom=${encodeURIComponent(today.toISOString())}`);
    expect(asked).not.toContain('filedTo=');
  });

  it('exports the whole filtered history from the card above, chosen outcome and all', async () => {
    /*
     * The other half of the same promise: a file that does not match what the reader was
     * looking at when they pressed the button is worse than no file. Pressing a card narrows
     * the whole history, so the whole-history export has to carry it.
     */
    const user = userEvent.setup();
    renderHistory('HR', undefined, '/leave-history', {
      '/leave/requests/summary': {
        total: 2,
        byOutcome: {
          PENDING: 1,
          AUTO_APPROVED: 0,
          APPROVED: 1,
          REJECTED: 0,
          CANCELLED: 0,
          WITHDRAWN: 0,
        },
      },
    });

    const cards = await screen.findByRole('group', { name: /what became of the request/i });

    await user.click(within(cards).getByRole('button', { name: /pending/i }));
    await user.click(screen.getByRole('button', { name: /export these leave requests as csv/i }));

    await waitFor(() => {
      expect(exportUrls()).not.toHaveLength(0);
    });

    const asked = exportUrls().at(-1) ?? '';

    expect(asked).toContain('outcome=PENDING');
    // The whole history across every day, so no window on when anything was filed.
    expect(asked).not.toContain('filedFrom=');
  });
});

describe('the history by the day each request was filed', () => {
  it('puts today, yesterday and two days ago under headings of their own', async () => {
    /*
     * The list is already ordered newest-filed-first, so the sections fall out of the order
     * the rows are in. A day nothing was filed on gets no heading rather than an empty one --
     * here, nothing was filed yesterday.
     */
    renderHistory('HR', [
      { ...request('req-1', MUKTA, 'APPROVED'), appliedAt: daysBefore(0) },
      { ...request('req-2', ANWAR, 'PENDING'), appliedAt: daysBefore(2) },
      { ...request('req-3', MUKTA, 'REJECTED'), appliedAt: daysBefore(30) },
    ]);

    expect(await screen.findByRole('heading', { name: /^Today/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^2 days ago/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^Earlier/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Yesterday/ })).not.toBeInTheDocument();
  });

  it('keeps each day’s requests under its own heading', async () => {
    renderHistory('HR', [
      { ...request('req-1', MUKTA, 'APPROVED'), appliedAt: daysBefore(0) },
      { ...request('req-2', ANWAR, 'PENDING'), appliedAt: daysBefore(1) },
    ]);

    expect(await screen.findByRole('table', { name: 'Leave filed today' })).toBeInTheDocument();

    const yesterday = screen.getByRole('table', { name: 'Leave filed yesterday' });

    expect(within(yesterday).getByRole('cell', { name: 'Anwar Hossain' })).toBeInTheDocument();
    expect(within(yesterday).queryByRole('cell', { name: 'Mukta Rahman' })).not.toBeInTheDocument();
  });
});

describe('the organisation’s leave history', () => {
  it('shows everybody’s leave, named', async () => {
    // The counterpart to My Leaves, which is scoped to the signed-in person. This one is
    // deliberately not, so the employee column is what makes it readable at all.
    renderHistory();

    expect(await screen.findByRole('heading', { name: /employee leaves/i })).toBeInTheDocument();
    // Awaited by cell: the name is also an option in the employee filter, so an unscoped
    // text query would match the dropdown and pass without a table at all.
    expect(await screen.findByRole('cell', { name: 'Mukta Rahman' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Anwar Hossain' })).toBeInTheDocument();
  });

  it('asks for everybody else’s requests, never the reader’s own', async () => {
    /*
     * Two pages, two questions. This one is "what did the people I oversee ask for", and the
     * reader's own requests -- which they file and follow on My Leaves -- would only be
     * noise in it. The server does the leaving-out; the page asks for it.
     */
    renderHistory();

    await screen.findByRole('cell', { name: 'Mukta Rahman' });

    expect(leaveRequestUrls().at(-1)).toMatch(/others=true/);
  });

  it('opens on the request the address names, and drops it from the address when closed', async () => {
    // How a notification lands on the thing it was about rather than on page one.
    const user = userEvent.setup();
    renderHistory('HR', undefined, '/leave-history?request=req-2');

    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByText('Anwar Hossain')).toBeInTheDocument();

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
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

    await screen.findByRole('heading', { name: /employee leaves/i });
    // The roster arrives after the first paint, so the option has to be waited for.
    await screen.findByRole('option', { name: 'Mukta Rahman' });
    await user.selectOptions(screen.getByLabelText(/employee/i), MUKTA.id);

    expect(leaveRequestUrls().some((url) => url.includes(`userId=${MUKTA.id}`))).toBe(true);
  });

  it('sends the date window as a range the leave has to touch', async () => {
    const user = userEvent.setup();
    renderHistory();

    await screen.findByRole('heading', { name: /employee leaves/i });
    await user.type(screen.getByLabelText(/^from$/i), '2026-09-01');

    expect(leaveRequestUrls().some((url) => url.includes('from=2026-09-01'))).toBe(true);
  });

  it('opens the same detail dialog a row is about', async () => {
    /*
     * The same dialog My Leaves opens, deliberately.
     *
     * A leave request has one detail view; a second one written for HR would be the same
     * fields drifting apart. What differs is the reader, and the dialog works that out for
     * itself -- so it names the employee here, where it is somebody else's request, and does
     * not on the screen where every row is your own.
     */
    const user = userEvent.setup();
    renderHistory();

    await screen.findByRole('cell', { name: 'Mukta Rahman' });
    await user.click(screen.getByRole('button', { name: /view mukta rahman's annual leave/i }));

    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByText('Mukta Rahman')).toBeInTheDocument();
    // `en-US` long dates, which is what the rest of the product writes: "August 28, 2026".
    expect(within(dialog).getByText(/august 28, 2026/i)).toBeInTheDocument();
    expect(within(dialog).getByText('Family')).toBeInTheDocument();
    // Nothing to edit: it is not this reader's request, and it has already been decided.
    expect(within(dialog).queryByRole('button', { name: /save changes/i })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /withdraw/i })).not.toBeInTheDocument();
  });

  it('shows the reviewer’s note on a declined request', async () => {
    // The same note the requester now sees. HR reading their own history should not have to
    // guess why a colleague refused something either.
    const user = userEvent.setup();
    renderHistory();

    await screen.findByRole('cell', { name: 'Anwar Hossain' });
    await user.click(screen.getByRole('button', { name: /view anwar hossain's annual leave/i }));

    const dialog = await screen.findByRole('dialog');

    expect(
      within(dialog).getByText('We already have two people away that week.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/nadia karim/i)).toBeInTheDocument();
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

/** A manager: an employee somebody reports to. */
const MANAGER = buildUser('EMPLOYEE', {
  id: '99999999-9999-4999-8999-999999999999',
  fullName: 'Farhana Karim',
  permissions: [...buildUser('EMPLOYEE').permissions, 'leave:approve:reports'],
});

const MANAGER_SUMMARY = {
  ...MUKTA,
  id: MANAGER.id,
  fullName: MANAGER.fullName,
};

describe('a manager’s view of their reports’ leave', () => {
  it('opens to a manager, described as their reports’ leave, with a name search', async () => {
    /*
     * The page a manager did not have. A request that approved itself never passed through
     * their queue, so without this the only trace of it was a bell notification -- and "who
     * has taken leave, why, and when" is the question a manager is asked.
     */
    renderHistory(MANAGER);

    expect(await screen.findByRole('heading', { name: 'Employee Leaves' })).toBeInTheDocument();
    expect(screen.getByText(/people who report to you/)).toBeInTheDocument();
    expect(screen.getByLabelText('Search by name')).toBeInTheDocument();
    // The workforce dropdown needs `user:list`, which a manager does not hold.
    expect(screen.queryByLabelText('Employee')).not.toBeInTheDocument();
  });

  it('sends the name search to the server', async () => {
    renderHistory(MANAGER);

    await screen.findByText('Mukta Rahman');
    await userEvent.type(screen.getByLabelText('Search by name'), 'muk');

    const last = leaveRequestUrls().at(-1) ?? '';

    expect(new URL(last, 'http://localhost').searchParams.get('search')).toBe('muk');
  });

  it('shows the manager a pending request as news, with nothing to press', async () => {
    /*
     * The manager is told about everything their reports file -- that is what this page is
     * for -- and decides none of it. Offering them a button the server would refuse is worse
     * than offering none.
     */
    renderHistory(MANAGER, [{ ...request('req-1', MUKTA, 'PENDING'), manager: MANAGER_SUMMARY }]);

    await userEvent.click(
      await screen.findByRole('button', { name: "View Mukta Rahman's Annual Leave request" }),
    );

    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByText(/Waiting on HR to decide/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Decline' })).not.toBeInTheDocument();
  });

  it('lets HR decide a managed employee’s request from the row', async () => {
    // The decision is one desk's, whoever the employee reports to.
    renderHistory('HR', [{ ...request('req-1', MUKTA, 'PENDING'), manager: MANAGER_SUMMARY }]);

    await userEvent.click(
      await screen.findByRole('button', { name: "View Mukta Rahman's Annual Leave request" }),
    );

    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByText('Waiting on your decision.')).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    expect(leaveRequestUrls().some((url) => url.endsWith('/leave/requests/req-1/approve'))).toBe(
      true,
    );
  });
});
