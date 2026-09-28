import type { AttendanceDay } from '@repo/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildAttendanceScore, buildUser, mockApi, requestedUrl } from '@/test/api-mock';

const ME = buildUser('EMPLOYEE');
const COLLEAGUE_ID = '55555555-5555-4555-8555-555555555555';

function day(
  date: string,
  status: AttendanceDay['attendanceStatus'],
  note: string | null = null,
): AttendanceDay {
  const recorded = status === 'ON_TIME' || status === 'BUFFER' || status === 'LATE';

  return {
    id: recorded ? `row-${date}` : `${String(status).toLowerCase()}-${date}`,
    attendanceDate: date,
    firstClockInAt: recorded ? `${date}T02:30:00.000Z` : null,
    lastClockOutAt: recorded ? `${date}T11:30:00.000Z` : null,
    attendanceStatus: status,
    totalWorkSeconds: recorded ? 9 * 3600 : 0,
    requiresReview: false,
    note,
    unauthorizedAbsence: null,
  };
}

/** A week as the server now sends it: absences and leave stated, not just the clock-ins. */
const WEEK: AttendanceDay[] = [
  day('2026-09-10', 'ON_TIME'),
  day('2026-09-09', 'LATE'),
  day('2026-09-08', 'ABSENT'),
  day('2026-09-07', 'ON_LEAVE', 'Annual Leave'),
  day('2026-09-06', 'BUFFER'),
];

