import type {
  AttendanceDay,
  AttendanceMonth,
  AwardState,
  CorrectionRow,
  OfficeTime,
  OfficeTimeView,
  PersonRef,
  RosterResponse,
  TodayStatus,
} from '@repo/types';

/** Fictional fixtures typed against `@repo/types` (no real people). */
export const OT: OfficeTime = {
  effectiveFrom: '2000-01-01',
  start: 510,
  end: 1020,
  breakStart: 780,
  breakEnd: 855,
  graceMinutes: 15,
  latestArrival: 570,
  monthlyLateLimit: 2,
};

export const person = (over: Partial<PersonRef> = {}): PersonRef => ({
  id: 'u-employee',
  employeeCode: 'BLT-0001',
  fullName: 'Employee Person',
  jobTitle: 'Designer',
  role: 'EMPLOYEE',
  employmentType: 'FULL_TIME',
  trialEndsOn: null,
  departmentId: 'd-design',
  departmentName: 'Design',
  avatarFileId: null,
  joinedOn: '2024-01-01',
  ...over,
});

export const day = (over: Partial<AttendanceDay> & { date: string }): AttendanceDay => ({
  clockIn: 505,
  clockOut: 1020,
  live: false,
  workedMinutes: 440,
  status: 'ok',
  result: 'ON_TIME',
  lateNo: null,
  lateStep: null,
  exception: null,
  correction: null,
  corrected: false,
  canRequestCorrection: false,
  canMarkException: false,
  ...over,
});

export const today = (over: Partial<TodayStatus> = {}): TodayStatus => ({
  day: day({
    date: '2026-12-10',
    clockIn: null,
    clockOut: null,
    workedMinutes: null,
    status: 'none',
    result: 'NOT_CLOCKED_IN',
  }),
  officeTime: OT,
  lateCountThisMonth: 0,
  canClockIn: true,
  canClockOut: false,
  correctionToday: null,
  ...over,
});

export const award = (over: Partial<AwardState> = {}): AwardState => ({
  award: 'PERFECT_ATTENDANT',
  late: 0,
  limit: 2,
  over: false,
  gap: false,
  fixable: false,
  left: 14,
  done: 8,
  closed: false,
  lastMonth: 'TIME_CHAMPION',
  onTimeBy: 525,
  latestBy: 570,
  ...over,
});

export const month = (over: Partial<AttendanceMonth> = {}): AttendanceMonth => ({
  person: person(),
  month: '2026-12',
  firstMonth: '2026-01',
  lastMonth: '2026-12',
  start: '2026-12-01',
  end: '2026-12-10',
  days: [
    day({
      date: '2026-12-09',
      clockIn: 540,
      status: 'warn',
      result: 'LATE_ALLOWANCE',
      lateNo: 1,
      lateStep: 'Allowance used',
      canRequestCorrection: true,
    }),
    day({
      date: '2026-12-10',
      clockOut: null,
      live: true,
      workedMinutes: 95,
      canRequestCorrection: true,
    }),
  ],
  kpis: {
    onTimeDays: 1,
    daysWithClockIn: 2,
    avgFullDayMinutes: 445,
    lateCount: 1,
    limit: 2,
    correctionsWaiting: 0,
    scored: 2,
    scoredOk: 1,
    scoredLate: 1,
    leaveDays: 0,
  },
  award: award(),
  ...over,
});

export const correctionRow = (over: Partial<CorrectionRow> = {}): CorrectionRow => ({
  id: 'c-1',
  person: person(),
  date: '2026-12-09',
  kind: 'TIME',
  recordedIn: 600,
  recordedOut: 1020,
  requestedIn: 505,
  requestedOut: 1020,
  evidence: null,
  reason: 'Scanner was down.',
  appliedOn: '2026-12-09',
  canReview: true,
  reviewerLabel: 'HR',
  canMarkAsException: true,
  ...over,
});

export const roster = (over: Partial<RosterResponse> = {}): RosterResponse => ({
  date: '2026-12-10',
  previousWorkingDay: '2026-12-09',
  nextWorkingDay: null,
  isWorkingDay: true,
  kpis: { clockedIn: 1, total: 2, late: 0, onLeave: 0, notClockedIn: 1 },
  rows: [{ person: person(), day: day({ date: '2026-12-10', corrected: true }) }],
  poolSize: 2,
  ...over,
});

export const officeTimeView = (over: Partial<OfficeTimeView> = {}): OfficeTimeView => ({
  current: OT,
  upcoming: null,
  changes: [],
  ...over,
});
