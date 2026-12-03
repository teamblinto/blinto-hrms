import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setClockBase } from '@/lib/clock';
import { makeUser, renderWithApp, stubApi } from '@/lib/test-utils';

import AttendanceExceptionDialog from './attendance-exception-dialog';
import { ClockCard } from './clock-card';
import CorrectionDialog from './correction-dialog';
import MyAttendancePage from './my-attendance-page';
import OfficeTimePage from './office-time-page';
import ReviewCorrectionDialog from './review-correction-dialog';
import TeamAttendancePage from './team-attendance-page';
import {
  award,
  correctionRow,
  day,
  month,
  officeTimeView,
  person,
  roster,
  today,
} from './test-fixtures';

const HR = makeUser({ id: 'u-hr', role: 'HR', fullName: 'Hana Person', departmentId: null });

/** Calls to a path, with method and parsed body. */
const calls = (fetchMock: ReturnType<typeof vi.fn>, path: string) =>
  fetchMock.mock.calls
    .filter(([url]) => new URL(String(url)).pathname === `/api/v1${path}`)
    .map(([, init]) => {
      const i = (init ?? {}) as RequestInit;
      return {
        method: i.method ?? 'GET',
        body: typeof i.body === 'string' ? (JSON.parse(i.body) as unknown) : null,
      };
    });

const params = (q: Record<string, string>) => new URLSearchParams(q);

