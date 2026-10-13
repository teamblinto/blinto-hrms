import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import {
  buildAttendanceCurve,
  buildAttendanceReport,
  buildUser,
  mockApi,
  requestedUrl,
} from '@/test/api-mock';

import { describeDay, inUnit, percentOf, valueLabel } from './curve-meta';

function renderAt(
  path: string,
  role: 'ADMIN' | 'HR' | 'EMPLOYEE',
  routes: Record<string, unknown> = {},
): ReturnType<typeof userEvent.setup> {
  mockApi({ user: buildUser(role), routes });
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

  return userEvent.setup();
}

/** The query string of every request to a path. */
function requestsTo(path: string): URLSearchParams[] {
  return vi
    .mocked(fetch)
    .mock.calls.map(([url]) => new URL(requestedUrl(url), 'http://localhost'))
    .filter((url) => url.pathname === `/api/v1${path}`)
    .map((url) => url.searchParams);
}

async function curveCard(): Promise<HTMLElement> {
  const heading = await screen.findByRole('heading', { name: 'Attendance curve' });

  return heading.closest<HTMLElement>('section')!;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the attendance curve on the dashboard', () => {
  it('comes before the score cards, as bars for this month', async () => {
    renderAt('/dashboard', 'EMPLOYEE');

    const card = await curveCard();
    const score = await screen.findByRole('heading', { name: /attendance score/i });

    // Before the scores in reading order, which is the order a phone stacks them.
    expect(card.compareDocumentPosition(score) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(card).getByRole('radio', { name: 'Bar' })).toBeChecked();
    expect(within(card).getByRole('combobox', { name: 'Period' })).toHaveValue('THIS_MONTH');
    expect(requestsTo('/attendance/curve/me')[0]?.get('period')).toBe('THIS_MONTH');
  });

  it('totals the period in the legend, in days or as a share', async () => {
    const user = renderAt('/dashboard', 'EMPLOYEE');
    const card = await curveCard();
    const legend = await within(card).findByRole('list', { name: 'Totals for the period' });

    expect(within(legend).getByText('On time').parentElement).toHaveTextContent('On time3');

    await user.click(within(card).getByRole('radio', { name: '%' }));

    // Three of six counted days.
    expect(within(legend).getByText('On time').parentElement).toHaveTextContent('On time50%');
  });

  it('asks for a longer period, and offers the wave for this month only', async () => {
    const user = renderAt('/dashboard', 'EMPLOYEE');
    const card = await curveCard();

    await user.click(within(card).getByRole('radio', { name: 'Wave' }));
    expect(within(card).getByRole('radio', { name: 'Wave' })).toBeChecked();

    await user.selectOptions(
      within(card).getByRole('combobox', { name: 'Period' }),
      'LAST_6_MONTHS',
    );

    await waitFor(() => {
      expect(
        requestsTo('/attendance/curve/me').some((query) => query.get('period') === 'LAST_6_MONTHS'),
      ).toBe(true);
    });
    expect(within(card).getByRole('radio', { name: 'Wave' })).toBeDisabled();
    // Back to bars rather than to an empty chart.
    expect(within(card).getByRole('radio', { name: 'Bar' })).toBeChecked();
  });

  it('draws each day of the wave, and says what a tapped day was', async () => {
    const user = renderAt('/dashboard', 'EMPLOYEE');
    const card = await curveCard();

    await user.click(within(card).getByRole('radio', { name: 'Wave' }));

    const late = await within(card).findByRole('button', { name: /Mon, Oct 5 · Late/ });
    expect(
      within(card).getByRole('button', { name: /Sat, Oct 3 · Not a working day/ }),
    ).toBeInTheDocument();
    expect(
      within(card).getByRole('button', { name: /Wed, Oct 7 · On leave · Casual Leave/ }),
    ).toBeInTheDocument();

    await user.click(late);

    expect(within(card).getByText(/^Mon, Oct 5 · Late · in at/)).toBeInTheDocument();
  });

  it('shows the same numbers as a table', async () => {
    const user = renderAt('/dashboard', 'EMPLOYEE');
    const card = await curveCard();

    await user.click(await within(card).findByRole('button', { name: 'Show as table' }));

    const table = within(card).getByRole('table', { name: 'Attendance by period' });
    const rows = within(table).getAllByRole('row');
    // Header, then the two weeks.
    expect(rows).toHaveLength(3);
    expect(rows[2]).toHaveTextContent('Oct 51111');
  });
});

