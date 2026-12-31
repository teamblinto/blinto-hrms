import type {
  AttendanceDay,
  ClockRow,
  LeaveOverview,
  PersonRef,
  TodayStatus,
  WhereaboutsRow,
} from '@repo/types';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeUser, renderWithApp, stubApi } from '@/lib/test-utils';

import DashboardPage from './dashboard-page';
import { attendanceScore } from './score';
import { bucketTabs, clockKindOf, kindOf, rowsOf } from './workforce';

const person = (id: string, fullName: string, departmentId = 'd-design'): PersonRef => ({
  id,
  employeeCode: `BLT-${id}`,
  fullName,
  jobTitle: null,
  role: 'EMPLOYEE',
  employmentType: 'FULL_TIME',
  trialEndsOn: null,
  departmentId,
  departmentName: departmentId === 'd-design' ? 'Design' : 'Sales',
  avatarFileId: null,
  joinedOn: '2025-01-01',
});

const day = (over: Partial<AttendanceDay> = {}): AttendanceDay => ({
  date: '2026-12-02',
  clockIn: null,
  clockOut: null,
  live: false,
  workedMinutes: null,
  status: 'none',
  result: 'NOT_CLOCKED_IN',
  half: null,
  lateNo: null,
  lateStep: null,
  exception: null,
  correction: null,
  corrected: false,
  canRequestCorrection: false,
  canMarkException: false,
  ...over,
});

// WP3/WP4 surfaces, through their index files (SPEC §8.2 rule 3), with test data.
const data = vi.hoisted(() => ({
  today: undefined as TodayStatus | undefined,
  workforce: [] as WhereaboutsRow[],
  clock: [] as ClockRow[],
  overview: undefined as LeaveOverview | undefined,
}));
vi.mock('@/features/attendance', async (original) => ({
  ...(await original<object>()),
  WarningNotice: () => null,
  ClockCard: () => <div data-testid="clock-card" />,
  useTodayStatus: () => ({ data: data.today }),
  useWorkforce: () => ({ data: data.workforce }),
  useWorkforceClock: () => ({ data: data.clock }),
  useAttendanceMonth: () => ({
    data: { kpis: { scored: 10, scoredOk: 7, scoredLate: 2 } },
  }),
}));
vi.mock('@/features/leave', () => ({
  TeamLeaveTable: () => <div data-testid="team-leave-table" />,
  useLeaveOverview: () => ({ data: data.overview }),
}));

const status = (d: Partial<AttendanceDay>, late = 1): TodayStatus => ({
  day: day(d),
  officeTime: {
    effectiveFrom: '2026-01-01',
    start: 510,
    end: 1020,
    breakStart: 780,
    breakEnd: 855,
    graceMinutes: 15,
    latestArrival: 570,
    monthlyLateLimit: 2,
  },
  lateCountThisMonth: late,
  canClockIn: false,
  canClockOut: true,
  correctionToday: null,
});