beforeEach(() => {
  setClockBase('Asia/Dhaka', '2026-12-10T04:00:00Z'); // 10:00 AM in Dhaka
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ClockCard (clock.js:24-35)', () => {
  it('clocks in and toasts the time', async () => {
    const fetchMock = stubApi({
      '/attendance/today': today(),
      '/attendance/clock-in': today({
        day: day({ date: '2026-12-10', clockIn: 600, clockOut: null, live: true }),
      }),
    });
    renderWithApp(<ClockCard />);

    expect(await screen.findByText('Shift 8:30 AM to 5:00 PM')).toBeInTheDocument();
    expect(screen.getByText('Not clocked in')).toHaveClass('chip');
    await userEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    expect(await screen.findByText('Clocked in at 10:00 AM')).toBeInTheDocument();
    expect(calls(fetchMock, '/attendance/clock-in')[0]?.method).toBe('POST');
  });

  it('asks before clocking out early, mentioning the correction', async () => {
    const live = day({
      date: '2026-12-10',
      clockIn: 505,
      clockOut: null,
      live: true,
      canRequestCorrection: true,
    });
    const fetchMock = stubApi({
      '/attendance/today': today({ day: live, canClockIn: false, canClockOut: true }),
      '/attendance/clock-out': today({ day: { ...live, clockOut: 600, live: false } }),
    });
    renderWithApp(<ClockCard />);

    expect(await screen.findByText('Clocked in')).toHaveClass('chip', 'ok');
    expect(screen.getByRole('link', { name: 'Correct time' })).toHaveAttribute(
      'href',
      '/?d=correct&id=2026-12-10',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Clock out' }));
    const ask = await screen.findByRole('alertdialog');
    expect(within(ask).getByText('Clock out early?')).toBeInTheDocument();
    expect(
      within(ask).getByText(
        "Your shift ends at 5:00 PM. You are leaving 7h 0m early, at 10:00 AM. You can't clock back in today. If this is a mistake, request a correction.",
      ),
    ).toBeInTheDocument();
    await userEvent.click(within(ask).getByRole('button', { name: 'Clock out early' }));
    expect(await screen.findByText('Clocked out at 10:00 AM')).toBeInTheDocument();
    expect(calls(fetchMock, '/attendance/clock-out')).toHaveLength(1);
  });

  it('clocks out at or after the shift end without asking', async () => {
    const live = day({ date: '2026-12-10', clockIn: 505, clockOut: null, live: true });
    const base = today();
    const fetchMock = stubApi({
      '/attendance/today': today({
        day: live,
        canClockIn: false,
        canClockOut: true,
        officeTime: { ...base.officeTime, end: 600 },
      }),
      '/attendance/clock-out': today({ day: { ...live, clockOut: 600, live: false } }),
    });
    renderWithApp(<ClockCard />);

    await userEvent.click(await screen.findByRole('button', { name: 'Clock out' }));
    expect(await screen.findByText('Clocked out at 10:00 AM')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(calls(fetchMock, '/attendance/clock-out')).toHaveLength(1);
  });

  it('shows the D12 late banner and hides the button on leave', async () => {
    stubApi({
      '/attendance/today': today({
        day: day({
          date: '2026-12-10',
          clockIn: 600,
          clockOut: null,
          live: true,
          status: 'bad',
          result: 'LATE_REVIEW',
          canRequestCorrection: true,
        }),
        lateCountThisMonth: 1,
      }),
    });
    const { unmount } = renderWithApp(<ClockCard />);
    expect(await screen.findByText('You clocked in late.')).toBeInTheDocument();
    expect(screen.getByText(/Arrival after 9:30 AM\. HR reviews it\./)).toBeInTheDocument();
    unmount();

    stubApi({
      '/attendance/today': today({
        day: day({
          date: '2026-12-10',
          clockIn: null,
          clockOut: null,
          status: 'leave',
          result: 'ON_LEAVE',
        }),
      }),
    });
    renderWithApp(<ClockCard />);
    expect(await screen.findByText('On leave')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clock in' })).not.toBeInTheDocument();
  });
});

describe('My Attendance (attendance.js:128-130)', () => {
  it('renders KPIs, the D3 award card and the history without a footer summary', async () => {
    stubApi({ '/attendance/today': today(), '/attendance/users/me/month': month() });
    renderWithApp(<MyAttendancePage />);

    expect(await screen.findByText('My attendance, December 2026')).toBeInTheDocument();
    expect(screen.getByText('Shift 8:30 AM to 5:00 PM. Late after 8:45 AM.')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('1 of 2 used')).toBeInTheDocument();
    expect(screen.getByText('You are on track for Perfect Attendant')).toBeInTheDocument();
    expect(
      screen.getByText(
        'No late arrivals this month. Arrive by 8:45 AM for the next 14 working days to win.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Last month: Time Champion')).toBeInTheDocument();
    expect(screen.getByText('Up to 2 allowed late arrivals')).toBeInTheDocument();
    expect(screen.getByText('Late #1: Allowance used')).toBeInTheDocument();
    expect(screen.getByText('Working')).toBeInTheDocument();
    expect(screen.getByText('1h 35m so far')).toHaveClass('wk');
    expect(screen.queryByText(/working days\. \d+ on time/)).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Request a correction for/ })).toHaveLength(2);
  });

  it('says "Exception approved" when HR approved a time correction as an exception', async () => {
    stubApi({
      '/attendance/today': today(),
      '/attendance/users/me/month': month({
        days: [
          day({
            date: '2026-12-09',
            clockIn: 540,
            correction: {
              id: 'c1',
              kind: 'TIME',
              status: 'APPROVED',
              requestedIn: 505,
              requestedOut: 1020,
              decisionNote: null,
              approvedAsException: true,
            },
          }),
        ],
      }),
    });
    renderWithApp(<MyAttendancePage />);
    expect(await screen.findByText('Exception approved')).toBeInTheDocument(); // attendance.js:82
    expect(screen.queryByText('Corrected')).not.toBeInTheDocument();
  });

  it('shows the miss tile when there is no award', async () => {
    stubApi({
      '/attendance/today': today(),
      '/attendance/users/me/month': month({ award: award({ award: 'NONE', over: true, late: 1 }) }),
    });
    renderWithApp(<MyAttendancePage />);
    expect(await screen.findByText('No award this month')).toBeInTheDocument();
    expect(screen.getByText('More than 2 late arrivals, or a missed day')).toBeInTheDocument();
  });
});

