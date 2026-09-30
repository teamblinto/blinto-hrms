import type { ScoreAdjustment } from '@repo/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import {
  buildAttendanceScore,
  buildLeaveScore,
  buildUser,
  mockApi,
  requestedUrl,
} from '@/test/api-mock';

const EMPLOYEE = buildAttendanceScore().employee;

/** John's September: one unauthorised absence, 80 as calculated. */
const CALCULATED = buildAttendanceScore({
  month: '2026-09',
  score: 80,
  calculatedScore: 80,
  lateCount: 0,
  excessLateCount: 0,
  unauthorizedAbsenceCount: 1,
  criteria: [
    { criterion: 'EXCESS_LATE', calculatedDeduction: 0, deduction: 0, adjusted: false },
    { criterion: 'UNAUTHORIZED_ABSENCE', calculatedDeduction: 20, deduction: 20, adjusted: false },
  ],
});

/** The same month after an administrator waived the absence. */
const ADJUSTED = buildAttendanceScore({
  ...CALCULATED,
  score: 100,
  adjusted: true,
  criteria: [
    { criterion: 'EXCESS_LATE', calculatedDeduction: 0, deduction: 0, adjusted: false },
    { criterion: 'UNAUTHORIZED_ABSENCE', calculatedDeduction: 20, deduction: 0, adjusted: true },
  ],
});

const ADJUSTMENT: ScoreAdjustment = {
  id: 'adj00000-0000-4000-8000-000000000001',
  employee: EMPLOYEE,
  scoreType: 'ATTENDANCE',
  month: '2026-09',
  criterion: 'UNAUTHORIZED_ABSENCE',
  originalDeduction: 20,
  adjustedDeduction: 0,
  reason: 'Attendance information was incorrect.',
  adjustedBy: null,
  createdAt: '2026-10-01T04:00:00.000Z',
  updatedAt: '2026-10-01T04:00:00.000Z',
};

/**
 * The mock answers by path whatever the method, so one value stands for both the list the
 * dialog reads and the result a save returns -- each reader takes the fields it knows.
 */
function adjustmentsRoute(items: ScoreAdjustment[], score = ADJUSTED) {
  return {
    items,
    total: items.length,
    page: 1,
    pageSize: 100,
    totalPages: 1,
    adjustment: items[0] ?? null,
    score,
  };
}

function renderAt(
  path: string,
  role: 'ADMIN' | 'HR',
  routes: Record<string, unknown>,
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

function callsTo(path: string, method: string) {
  return vi
    .mocked(fetch)
    .mock.calls.filter(
      ([url, init]) =>
        new URL(requestedUrl(url), 'http://localhost').pathname === `/api/v1${path}` &&
        (init?.method ?? 'GET') === method,
    );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the attendance score list', () => {
  it('says when a score was adjusted, and what it was calculated as', async () => {
    renderAt('/attendance-scores', 'HR', { '/attendance/scores': [ADJUSTED] });

    expect(await screen.findByText('Adjusted · calculated 80')).toBeInTheDocument();
  });

  it('offers HR no way to adjust a score', async () => {
    renderAt('/attendance-scores', 'HR', { '/attendance/scores': [CALCULATED] });

    await screen.findByText(EMPLOYEE.fullName);
    expect(screen.queryByRole('button', { name: /adjust/i })).not.toBeInTheDocument();
  });

  it('lets an administrator waive a deduction, with a reason', async () => {
    const user = renderAt('/attendance-scores', 'ADMIN', {
      '/attendance/scores': [CALCULATED],
      '/score-adjustments': adjustmentsRoute([]),
    });

    await user.click(
      await screen.findByRole('button', {
        name: `Adjust ${EMPLOYEE.fullName}'s attendance score`,
      }),
    );

    const dialog = await screen.findByRole('dialog');
    const absences = within(dialog).getByText('Unauthorised absences').closest('li');
    expect(absences).not.toBeNull();
    expect(within(absences as HTMLElement).getByText('Calculated −20')).toBeInTheDocument();

    await user.click(within(absences as HTMLElement).getByRole('button', { name: 'Adjust' }));
    const deduction = within(dialog).getByLabelText('Deduction (points)');
    await user.clear(deduction);
    await user.type(deduction, '0');
    await user.type(
      within(dialog).getByLabelText('Reason'),
      'Attendance information was incorrect.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Save adjustment' }));

    const [call] = callsTo('/score-adjustments', 'POST');
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      userId: EMPLOYEE.id,
      scoreType: 'ATTENDANCE',
      month: '2026-09',
      criterion: 'UNAUTHORIZED_ABSENCE',
      adjustedDeduction: 0,
      reason: 'Attendance information was incorrect.',
    });
  });

  it('lets an administrator reset an adjustment back to the calculation', async () => {
    const user = renderAt('/attendance-scores', 'ADMIN', {
      '/attendance/scores': [ADJUSTED],
      '/score-adjustments': adjustmentsRoute([ADJUSTMENT]),
      [`/score-adjustments/${ADJUSTMENT.id}`]: { adjustment: null, score: CALCULATED },
    });

    await user.click(
      await screen.findByRole('button', {
        name: `Adjust ${EMPLOYEE.fullName}'s attendance score`,
      }),
    );

    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText(/Attendance information was incorrect/),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Reset' }));

    expect(callsTo(`/score-adjustments/${ADJUSTMENT.id}`, 'DELETE')).toHaveLength(1);
  });
});

