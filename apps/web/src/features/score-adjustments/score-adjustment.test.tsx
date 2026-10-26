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
  criterionLine,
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
  criteria: [criterionLine('EXCESS_LATE', 0, 10), criterionLine('UNAUTHORIZED_ABSENCE', 1, 20)],
});

/** The same month after an administrator waived the absence. */
const ADJUSTED = buildAttendanceScore({
  ...CALCULATED,
  score: 100,
  adjusted: true,
  unauthorizedAbsenceCount: 0,
  criteria: [
    criterionLine('EXCESS_LATE', 0, 10),
    criterionLine('UNAUTHORIZED_ABSENCE', 1, 20, { count: 0, deduction: 0 }),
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
  originalCount: 1,
  adjustedCount: 0,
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
    expect(within(absences as HTMLElement).getByText('Calculated 1 · −20')).toBeInTheDocument();

    await user.click(within(absences as HTMLElement).getByRole('button', { name: 'Adjust' }));
    // Starts as a waiver: none of them, and nothing taken off.
    expect(within(dialog).getByRole('spinbutton', { name: /Unauthorised absences/ })).toHaveValue(
      0,
    );
    expect(within(dialog).getByLabelText('Deduction (points)')).toHaveValue(0);
    await user.type(
      within(dialog).getByLabelText('Reason'),
      'Attendance information was incorrect.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Save adjustment' }));

    const [call] = callsTo('/score-adjustments', 'POST');
    expect(JSON.parse(call?.[1]?.body as string)).toEqual({
      userId: EMPLOYEE.id,
      scoreType: 'ATTENDANCE',
      month: '2026-09',
      criterion: 'UNAUTHORIZED_ABSENCE',
      adjustedDeduction: 0,
      adjustedCount: 0,
      reason: 'Attendance information was incorrect.',
    });
  });

  it('prices a changed count until the points are typed by hand', async () => {
    const twoAbsences = buildAttendanceScore({
      ...CALCULATED,
      score: 60,
      calculatedScore: 60,
      unauthorizedAbsenceCount: 2,
      criteria: [criterionLine('EXCESS_LATE', 0, 10), criterionLine('UNAUTHORIZED_ABSENCE', 2, 20)],
    });
    const user = renderAt('/attendance-scores', 'ADMIN', {
      '/attendance/scores': [twoAbsences],
      '/score-adjustments': adjustmentsRoute([]),
    });

    await user.click(
      await screen.findByRole('button', { name: `Adjust ${EMPLOYEE.fullName}'s attendance score` }),
    );
    const dialog = await screen.findByRole('dialog');
    const absences = within(dialog).getByText('Unauthorised absences').closest('li');
    await user.click(within(absences as HTMLElement).getByRole('button', { name: 'Adjust' }));

    const count = within(dialog).getByRole('spinbutton', { name: /Unauthorised absences/ });
    const points = within(dialog).getByLabelText('Deduction (points)');

    await user.clear(count);
    await user.type(count, '1');
    // One absence at twenty points each.
    expect(points).toHaveValue(20);

    await user.clear(points);
    await user.type(points, '5');
    await user.clear(count);
    await user.type(count, '0');
    // Typed by hand, so the count no longer reprices it.
    expect(points).toHaveValue(5);
  });

  it('leaves the count out when it is the calculated one, so only the points change', async () => {
    const user = renderAt('/attendance-scores', 'ADMIN', {
      '/attendance/scores': [CALCULATED],
      '/score-adjustments': adjustmentsRoute([]),
    });

    await user.click(
      await screen.findByRole('button', { name: `Adjust ${EMPLOYEE.fullName}'s attendance score` }),
    );
    const dialog = await screen.findByRole('dialog');
    const absences = within(dialog).getByText('Unauthorised absences').closest('li');
    await user.click(within(absences as HTMLElement).getByRole('button', { name: 'Adjust' }));

    const count = within(dialog).getByRole('spinbutton', { name: /Unauthorised absences/ });
    await user.clear(count);
    await user.type(count, '1');
    const points = within(dialog).getByLabelText('Deduction (points)');
    await user.clear(points);
    await user.type(points, '10');
    await user.type(within(dialog).getByLabelText('Reason'), 'Half the absence was approved.');
    await user.click(within(dialog).getByRole('button', { name: 'Save adjustment' }));

    const [call] = callsTo('/score-adjustments', 'POST');
    const body = JSON.parse(call?.[1]?.body as string) as Record<string, unknown>;
    expect(body).toMatchObject({ adjustedDeduction: 10 });
    expect(body).not.toHaveProperty('adjustedCount');
  });

  it('shows a corrected count beside the calculated one', async () => {
    const user = renderAt('/attendance-scores', 'ADMIN', {
      '/attendance/scores': [ADJUSTED],
      '/score-adjustments': adjustmentsRoute([ADJUSTMENT]),
    });

    await user.click(
      await screen.findByRole('button', { name: `Adjust ${EMPLOYEE.fullName}'s attendance score` }),
    );
    const dialog = await screen.findByRole('dialog');

    expect(await within(dialog).findByText('Calculated 1 · −20 → now 0 · 0')).toBeInTheDocument();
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
    // The disabled handover deduction is not offered for adjustment.
    expect(within(dialog).queryByText(/no handover/)).not.toBeInTheDocument();

    const late = within(dialog).getByText('Requests filed outside the notice policy').closest('li');
    await user.click(within(late as HTMLElement).getByRole('button', { name: 'Adjust' }));
    await user.type(within(dialog).getByLabelText('Reason'), 'The notice was given by email.');
    await user.click(within(dialog).getByRole('button', { name: 'Save adjustment' }));

    const [call] = callsTo('/score-adjustments', 'POST');
    expect(JSON.parse(call?.[1]?.body as string)).toMatchObject({
      scoreType: 'LEAVE',
      criterion: 'OUT_OF_POLICY_REQUEST',
      adjustedDeduction: 0,
    });
  });
});

describe('getting there as an administrator', () => {
  it('goes from the Quick Actions tile to the Adjust dialog', async () => {
    const user = renderAt('/dashboard', 'ADMIN', {
      '/attendance/scores': [CALCULATED],
      '/score-adjustments': adjustmentsRoute([]),
    });

    // An administrator's dashboard has no personal score cards; the lists are Quick Actions.
    await user.click(await screen.findByRole('button', { name: 'Attendance Scores' }));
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
    await user.click(attendance!);

    expect(await screen.findByText(EMPLOYEE.fullName)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Adjust/ })).not.toBeInTheDocument();
  });
});