function renderAt(path: string): void {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[path]}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Every attendance history request the page made, as the path it asked for. */
function historyRequests(): string[] {
  return vi
    .mocked(fetch)
    .mock.calls.map(([input]) => requestedUrl(input))
    .filter((url) => url.includes('/attendance/users/'))
    .map((url) => new URL(url, 'http://localhost').pathname.replace('/api/v1', ''));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the attendance page', () => {
  it('shows an employee their own history, with every kind of day', async () => {
    mockApi({ user: ME, routes: { [`/attendance/users/${ME.id}`]: WEEK } });
    renderAt('/attendance');

    const table = await screen.findByRole('table', { name: /attendance for you/i });

    // Absences and leave are rows too -- the point of filling the series on the server.
    // Scoped to the table: the same words name a filter option and a summary chip.
    expect(within(table).getByText('Absent')).toBeInTheDocument();
    expect(within(table).getByText('On leave')).toBeInTheDocument();
    expect(within(table).getByText('Annual Leave')).toBeInTheDocument();
    // And no way to look at anybody else.
    expect(screen.queryByRole('combobox', { name: 'Employee' })).not.toBeInTheDocument();
  });

  it('ignores an employee id an employee puts in the URL', async () => {
    // The server would refuse it too; the client simply never asks.
    mockApi({ user: ME, routes: { [`/attendance/users/${ME.id}`]: WEEK } });
    renderAt(`/attendance?employee=${COLLEAGUE_ID}`);

    await screen.findByRole('table');

    expect(historyRequests().every((path) => path.endsWith(ME.id))).toBe(true);
    expect(historyRequests().some((path) => path.includes(COLLEAGUE_ID))).toBe(false);
  });

  it('lets HR pick whose, and asks for that person', async () => {
    const hr = buildUser('HR');
    mockApi({
      user: hr,
      routes: {
        '/users': {
          items: [
            buildUser('EMPLOYEE', { id: COLLEAGUE_ID, fullName: 'Abu Sayem', firstName: 'Abu' }),
          ],
          total: 1,
          page: 1,
          pageSize: 100,
          totalPages: 1,
        },
        [`/attendance/users/${COLLEAGUE_ID}`]: WEEK,
      },
    });
    renderAt(`/attendance?employee=${COLLEAGUE_ID}`);

    await screen.findByRole('table', { name: /attendance for abu sayem/i });

    expect(screen.getByRole('combobox', { name: 'Employee' })).toHaveValue(COLLEAGUE_ID);
    expect(historyRequests().at(-1)).toBe(`/attendance/users/${COLLEAGUE_ID}`);
  });

  it('narrows the table by status without losing the counts for the whole range', async () => {
    const user = userEvent.setup();
    mockApi({ user: ME, routes: { [`/attendance/users/${ME.id}`]: WEEK } });
    renderAt('/attendance');

    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(WEEK.length + 1);

    await user.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'PRESENT');

    // Three came in: on time, late, and within grace.
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3 + 1);
    expect(screen.getByText('3 of 5 days')).toBeInTheDocument();
    // The chips still describe the whole week.
    const chips = screen.getByRole('group', { name: /filter by status/i });
    // The count sits in its own span, so the accessible name runs the two together.
    expect(within(chips).getByRole('button', { name: /^absent\s*1$/i })).toBeInTheDocument();
  });

  it('asks for both dates before requesting a custom range', async () => {
    const user = userEvent.setup();
    mockApi({ user: ME, routes: { [`/attendance/users/${ME.id}`]: WEEK } });
    renderAt('/attendance');

    await screen.findByRole('table');
    const before = historyRequests().length;

    await user.selectOptions(screen.getByRole('combobox', { name: 'Period' }), 'custom');

    expect(await screen.findByText(/choose both dates/i)).toBeInTheDocument();
    // Nothing was fetched for a half-specified window.
    expect(historyRequests()).toHaveLength(before);
  });

  /** The URL of the summary export, once one has been asked for. */
  function summaryExportCall(): string | undefined {
    return vi
      .mocked(fetch)
      .mock.calls.map(([input]) => requestedUrl(input))
      .find((url) => url.includes('/attendance/summary-export'));
  }

  function renderForHr(): ReturnType<typeof buildUser> {
    const hr = buildUser('HR');

    mockApi({
      user: hr,
      routes: {
        '/users': { items: [], total: 0, page: 1, pageSize: 100, totalPages: 1 },
        [`/attendance/users/${hr.id}`]: WEEK,
        '/attendance/summary-export': 'Date,Employee\n',
      },
    });
    renderAt('/attendance');

    return hr;
  }

  it('exports the person on screen, never the organisation', async () => {
    const user = userEvent.setup();
    const hr = renderForHr();

    await screen.findByRole('table');
    await user.click(screen.getByRole('button', { name: /^export csv$/i }));

    // For HR the endpoint exports everybody unless told whose; the button sitting under one
    // person's name must always say whose.
    expect(summaryExportCall()).toBeDefined();
    expect(new URL(summaryExportCall() ?? '', 'http://localhost').searchParams.get('userId')).toBe(
      hr.id,
    );
  });

  it('has a separate button for the whole workforce, which names nobody', async () => {
    /*
     * Deliberately a second button rather than an "everyone" entry in the employee picker:
     * that picker drives the table as well, and the table is one person's days. Sending no
     * id is what asks the endpoint for everybody.
     */
    const user = userEvent.setup();

    renderForHr();

    await screen.findByRole('table');
    await user.click(screen.getByRole('button', { name: /export everyone/i }));

    expect(summaryExportCall()).toBeDefined();
    expect(new URL(summaryExportCall() ?? '', 'http://localhost').searchParams.has('userId')).toBe(
      false,
    );
  });

  it('does not offer the workforce export to somebody who may not read it', async () => {
    // An employee sees one button, and it is scoped to them by the server regardless.
    mockApi({ user: ME, routes: { [`/attendance/users/${ME.id}`]: WEEK } });
    renderAt('/attendance');

    await screen.findByRole('table');

    expect(screen.queryByRole('button', { name: /export everyone/i })).not.toBeInTheDocument();
  });

  it('labels a gap as unconfirmed, and says why a counted absence counts', async () => {
    /*
     * A day missed with no leave asked for counts on its own; one under a leave request that
     * was refused does not -- the leave score charges that -- and the page says which.
     */
    mockApi({
      user: ME,
      routes: {
        [`/attendance/users/${ME.id}`]: [
          day('2026-09-08', 'ABSENT'),
          {
            ...day('2026-09-07', 'ABSENT'),
            unauthorizedAbsence: { source: 'NO_REQUEST', markedBy: null, note: null },
          },
        ],
      },
    });
    renderAt('/attendance');

    expect(await screen.findByText('Leave requested · not counted here')).toBeInTheDocument();
    expect(screen.getByText('Unauthorised · no leave requested')).toBeInTheDocument();
    // An employee reading their own days gets no mark button.
    expect(
      screen.queryByRole('button', { name: /Mark unauthorised absence/ }),
    ).not.toBeInTheDocument();
  });

  it('lets a manager mark one of their own reports’ days, and withdraw the mark', async () => {
    const manager = buildUser('EMPLOYEE', {
      id: '99999999-9999-4999-8999-999999999999',
      permissions: [...buildUser('EMPLOYEE').permissions, 'leave:approve:reports'],
    });
    const report = {
      id: '77777777-7777-4777-8777-777777777777',
      employeeId: 'EMP-0007',
      employeeCode: 'BLT-0007',
      firstName: 'Mukta',
      lastName: 'Rahman',
      fullName: 'Mukta Rahman',
      designation: null,
      department: null,
      avatarUrl: null,
    };

    mockApi({
      user: manager,
      routes: {
        '/users/reports': [report],
        [`/attendance/users/${report.id}`]: [
          {
            ...day('2026-09-07', 'ABSENT'),
            unauthorizedAbsence: { source: 'MANAGER', markedBy: null, note: 'No word all day.' },
          },
          day('2026-09-08', 'ABSENT'),
        ],
        [`/attendance/users/${report.id}/absences/2026-09-08`]: day('2026-09-08', 'ABSENT'),
        [`/attendance/users/${manager.id}`]: [],
      },
    });
    renderAt(`/attendance?employee=${report.id}`);

    // The picker offers the manager their reports, though they hold no workforce list.
    expect(await screen.findByRole('option', { name: 'Mukta Rahman' })).toBeInTheDocument();
    expect(await screen.findByText('No word all day.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Withdraw mark' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Mark unauthorised absence' }));

    await waitFor(() => {
      const call = vi
        .mocked(fetch)
        .mock.calls.find(
          ([url, init]) =>
            requestedUrl(url).endsWith(`/absences/2026-09-08`) && init?.method === 'PUT',
        );

      expect(call).toBeDefined();
    });
  });

  it('shows HR the marks without offering the button', async () => {
    // HR reads anybody and marks nobody: the judgement is the manager's.
    const report = {
      id: '77777777-7777-4777-8777-777777777777',
      employeeId: 'EMP-0007',
      employeeCode: 'BLT-0007',
      firstName: 'Mukta',
      lastName: 'Rahman',
      fullName: 'Mukta Rahman',
      designation: null,
      department: null,
      avatarUrl: null,
    };
    const hr = buildUser('HR');

    mockApi({
      user: hr,
      routes: {
        '/users': { items: [report], total: 1, page: 1, pageSize: 100, totalPages: 1 },
        '/users/reports': [],
        [`/attendance/users/${report.id}`]: [day('2026-09-08', 'ABSENT')],
        [`/attendance/users/${hr.id}`]: [],
      },
    });
    renderAt(`/attendance?employee=${report.id}`);

    expect(await screen.findByText('Leave requested · not counted here')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Mark unauthorised absence/ }),
    ).not.toBeInTheDocument();
  });

  it('says a gap before the score began is not counted, and offers no mark on it', async () => {
    /*
     * The score went live partway through a month. The days before it are still in the
     * history -- nothing is hidden -- but they read as history rather than as a charge, and
     * a manager is not offered a button that the server would refuse.
     */
    const manager = buildUser('EMPLOYEE', {
      id: '99999999-9999-4999-8999-999999999999',
      permissions: [...buildUser('EMPLOYEE').permissions, 'leave:approve:reports'],
    });
    const report = {
      id: '11111111-1111-4111-8111-111111111111',
      employeeId: 'EMP-0011',
      employeeCode: 'BLT-0011',
      firstName: 'Mukta',
      lastName: 'Rahman',
      fullName: 'Mukta Rahman',
      designation: null,
      department: null,
      avatarUrl: null,
    };

    mockApi({
      user: manager,
      routes: {
        '/users/reports': [report],
        '/attendance/score': buildAttendanceScore({ month: '2026-09', countedFrom: '2026-09-18' }),
        [`/attendance/users/${report.id}`]: [
          {
            ...day('2026-09-21', 'ABSENT'),
            unauthorizedAbsence: { source: 'NO_REQUEST', markedBy: null, note: null },
          },
          day('2026-09-17', 'ABSENT'),
        ],
        [`/attendance/users/${manager.id}`]: [],
      },
    });
    renderAt(`/attendance?employee=${report.id}`);

    expect(await screen.findByText('Before the score began · not counted')).toBeInTheDocument();
    expect(screen.getByText('Unauthorised · no leave requested')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Mark unauthorised absence/ }),
    ).not.toBeInTheDocument();
  });
});