describe('the leave score list', () => {
  it('adjusts a leave criterion under the leave score', async () => {
    const leave = buildLeaveScore({ month: '2026-09' });
    const user = renderAt('/leave-scores', 'ADMIN', {
      '/leave/scores': [leave],
      '/score-adjustments': adjustmentsRoute([], buildAttendanceScore()),
    });

    await user.click(
      await screen.findByRole('button', {
        name: `Adjust ${leave.employee.fullName}'s leave score`,
      }),
    );

    const dialog = await screen.findByRole('dialog');
    const handover = within(dialog).getByText('Leave with no handover').closest('li');
    await user.click(within(handover as HTMLElement).getByRole('button', { name: 'Adjust' }));
    await user.type(within(dialog).getByLabelText('Reason'), 'The handover was done by email.');
    await user.click(within(dialog).getByRole('button', { name: 'Save adjustment' }));

    const [call] = callsTo('/score-adjustments', 'POST');
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
      scoreType: 'LEAVE',
      criterion: 'MISSING_HANDOVER',
      adjustedDeduction: 0,
    });
  });
});

describe('getting there as an administrator', () => {
  it('goes from the dashboard score cards to the Adjust dialog', async () => {
    const user = renderAt('/dashboard', 'ADMIN', {
      // The administrator's own two cards; the shared mock only has the attendance one.
      '/leave/score': buildLeaveScore(),
      '/attendance/scores': [CALCULATED],
      '/leave/scores': [buildLeaveScore({ month: '2026-09' })],
      '/score-adjustments': adjustmentsRoute([]),
    });

    // Both of the administrator's own score cards, each with the way into everyone's list.
    await screen.findByText('Leave Score');
    const links = await screen.findAllByRole('link', { name: 'See everyone’s scores' });
    expect(links).toHaveLength(2);
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/attendance-scores',
      '/leave-scores',
    ]);

    await user.click(links[0] as HTMLElement);
    await user.click(
      await screen.findByRole('button', {
        name: `Adjust ${EMPLOYEE.fullName}'s attendance score`,
      }),
    );

    const dialog = await screen.findByRole('dialog', { name: /Adjust attendance score/ });
    expect(within(dialog).getByText('Unauthorised absences')).toBeInTheDocument();
    expect(within(dialog).getByText('Late arrivals past the allowance')).toBeInTheDocument();
  });

  it('shows HR the cards and the lists, but never the Adjust button', async () => {
    const user = renderAt('/dashboard', 'HR', { '/attendance/scores': [CALCULATED] });

    const [attendance] = await screen.findAllByRole('link', { name: 'See everyone’s scores' });
    await user.click(attendance as HTMLElement);

    expect(await screen.findByText(EMPLOYEE.fullName)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Adjust/ })).not.toBeInTheDocument();
  });
});
