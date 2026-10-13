import type {
  AttendanceCurve,
  AttendanceReport,
  AttendanceScore,
  CurveDay,
  EmployeeDashboard,
  LeaveRequest,
  LeaveScore,
  ScoreCriterion,
  ScoreCriterionLine,
  TodayMember,
  TodayOverview,
  EmployeeType,
  LateArrivalsToday,
  LeaveType,
  Role,
  SessionUser,
  TeamDashboard,
} from '@repo/types';
import { effectivePermissions } from '@repo/types';
import { vi } from 'vitest';

/**
 * A stand-in for the API, built from the real published contracts.
 *
 * Typing the fixtures as `@repo/types` rather than as loose objects is the point: if the
 * server changes a field, these stop compiling, so the front end cannot drift away from
 * the contract without the test suite noticing.
 */

export function buildUser(role: Role, overrides: Partial<SessionUser> = {}): SessionUser {
  return {
    // Resolved the way the server resolves it for an account nobody has adjusted -- the
    // role's defaults plus whatever they imply, rather than the raw bundle. The difference is
    // real: `leave:approve` implies the team-scoped capability the approval screens are
    // guarded by, and a fixture carrying only the bundle would hide them from HR.
    // A test about a granted or revoked capability overrides the list directly.
    permissions: effectivePermissions(role, []),
    id: '11111111-1111-4111-8111-111111111111',
    employeeId: 'EMP-0002',
    employeeCode: 'BLT-0002',
    employeeTypeId: null,
    employeeTypeName: null,
    employmentDurationMonths: null,
    employmentPeriodEndDate: null,
    annualLeaveEligibleFrom: null,
    // Not connected by default: the reminders are opt-in, and a fixture that arrived
    // connected would let a screen assume everybody is.
    telegramLinked: false,
    telegramUsername: null,
    firstName: 'Imran',
    lastName: 'Hossain',
    fullName: 'Imran Hossain',
    email: 'imran.hossain@blinto.co',
    phone: '+880 1700 000001',
    designation: 'UI/UX Designer',
    department: 'Design',
    departmentId: '22222222-2222-4222-8222-222222222222',
    designationId: '33333333-3333-4333-8333-333333333333',
    // Nobody named, so their leave goes to HR -- which is where an organisation starts and
    // where most of it stays. The tests about a manager set one themselves.
    managerUserId: null,
    managerName: null,
    avatarUrl: null,
    joinedOn: '2024-03-30',
    role,
    status: 'ACTIVE',
    shiftStartTime: '08:30:00',
    mustChangePassword: false,
    hasPassword: true,
    hasGoogle: false,
    // Current staff by default. A test covering the removed-employee views overrides it.
    deletedAt: null,
    lastLoginAt: '2026-08-18T02:30:00.000Z',
    createdAt: '2024-03-30T00:00:00.000Z',
    ...overrides,
  };
}

/**
 * The two kinds of employment the employment form behaves differently for.
 *
 * A permanent type derives no period of its own, so it is the one that asks when a probation
 * ended; a probation derives its end from a duration, so it asks for months instead. Both are
 * here because the interesting assertions are about which field appears.
 */
export const EMPLOYEE_TYPES: EmployeeType[] = [
  {
    id: 'aaaaaaa1-1111-4111-8111-111111111111',
    name: 'Full-Time',
    description: 'Permanent staff.',
    annualLeaveEligible: true,
    eligibleAfterPeriod: false,
    requiresDuration: false,
    displayOrder: 1,
    isActive: true,
  },
  {
    id: 'aaaaaaa2-2222-4222-8222-222222222222',
    name: 'Probation',
    description: 'Earns annual leave once probation ends.',
    annualLeaveEligible: true,
    eligibleAfterPeriod: true,
    requiresDuration: true,
    displayOrder: 2,
    isActive: true,
  },
];

export const LEAVE_TYPES: LeaveType[] = [
  {
    id: '44444444-4444-4444-8444-444444444444',
    code: 'ANNUAL',
    name: 'Annual Leave',
    description: null,
    isPaid: true,
    defaultDays: 15,
    // Null: annual leave is the same for everybody who is eligible for it at all.
    probationDefaultDays: null,
    requiresAttachment: false,
    color: '#0048b5',
    displayOrder: 1,
    isActive: true,
    accrualWorkingDays: null,
    autoApproval: 'BY_NOTICE',
    policyTiers: [{ upToDays: 5, noticeDays: 21 }],
    requiresHandover: true,
  },
];