describe('Team attendance (attendance.js:97-118)', () => {
  it('canManage: KPIs, correction requests, follow-ups, roster with Corrected, history picker', async () => {
    stubApi({
      '/people/reports': [person()],
      '/departments': [],
      '/attendance/office-time': officeTimeView(),
      '/attendance/roster': roster(),
      '/attendance/corrections': [
        correctionRow(),
        correctionRow({ id: 'c-2', canReview: false, reviewerLabel: 'Admin', kind: 'EXCEPTION' }),
      ],
      '/attendance/late-follow-ups': [
        { person: person(), lateCount: 3, step: 'Reminder sent', severe: false },
      ],
      '/attendance/users/u-employee/month': month(),
    });
    renderWithApp(<TeamAttendancePage />, { user: HR, path: '/team-attendance' });

    expect(await screen.findByText('1 of 2')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Team attendance view' })).toBeInTheDocument();
    expect(await screen.findByText('Waiting for Admin')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Approve' })).toHaveAttribute(
      'href',
      '/team-attendance?d=fixyes&id=c-1',
    );
    expect(screen.getAllByText('10:00 AM to 5:00 PM')).toHaveLength(2);
    expect(await screen.findByText('Reminder sent')).toHaveClass('chip', 'warn');
    expect(
      screen.getByText(
        'From the 3rd late arrival in a month: reminder, coaching notice, formal warning, then HR and manager review.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Corrected')).toHaveClass('chip', 'info');
    expect(screen.getByText('Showing 1 of 2 employees')).toBeInTheDocument();
    expect(await screen.findByText('Monthly attendance')).toBeInTheDocument();
  });

  it('a lead sees no corrections card and no office-time switch; empty team message', async () => {
    stubApi({
      '/people/reports': [],
      '/attendance/office-time': officeTimeView(),
      '/attendance/roster': roster(),
    });
    renderWithApp(<TeamAttendancePage />, { user: makeUser({ leadsDepartmentId: 'd-design' }) });
    expect(await screen.findByText('No team members yet')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Team attendance view' })).not.toBeInTheDocument();
  });
});

describe('dialogs', () => {
  it('correct: validates times and sends the request to finalBy', async () => {
    const onClose = vi.fn();
    const fetchMock = stubApi({
      '/attendance/today': today(),
      '/attendance/users/me/month': month(),
      '/attendance/corrections': {
        id: 'c-9',
        kind: 'TIME',
        status: 'PENDING',
        requestedIn: 505,
        requestedOut: 1020,
        decisionNote: null,
        approvedAsException: false,
      },
    });
    renderWithApp(
      <CorrectionDialog d="correct" params={params({ id: '2026-12-09' })} onClose={onClose} />,
    );

    expect(
      await screen.findByText('Recorded for Wed, Dec 9: 9:00 AM to 5:00 PM.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('You can send one request. HR makes the final decision.'),
    ).toBeInTheDocument();
    const out = screen.getByLabelText(/Correct clock out/);
    await userEvent.clear(out);
    await userEvent.type(out, '8:00 AM');
    await userEvent.type(screen.getByRole('textbox', { name: 'Reason' }), 'Scanner was down.');
    await userEvent.click(screen.getByRole('button', { name: 'Send to HR' }));
    expect(await screen.findByText('Clock out must be after clock in.')).toBeInTheDocument();

    await userEvent.clear(out);
    await userEvent.type(out, '5:10 PM');
    await userEvent.click(screen.getByRole('button', { name: 'Send to HR' }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
    expect(
      calls(fetchMock, '/attendance/corrections').find((c) => c.method === 'POST')?.body,
    ).toEqual({
      date: '2026-12-09',
      kind: 'TIME',
      clockIn: 540,
      clockOut: 1030,
      reason: 'Scanner was down.',
      evidenceFileId: null,
    });
    expect(screen.getByText('Correction sent to HR')).toBeInTheDocument();
  });

  it('correct: shows the server error and stays open when it is not about the window', async () => {
    const onClose = vi.fn();
    stubApi({ '/attendance/today': today(), '/attendance/users/me/month': month() }); // POST → 404
    renderWithApp(
      <CorrectionDialog d="correct" params={params({ id: '2026-12-09' })} onClose={onClose} />,
    );
    const out = await screen.findByLabelText(/Correct clock out/);
    await userEvent.clear(out);
    await userEvent.type(out, '5:10 PM');
    await userEvent.type(screen.getByRole('textbox', { name: 'Reason' }), 'Scanner was down.');
    await userEvent.click(screen.getByRole('button', { name: 'Send to HR' }));
    expect(await screen.findByText('Not found.')).toBeInTheDocument();
    expect(screen.queryByText(/latest 2 working days/)).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('fixyes: approves as an exception', async () => {
    const onClose = vi.fn();
    const fetchMock = stubApi({
      '/attendance/corrections': [correctionRow()],
      '/attendance/corrections/c-1/approve': correctionRow(),
    });
    renderWithApp(
      <ReviewCorrectionDialog d="fixyes" params={params({ id: 'c-1' })} onClose={onClose} />,
      { user: HR },
    );

    expect(await screen.findByRole('heading', { name: 'Approve correction?' })).toBeInTheDocument();
    expect(screen.getByText('10:00 AM to 5:00 PM')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: /Mark as exception instead/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Approve correction' }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
    expect(calls(fetchMock, '/attendance/corrections/c-1/approve')[0]?.body).toEqual({
      note: null,
      asException: true,
    });
    expect(screen.getByText('Exception approved')).toBeInTheDocument();
  });

  it('fixno: requires a reason', async () => {
    stubApi({ '/attendance/corrections': [correctionRow()] });
    renderWithApp(
      <ReviewCorrectionDialog d="fixno" params={params({ id: 'c-1' })} onClose={vi.fn()} />,
      { user: HR },
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Reject correction' }));
    expect(await screen.findByText('This field is required.')).toBeInTheDocument();
  });

  it('attexc: renders only when allowed and posts the exception', async () => {
    const onClose = vi.fn();
    const missed = day({
      date: '2026-12-08',
      clockIn: null,
      clockOut: null,
      workedMinutes: null,
      status: 'none',
      result: 'NOT_CLOCKED_IN',
      canMarkException: true,
    });
    const fetchMock = stubApi({
      '/attendance/users/u-employee/month': month({ days: [missed] }),
      '/attendance/exceptions': missed,
    });
    renderWithApp(
      <AttendanceExceptionDialog
        d="attexc"
        params={params({ id: 'u-employee|2026-12-08' })}
        onClose={onClose}
      />,
      { user: HR },
    );

    expect(await screen.findByText('Recorded: Not clocked in.')).toBeInTheDocument();
    expect(screen.getByText('Employee Person, Tue, Dec 8.')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'Reason' }), 'HRMS fault.');
    await userEvent.click(screen.getByRole('button', { name: 'Mark as exception' }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
    expect(calls(fetchMock, '/attendance/exceptions')[0]?.body).toEqual({
      userId: 'u-employee',
      date: '2026-12-08',
      reason: 'HRMS fault.',
      evidenceFileId: null,
    });
  });
});

describe('Office time (time.js:21-68)', () => {
  it('previews, validates in prototype order and confirms the save', async () => {
    const fetchMock = stubApi({ '/attendance/office-time': officeTimeView() });
    renderWithApp(<OfficeTimePage />, { user: HR, path: '/team-attendance/office-time' });

    expect(
      await screen.findByText(
        'On time until 8:30 AM. Grace time until 8:45 AM. Allowed late arrival until 9:30 AM, 2 times a month. A full day is 7h 15m of work.',
      ),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save office time' }));
    expect(await screen.findByText('Nothing has changed')).toBeInTheDocument();

    const grace = screen.getByRole('spinbutton', { name: 'Grace period in minutes' });
    await userEvent.clear(grace);
    await userEvent.type(grace, '121');
    await userEvent.click(screen.getByRole('button', { name: 'Save office time' }));
    expect(await screen.findByText('Enter a whole number from 0 to 120.')).toBeInTheDocument();

    await userEvent.clear(grace);
    await userEvent.type(grace, '10');
    await userEvent.click(screen.getByRole('button', { name: 'Save office time' }));
    const ask = await screen.findByRole('alertdialog');
    expect(
      within(ask).getByText(
        'Grace period in minutes: 15 minutes to 10 minutes. Starts today, also for people who have already clocked in today. Past days do not change.',
      ),
    ).toBeInTheDocument();
    await userEvent.click(within(ask).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Office time saved')).toBeInTheDocument();
    expect(
      calls(fetchMock, '/attendance/office-time').find((c) => c.method === 'PUT')?.body,
    ).toMatchObject({
      graceMinutes: 10,
      startsOn: '2026-12-10',
    });
  });

  it('shows the pending change banner, Remove change and the changes log', async () => {
    const up = { ...officeTimeView().current, effectiveFrom: '2026-12-14', graceMinutes: 10 };
    const fetchMock = stubApi({
      '/attendance/office-time': officeTimeView({
        upcoming: up,
        changes: [
          {
            id: 'x',
            setting: 'Grace period in minutes',
            before: '15 minutes',
            after: '10 minutes',
            startsOn: '2026-12-14',
            changedByName: 'Hana Person',
          },
        ],
      }),
      '/attendance/office-time/upcoming': officeTimeView(),
    });
    renderWithApp(<OfficeTimePage />, { user: HR });

    expect(
      await screen.findByText(
        'New times start on Dec 14, 2026. Until then: Shift 8:30 AM to 5:00 PM. Late after 8:45 AM.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Changes')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove change' }));
    const ask = await screen.findByRole('alertdialog');
    await userEvent.click(within(ask).getByRole('button', { name: 'Remove change' }));
    expect(await screen.findByText('New office time removed')).toBeInTheDocument();
    expect(calls(fetchMock, '/attendance/office-time/upcoming')[0]?.method).toBe('DELETE');
  });
});