beforeEach(() => {
  stubApi({ '/nav-counts': { team: 1, teamattendance: 0 }, '/calendar/upcoming': [] });
  data.today = status({ clockIn: 520, status: 'ok', result: 'GRACE' });
  data.overview = {
    person: person('u-employee', 'Employee Person'),
    year: 2026,
    kind: 'YEARLY',
    balances: [
      {
        type: 'ANNUAL',
        name: 'Annual',
        carried: 0,
        total: 15,
        used: 2,
        booked: 0,
        pending: 0,
        left: 13,
        over: 0,
      },
      {
        type: 'CASUAL',
        name: 'Casual',
        carried: 0,
        total: 10,
        used: 1,
        booked: 0,
        pending: 0,
        left: 9,
        over: 0,
      },
    ],
    score: { score: 100, good: 0, broke: 0, total: 0 },
    waiting: 0,
    types: [],
    events: [],
    planned: [],
    hasManagerStep: true,
  };
  // In the server's order: my department first.
  data.workforce = [
    { person: person('c', 'Cal Design'), where: 'IN_OFFICE' },
    { person: person('b', 'Bea Design'), where: 'NOT_IN_YET' },
    { person: person('d', 'Dee Design'), where: 'ON_LEAVE' },
    { person: person('f', 'Flo Design'), where: 'LEFT' },
    { person: person('a', 'Zed Sales', 'd-sales'), where: 'IN_OFFICE' },
  ];
  data.clock = [
    {
      person: person('a', 'Ann'),
      where: 'IN_OFFICE',
      day: day({ clockIn: 540, live: true, workedMinutes: 65 }),
      lateThisMonth: 0,
      lateAction: null,
    },
    {
      person: person('b', 'Bob'),
      where: 'ON_LEAVE',
      day: day(),
      lateThisMonth: 0,
      lateAction: null,
    },
    {
      person: person('c', 'Cy'),
      where: 'NOT_IN_YET',
      day: day(),
      lateThisMonth: 0,
      lateAction: null,
    },
    {
      person: person('e', 'Eve'),
      where: 'LEFT',
      day: day({ clockIn: 500, clockOut: 1000, workedMinutes: 425 }),
      lateThisMonth: 0,
      lateAction: null,
    },
  ];
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('workforce helpers', () => {
  it('counts the tabs and groups "All": in office, not in yet, gone, on leave', () => {
    const kind = (r: WhereaboutsRow) => kindOf(r.where);
    expect(rowsOf(data.workforce, kind, 'all').map((r) => r.person.fullName)).toEqual([
      'Cal Design',
      'Zed Sales',
      'Bea Design',
      'Flo Design',
      'Dee Design',
    ]);
    expect(bucketTabs(data.workforce.map(kind), 'In Office').map((t) => t.label)).toEqual([
      'All 5',
      'In Office 2',
      'Not In Yet 1',
      'On Leave 1',
    ]);
    // HR counts everyone who clocked in, also the ones who left.
    expect(bucketTabs(data.clock.map(clockKindOf), 'Clocked In').map((t) => t.label)).toEqual([
      'All 4',
      'Clocked In 2',
      'Not In Yet 1',
      'On Leave 1',
    ]);
  });

  it('scores attendance with "No record" only when there is some', () => {
    expect(attendanceScore({ scored: 10, scoredOk: 7, scoredLate: 2 })).toEqual({
      score: 70,
      total: 10,
      parts: [
        ['c-blue', 7, 'On time'],
        ['c-warn', 2, 'Late'],
        ['c-bad', 1, 'No record'],
      ],
    });
    expect(attendanceScore({ scored: 0, scoredOk: 0, scoredLate: 0 }).score).toBe('N/A');
  });
});

describe('personal dashboard', () => {
  it('shows the hero tiles, scores and Workforce Status without times', async () => {
    renderWithApp(<DashboardPage />);

    expect(
      screen.getByRole('heading', { name: /^Good (morning|afternoon), Employee$/ }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('clock-card')).toBeInTheDocument();
    const tiles = document.querySelector<HTMLElement>('.htiles')!;
    expect(within(tiles).getByText('8:40 AM')).toBeInTheDocument();
    expect(within(tiles).getByText('Grace time')).toHaveClass('chip', 'info');
    expect(
      within(tiles).getByRole('link', { name: 'Leave balance' }).closest('.htile'),
    ).toHaveTextContent('22/25');
    expect(within(tiles).getByText('1 left')).toHaveClass('chip', 'ok');

    expect(screen.getByText('70')).toBeInTheDocument();
    expect(screen.getAllByText('100').length).toBeGreaterThan(0); // leave starts at 100
    expect(
      screen.getByText('You start at 100. Each leave request updates it.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Team leave waiting for you')).not.toBeInTheDocument();

    const workf = screen.getByRole('heading', { name: 'Workforce Status' }).closest('section')!;
    expect(
      within(workf)
        .getAllByRole('row')
        .slice(1)
        .map((r) => r.textContent),
    ).toEqual([
      'CDCal DesignDesignIn Office',
      'ZSZed SalesSalesIn Office',
      'BDBea DesignDesignNot In Yet',
      'FDFlo DesignDesignLeft for the day',
      'DDDee DesignDesignOn Leave',
    ]);
    await userEvent.click(within(workf).getByRole('button', { name: 'On Leave 1' }));
    expect(within(workf).getAllByRole('row')).toHaveLength(2);
    await userEvent.click(within(workf).getByRole('button', { name: 'In Office 2' }));
    expect(within(workf).getByText('1 person has left for the day.')).toBeInTheDocument();
  });

  it('flags the late allowance and shows the lead card', () => {
    data.today = status({ clockIn: 600, status: 'warn', result: 'LATE_ALLOWANCE' }, 3);
    renderWithApp(<DashboardPage />, { user: makeUser({ leadsDepartmentId: 'd-design' }) });

    const tiles = document.querySelector<HTMLElement>('.htiles')!;
    expect(within(tiles).getByText('Late')).toHaveClass('chip', 'warn');
    expect(within(tiles).getByText('Over, HR review')).toHaveClass('chip', 'bad');
    expect(screen.getByRole('heading', { name: 'Team leave waiting for you' })).toBeInTheDocument();
    expect(screen.getByTestId('team-leave-table')).toBeInTheDocument();
  });
});

describe('HR-family dashboard', () => {
  it('shows presence, waiting counts, the clock-in table and Coming up', async () => {
    renderWithApp(<DashboardPage />, { user: makeUser({ role: 'HR' }) });

    const tiles = document.querySelector<HTMLElement>('.htiles')!;
    expect(within(tiles).getByText('Present today').closest('.htile')).toHaveTextContent('2/4');
    expect(
      await within(tiles).findByRole('link', { name: '1 leave request waiting for you' }),
    ).toHaveAttribute('href', '/team');
    expect(within(tiles).getByRole('link', { name: '0 corrections waiting for you' })).toHaveClass(
      'zero',
    );
    expect(within(tiles).getByRole('link', { name: 'Your leave balance' })).toBeInTheDocument();

    const table = screen.getByRole('heading', { name: 'Workforce Status' }).closest('section')!;
    expect(within(table).queryByRole('link', { name: 'Open team attendance' })).toBeNull();
    expect(within(table).getByText('Showing 4 of 4 employees')).toBeInTheDocument();
    expect(within(table).getByText('Working')).toBeInTheDocument();
    expect(within(table).getByText('1h 5m so far')).toHaveClass('wk');
    expect(within(table).getByText('7h 5m')).toBeInTheDocument();
    expect(await screen.findByText('Nothing scheduled')).toBeInTheDocument();
  });

  it('shows Coming up and the leave tile to the admin, not the leave tile to the owner', async () => {
    const { unmount } = renderWithApp(<DashboardPage />, { user: makeUser({ role: 'ADMIN' }) });
    expect(await screen.findByRole('heading', { name: 'Coming up' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Your leave balance' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Workforce Status' })).toBeInTheDocument();
    unmount();

    renderWithApp(<DashboardPage />, { user: makeUser({ role: 'OWNER' }) });
    expect(screen.queryByRole('link', { name: 'Your leave balance' })).not.toBeInTheDocument();
  });
});