/**
 * The policy fields a request carries, at their "nothing happened" values.
 *
 * Spread into every request fixture so that a test about cancellation does not have to
 * know the notice policy exists, and a new field on the contract breaks exactly one place.
 */
export const LEAVE_REQUEST_POLICY_DEFAULTS = {
  policyVerdict: 'NOT_ASSESSED',
  outOfPolicyReason: null,
  autoApproved: false,
  handover: null,
  proposal: null,
  manager: null,
} as const satisfies Partial<LeaveRequest>;

/** An approved request with something on every policy line, for the leave-page tests. */
export function buildLeaveRequest(overrides: Partial<LeaveRequest> = {}): LeaveRequest {
  return {
    id: 'aaaaaaaa-1111-4aaa-8aaa-aaaaaaaaaaaa',
    employee: {
      id: '11111111-1111-4111-8111-111111111111',
      employeeId: 'EMP-0002',
      employeeCode: 'BLT-0002',
      firstName: 'Imran',
      lastName: 'Hossain',
      fullName: 'Imran Hossain',
      designation: 'UI/UX Designer',
      department: 'Design',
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
    status: 'APPROVED',
    appliedAt: '2026-09-01T04:00:00.000Z',
    reviewedBy: null,
    reviewedAt: '2026-09-01T04:00:00.000Z',
    reviewComment: null,
    cancellation: null,
    days: [],
    ...LEAVE_REQUEST_POLICY_DEFAULTS,
    policyVerdict: 'IN_POLICY',
    autoApproved: true,
    handover: { done: false, markedBy: null, markedAt: null },
    ...overrides,
  };
}

/**
 * Today's late arrivals, as the server sends them to somebody allowed to see them.
 *
 * Deliberately somebody other than the colleague on the workforce board: the two panels are
 * independent, and reusing one person would let a test pass while the page rendered the same
 * list twice.
 */
export function buildLateToday(): LateArrivalsToday {
  return {
    date: '2026-08-18',
    monthLabel: 'August 2026',
    items: [
      {
        employee: {
          id: '66666666-6666-4666-8666-666666666666',
          employeeId: 'EMP-0004',
          employeeCode: 'BLT-0004',
          firstName: 'Mukta',
          lastName: 'Rahman',
          fullName: 'Mukta Rahman',
          designation: 'QA Engineer',
          department: 'Engineering',
          avatarUrl: null,
        },
        clockInAt: '2026-08-18T03:08:00.000Z',
        minutesLate: 18,
        lateDaysThisMonth: 3,
      },
    ],
  };
}

/**
 * The employee dashboard as it reaches the given role.
 *
 * The role is a parameter because the payload genuinely differs by role: the server sends
 * `lateToday` only to whoever may read other people's attendance, and null to everybody
 * else. A fixture that always carried the panel would let the client keep rendering it for
 * employees and no test would notice.
 */
export function buildDashboard(role: Role = 'EMPLOYEE'): EmployeeDashboard {
  return {
    today: {
      date: '2026-08-18',
      presence: 'CLOCKED_IN',
      attendanceStatus: 'ON_TIME',
      firstClockInAt: '2026-08-18T02:30:00.000Z',
      lastClockOutAt: null,
      workedSeconds: 26_580,
      minutesLate: null,
      shiftStartTime: '08:30:00',
      sessions: [],
    },
    balances: [
      {
        leaveTypeId: LEAVE_TYPES[0]!.id,
        leaveTypeName: 'Annual Leave',
        leaveTypeCode: 'ANNUAL',
        color: '#0048b5',
        leaveYear: 2026,
        allocated: 15,
        // No allowance set by hand: the balance follows the leave type, which is the
        // ordinary case. The tests about an override set it themselves.
        manualAllocated: null,
        carriedForward: 0,
        used: 2,
        // Nothing carried in from before the system: the interesting case is overridden by
        // the tests that are about it.
        openingUsed: 0,
        reserved: 0,
        adjustments: 0,
        remaining: 13,
        // A granted type, matching the leave type above. The earned variant is exercised by
        // the entitlement service's own tests.
        entitlement: null,
      },
    ],
    lastWorkingDays: [
      {
        id: 'day-1',
        attendanceDate: '2026-08-18',
        firstClockInAt: '2026-08-18T02:30:00.000Z',
        lastClockOutAt: null,
        attendanceStatus: 'ON_TIME',
        totalWorkSeconds: 26_580,
        requiresReview: false,
        note: null,
        unauthorizedAbsence: null,
      },
    ],
    workforce: {
      presentCount: 1,
      onLeaveCount: 0,
      totalCount: 2,
      members: [
        {
          employee: {
            id: '55555555-5555-4555-8555-555555555555',
            employeeId: 'EMP-0003',
            employeeCode: 'BLT-0003',
            firstName: 'Abu',
            lastName: 'Sayem',
            fullName: 'Abu Sayem',
            designation: 'Backend Developer',
            department: 'Engineering',
            avatarUrl: null,
          },
          presence: 'CLOCKED_IN',
          firstClockInAt: '2026-08-18T02:45:00.000Z',
          leaveTypeName: null,
        },
      ],
    },
    lateToday: role === 'EMPLOYEE' ? null : buildLateToday(),
    // A configured organisation has quotations seeded, so the fixture carries one. The test
    // about an unseeded database overrides it to null.
    quote: { author: 'Steve Jobs', text: 'The only way to do great work is to love what you do.' },
  };
}

/**
 * Today across the workforce, as the server sends it to somebody who may read everybody's
 * attendance.
 *
 * Deliberately not a tidy day: one person still working, one who has clocked out and is
 * still present, one away, one missing. The interesting assertions are all about the
 * difference between those, and a fixture where everybody is simply "in" would let the panel
 * collapse them and no test would notice.
 */
/**
 * The instants the fixture clocks people in and out at.
 *
 * Exported so a test asserting what a row says can format them with the same helper the row
 * uses. A literal "8:30 am" in a test would be an assertion about the machine's timezone --
 * true here, false on CI, where the same instant reads 2:30 am.
 */
export const CLOCKED_IN_AT = '2026-08-18T02:30:00.000Z';
export const CLOCKED_OUT_AT = '2026-08-18T11:30:00.000Z';

/**
 * A score with something on every line, so a card that quietly drops one is caught.
 *
 * Four late against an allowance of two and one unexplained absence is the policy's own
 * worked example: 100 - (2 x 10) - (1 x 20) = 60.
 */
export function buildAttendanceScore(overrides: Partial<AttendanceScore> = {}): AttendanceScore {
  return {
    employee: {
      id: '11111111-1111-4111-8111-111111111111',
      employeeId: 'EMP-0002',
      employeeCode: 'BLT-0002',
      firstName: 'Imran',
      lastName: 'Hossain',
      fullName: 'Imran Hossain',
      designation: 'UI/UX Designer',
      department: 'Design',
      avatarUrl: null,
    },
    month: '2026-08',
    score: 60,
    // Nothing adjusted by default: the calculation and the score agree.
    calculatedScore: 60,
    adjusted: false,
    criteria: [criterionLine('EXCESS_LATE', 2, 10), criterionLine('UNAUTHORIZED_ABSENCE', 1, 20)],
    lateCount: 4,
    excessLateCount: 2,
    unauthorizedAbsenceCount: 1,
    countedFrom: '2026-08-01',
    freeLateAllowance: 2,
    ...overrides,
  };
}

/**
 * Imran's October so far, 1st to 9th: on time, a late Monday, a weekend, a day's leave, an
 * absence -- one of everything the wave draws.
 */
export function buildAttendanceCurve(overrides: Partial<AttendanceCurve> = {}): AttendanceCurve {
  const day = (date: string, status: CurveDay['status'], note: string | null = null): CurveDay => ({
    date,
    status,
    clockInAt: status === 'ON_TIME' || status === 'LATE' ? `${date}T03:00:00.000Z` : null,
    note,
  });

  return {
    employee: buildAttendanceScore().employee,
    period: 'THIS_MONTH',
    from: '2026-10-01',
    to: '2026-10-09',
    step: 'WEEK',
    days: [
      day('2026-10-01', 'ON_TIME'),
      day('2026-10-02', 'ON_TIME'),
      day('2026-10-03', 'OFF'),
      day('2026-10-04', 'OFF'),
      day('2026-10-05', 'LATE'),
      day('2026-10-06', 'ON_TIME'),
      day('2026-10-07', 'LEAVE', 'Casual Leave'),
      day('2026-10-08', 'ABSENT'),
      day('2026-10-09', 'NOT_COUNTED'),
    ],
    buckets: [
      {
        key: '2026-10-01',
        from: '2026-10-01',
        to: '2026-10-04',
        counts: { onTime: 2, late: 0, absent: 0, leave: 0 },
      },
      {
        key: '2026-10-05',
        from: '2026-10-05',
        to: '2026-10-09',
        counts: { onTime: 1, late: 1, absent: 1, leave: 1 },
      },
    ],
    totals: { onTime: 3, late: 1, absent: 1, leave: 1 },
    ...overrides,
  };
}

/** A company of two in two departments, for the Attendance Reports page. */
export function buildAttendanceReport(overrides: Partial<AttendanceReport> = {}): AttendanceReport {
  const imran = buildAttendanceScore().employee;
  const mukta = {
    ...imran,
    id: '22222222-2222-4222-8222-222222222222',
    employeeId: 'EMP-0003',
    employeeCode: 'BLT-0003',
    firstName: 'Mukta',
    lastName: 'Rahman',
    fullName: 'Mukta Rahman',
    department: 'Engineering',
  };

  return {
    period: 'THIS_MONTH',
    from: '2026-10-01',
    to: '2026-10-09',
    step: 'WEEK',
    employeeCount: 2,
    totals: { onTime: 10, late: 4, absent: 1, leave: 1 },
    buckets: buildAttendanceCurve().buckets,
    departments: [
      {
        departmentId: 'dep-design',
        name: 'Design',
        employeeCount: 1,
        counts: { onTime: 6, late: 0, absent: 0, leave: 1 },
      },
      {
        departmentId: 'dep-eng',
        name: 'Engineering',
        employeeCount: 1,
        counts: { onTime: 4, late: 4, absent: 1, leave: 0 },
      },
    ],
    employees: [
      { employee: imran, counts: { onTime: 6, late: 0, absent: 0, leave: 1 }, onTimeRate: 100 },
      { employee: mukta, counts: { onTime: 4, late: 4, absent: 1, leave: 0 }, onTimeRate: 44 },
    ],
    ...overrides,
  };
}

/**
 * One deduction on a score as calculated: `count` of them at `pointsEach`. Pass `now` for
 * one an administrator has adjusted.
 */
export function criterionLine<C extends ScoreCriterion>(
  criterion: C,
  count: number,
  pointsEach: number,
  now?: { count: number; deduction: number },
): ScoreCriterionLine<C> {
  return {
    criterion,
    calculatedCount: count,
    calculatedDeduction: count * pointsEach,
    count: now?.count ?? count,
    deduction: now?.deduction ?? count * pointsEach,
    pointsEach,
    adjusted: now !== undefined,
  };
}

/**
 * A leave score worked from the policy's own example: three approved days, one late request,
 * one missing handover, nothing taken without approval -- 100 - 10 - 10 = 80.
 */
export function buildLeaveScore(overrides: Partial<LeaveScore> = {}): LeaveScore {
  return {
    employee: {
      id: '11111111-1111-4111-8111-111111111111',
      employeeId: 'EMP-0002',
      employeeCode: 'BLT-0002',
      firstName: 'Imran',
      lastName: 'Hossain',
      fullName: 'Imran Hossain',
      designation: 'UI/UX Designer',
      department: 'Design',
      avatarUrl: null,
    },
    month: '2026-08',
    score: 80,
    calculatedScore: 80,
    adjusted: false,
    criteria: [
      criterionLine('OUT_OF_POLICY_REQUEST', 1, 10),
      criterionLine('MISSING_HANDOVER', 1, 10),
      criterionLine('UNAPPROVED_LEAVE', 0, 20),
    ],
    outOfPolicyRequestCount: 1,
    missingHandoverCount: 1,
    unapprovedLeaveCount: 0,
    approvedDays: 3,
    ...overrides,
  };
}

export function buildTodayMember(
  name: string,
  state: TodayMember['state'],
  overrides: Partial<TodayMember> = {},
): TodayMember {
  const [firstName = '', lastName = ''] = name.split(' ');

  return {
    employee: {
      id: `today-${name.replace(/\s/g, '-').toLowerCase()}`,
      employeeId: null,
      employeeCode: null,
      firstName,
      lastName,
      fullName: name,
      designation: 'Engineer',
      department: 'Engineering',
      avatarUrl: null,
    },
    state,
    firstClockInAt: state === 'STILL_IN' || state === 'LEFT' ? CLOCKED_IN_AT : null,
    lastClockOutAt: state === 'LEFT' ? CLOCKED_OUT_AT : null,
    leaveTypeName: state === 'ON_LEAVE' ? 'Annual Leave' : null,
    late: false,
    minutesLate: null,
    shiftStartTime: '08:30',
    ...overrides,
  };
}

export function buildTodayOverview(overrides: Partial<TodayOverview> = {}): TodayOverview {
  const members = overrides.members ?? [
    buildTodayMember('Rafsan Zahid', 'STILL_IN'),
    buildTodayMember('Nadia Islam', 'LEFT'),
    buildTodayMember('Tanvir Alam', 'STILL_IN', { late: true, minutesLate: 22 }),
    buildTodayMember('Sadia Karim', 'ON_LEAVE'),
    buildTodayMember('Rezaul Haque', 'NOT_CHECKED_IN'),
  ];

  return {
    date: '2026-08-18',
    holidayName: null,
    counts: {
      expected: 4,
      present: 3,
      stillIn: 2,
      left: 1,
      onLeave: 1,
      late: 1,
      notCheckedIn: 1,
    },
    members,
    attention: { missing: [], reviewCount: 0, signupCount: 0 },
    ...overrides,
  };
}

export function buildTeamDashboard(): TeamDashboard {
  const dashboard = buildDashboard('HR');

  return {
    metrics: { headCount: 15, presentToday: 12, pendingLeaves: 4 },
    pendingLeaveRequests: [],
    workforce: dashboard.workforce,
    lateToday: buildLateToday(),
  };
}

/**
 * The URL a recorded `fetch` call was given, as a string.
 *
 * Here rather than in each test because the client builds a `URL` object, not a string: a
 * plain `typeof url === 'string'` check matches nothing and the assertion built on it passes
 * by never looking at anything.
 */
export function requestedUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input;
  }

  return input instanceof URL ? input.href : input.url;
}