describe('the Attendance Reports page', () => {
  it('is in the sidebar for HR, and not for an employee', async () => {
    renderAt('/dashboard', 'HR');
    expect(await screen.findByRole('link', { name: 'Attendance Reports' })).toBeInTheDocument();
  });

  it('is not in the sidebar for an employee', async () => {
    renderAt('/dashboard', 'EMPLOYEE');
    await curveCard();
    expect(screen.queryByRole('link', { name: 'Attendance Reports' })).not.toBeInTheDocument();
  });

  it('opens on the company overview, departments and people', async () => {
    renderAt('/attendance-reports', 'HR');

    expect(await screen.findByRole('heading', { name: 'Attendance Reports' })).toBeInTheDocument();
    // 10 on time out of 15 days expected at work.
    expect((await screen.findByText('On-time rate')).nextElementSibling).toHaveTextContent('67%');
    expect(
      screen.getByRole('img', { name: /Engineering: On time 44.4%, Late 44.4%/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Attendance by employee' })).toBeInTheDocument();
  });

  it('sorts the people, and finds the most late in one click', async () => {
    const user = renderAt('/attendance-reports', 'HR');
    const table = await screen.findByRole('table', { name: 'Attendance by employee' });

    await user.click(within(table).getByRole('button', { name: 'Late' }));
    let rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('Mukta Rahman');

    await user.click(screen.getByRole('radio', { name: 'Top 5 late' }));
    rows = within(table).getAllByRole('row').slice(1);
    // Imran was never late, so he is not on the list.
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('Mukta Rahman');
  });

  it('compares departments by their share of late days', async () => {
    const user = renderAt('/attendance-reports', 'HR');
    await user.click(await screen.findByRole('radio', { name: 'Most late' }));

    const bars = screen.getAllByRole('img', { name: /: On time/ });
    expect(bars[0]).toHaveAccessibleName(/^Engineering/);
  });

  it("opens a person's curve, wave included, from their name", async () => {
    const report = buildAttendanceReport();
    const mukta = report.employees[1]!.employee;
    const user = renderAt('/attendance-reports', 'HR', {
      [`/attendance/curve/users/${mukta.id}`]: buildAttendanceCurve({ employee: mukta }),
    });

    await user.click(await screen.findByRole('button', { name: /Mukta Rahman/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Mukta Rahman' });
    await user.click(within(dialog).getByRole('radio', { name: 'Wave' }));
    expect(
      await within(dialog).findByRole('button', { name: /Mon, Oct 5 · Late/ }),
    ).toBeInTheDocument();
    expect(requestsTo(`/attendance/curve/users/${mukta.id}`)).not.toHaveLength(0);
  });

  it('filters by department and exports what is shown', async () => {
    const user = renderAt('/attendance-reports', 'HR', {
      '/configuration/departments': [
        { id: '33333333-3333-4333-8333-333333333333', name: 'Design' },
      ],
      '/attendance/reports/export': 'csv',
    });
    await screen.findByRole('option', { name: 'Design' });
    const createObjectURL = vi.fn(() => 'blob:report');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));

    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Department' }),
      '33333333-3333-4333-8333-333333333333',
    );
    await waitFor(() => {
      expect(
        requestsTo('/attendance/reports').some(
          (query) => query.get('departmentId') === '33333333-3333-4333-8333-333333333333',
        ),
      ).toBe(true);
    });

    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    await waitFor(() => {
      expect(requestsTo('/attendance/reports/export')[0]?.get('departmentId')).toBe(
        '33333333-3333-4333-8333-333333333333',
      );
    });
  });
});

describe('the numbers behind the charts', () => {
  const counts = { onTime: 3, late: 1, absent: 1, leave: 1 };

  it('shares each status out of every counted day', () => {
    expect(percentOf(counts, 'onTime')).toBe(50);
    expect(percentOf(counts, 'late')).toBe(16.7);
    expect(inUnit(counts, 'PERCENT')).toEqual({
      onTime: 50,
      late: 16.7,
      absent: 16.7,
      leave: 16.7,
    });
    expect(valueLabel(counts, 'leave', 'COUNT')).toBe('1');
  });

  it('shares nothing out of nothing', () => {
    expect(percentOf({ onTime: 0, late: 0, absent: 0, leave: 0 }, 'late')).toBe(0);
  });

  it('describes a day waiting on a leave decision as not counted yet', () => {
    expect(
      describeDay({ date: '2026-10-08', status: 'PENDING', clockInAt: null, note: null }),
    ).toBe('Thu, Oct 8 · Leave waiting for a decision, not counted yet');
  });
});