/** Marks a mocked route as failing, so a test can exercise what a screen does about it. */
const FAILURE = Symbol('mock-failure');

interface MockFailure {
  [FAILURE]: true;
  status: number;
  code: string;
}

/**
 * A route that answers with an error rather than a payload.
 *
 * Needed because the default routes are merged in, so leaving one out of `routes` does not
 * make it fail -- it makes it succeed with whatever the default says. A screen's behaviour
 * when a call fails is behaviour like any other, and it cannot be tested by omission.
 */
export function failsWith(status: number, code = 'REQUEST_FAILED'): MockFailure {
  return { [FAILURE]: true, status, code };
}

function asFailure(value: unknown): MockFailure | null {
  return typeof value === 'object' && value !== null && FAILURE in value
    ? (value as MockFailure)
    : null;
}

export interface MockOptions {
  /** Null makes `/auth/me` answer 401, which is what a signed-out visitor sees. */
  user?: SessionUser | null;
  /** Extra routes, keyed by the path after `/api/v1`. */
  routes?: Record<string, unknown>;
}

/**
 * Installs a `fetch` that answers the endpoints the screens call.
 *
 * Matching on the path after `/api/v1` keeps the mock honest about the URLs the client
 * actually builds: a typo in a route in `data/api.ts` falls through to the 404 branch
 * and fails the test rather than being quietly absorbed.
 */
export function mockApi(options: MockOptions = {}): void {
  const user = options.user === undefined ? buildUser('EMPLOYEE') : options.user;

  const routes: Record<string, unknown> = {
    '/auth/me': user,
    // Keyed off the signed-in role, exactly as the server keys it.
    '/dashboard/me': buildDashboard(user?.role ?? 'EMPLOYEE'),
    '/dashboard/team': buildTeamDashboard(),
    '/attendance/workforce': buildDashboard().workforce,
    '/attendance/score': buildAttendanceScore(),
    '/attendance/curve/me': buildAttendanceCurve(),
    '/attendance/reports': buildAttendanceReport(),
    // Only ever fetched by somebody who may read everybody's attendance; the tests about
    // who that is override it or assert the request was never made.
    '/attendance/today': buildTodayOverview(),
    '/leave/balances/me': buildDashboard().balances,
    '/leave/requests': { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 },
    '/leave/requests/pending': [],
    // Nothing, in the shape the cards above the history read. A test about the cards fills it.
    '/leave/requests/summary': {
      total: 0,
      byOutcome: {
        PENDING: 0,
        AUTO_APPROVED: 0,
        APPROVED: 0,
        REJECTED: 0,
        CANCELLED: 0,
        WITHDRAWN: 0,
      },
    },
    '/configuration/leave-types': LEAVE_TYPES,
    '/configuration/employee-types': EMPLOYEE_TYPES,
    // Reminders on, with a bot configured: the interesting screens are the ones that say
    // what will be sent, and the off and unconfigured states are overridden per test.
    '/configuration/reminders': {
      enabled: true,
      clockInReminderMinutes: 30,
      clockOutReminderMinutes: 30,
      telegramConfigured: true,
      telegramBotUsername: 'blinto_hrms_bot',
      telegramTokenManaged: true,
      clockAlertsEnabled: true,
      // No group by default: posting every arrival into a shared chat is something an
      // organisation opts into, so the fixture should not assume it.
      telegramGroupTitle: null,
      // Nor a leave group: the summary is opted into the same way, and a fixture that
      // arrived connected would let a screen assume every organisation has one.
      telegramLeaveGroupTitle: null,
      // Nor an announcement group, for the same reason.
      telegramAnnouncementGroupTitle: null,
      // Nor a team group: inviting everybody into a chat is opted into as well.
      telegramTeamGroupTitle: null,
      teamGroupWelcomeTemplate: null,
      teamGroupDirectWelcomeTemplate: null,
    },
    // Nobody is being onboarded unless a test says so -- which is what every employee who was
    // here before onboarding existed looks like.
    '/onboarding/me': { onboarding: null },
    '/onboarding': [],
    '/integrations/telegram/team-group/me': {
      state: 'NOT_CONFIGURED',
      groupTitle: null,
      inviteLink: null,
      inviteExpiresAt: null,
      joinedAt: null,
    },
    // The dashboard's two feeds, empty: the tests about either fill them.
    '/announcements/feed': [],
    '/calendar/events': { items: [], total: 0, page: 1, pageSize: 3, totalPages: 1 },
    '/configuration/departments': [],
    '/configuration/designations': [],
    '/users': { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 },
    // The unpaged picker list. Empty by default; the tests about a dropdown fill it.
    '/users/directory': [],
    ...options.routes,
  };

  vi.stubGlobal(
    'fetch',
    vi.fn((input: string | URL) => {
      const path = new URL(String(input), 'http://localhost').pathname.replace('/api/v1', '');

      if (path === '/auth/login') {
        return jsonResponse(200, { user: user ?? buildUser('EMPLOYEE'), expiresIn: 900 });
      }

      if (path === '/auth/me' && !user) {
        return jsonResponse(401, {
          statusCode: 401,
          code: 'MISSING_ACCESS_TOKEN',
          message: 'Authentication required.',
        });
      }

      if (path in routes) {
        const failure = asFailure(routes[path]);

        return failure
          ? jsonResponse(failure.status, {
              statusCode: failure.status,
              code: failure.code,
              message: `Mocked failure for ${path}`,
            })
          : jsonResponse(200, routes[path]);
      }

      return jsonResponse(404, {
        statusCode: 404,
        code: 'NOT_FOUND',
        message: `No mock for ${path}`,
      });
    }),
  );
}

function jsonResponse(status: number, body: unknown): Promise<Response> {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}
