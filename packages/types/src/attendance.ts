import type { IsoDate, MonthKey, Minutes, PersonRef } from './common';
import type { FileRef } from './files';
import type { Half } from './leave';

export type DayStatus = 'ok' | 'warn' | 'bad' | 'leave' | 'none';
export type DayResult =
  | 'ON_TIME'
  | 'GRACE'
  | 'LATE_ALLOWANCE'
  | 'LATE_REVIEW'
  | 'LATE' // a warn day after the monthly allowance is used up (dayChipFor, attendance.js:21)
  | 'ON_LEAVE'
  | 'EXCEPTION'
  | 'NOT_CLOCKED_IN'
  | 'NOT_EMPLOYED';

export interface OfficeTime {
  effectiveFrom: IsoDate;
  start: Minutes;
  end: Minutes;
  breakStart: Minutes;
  breakEnd: Minutes;
  graceMinutes: number;
  latestArrival: Minutes;
  monthlyLateLimit: number;
}

/** note = "Allowed by {name} ({file}): {reason}" or "Allowed by HR." (attendance.js:26) */
export interface DayException {
  note: string;
  evidence: FileRef | null;
}

export type CorrectionStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type CorrectionKind = 'TIME' | 'EXCEPTION';

export interface CorrectionSummary {
  id: string;
  kind: CorrectionKind;
  status: CorrectionStatus;
  requestedIn: Minutes | null;
  requestedOut: Minutes | null;
  decisionNote: string | null;
  approvedAsException: boolean;
}

export interface AttendanceDay {
  date: IsoDate;
  clockIn: Minutes | null;
  clockOut: Minutes | null;
  live: boolean; // today, clocked in, not out
  workedMinutes: number | null; // null without clock-in; live days count up to now
  status: DayStatus;
  result: DayResult;
  half: Half | null; // approved half day leave on a day with a clock in
  lateNo: number | null; // "Late #n"
  lateStep: string | null; // step text (§7.5)
  exception: DayException | null;
  correction: CorrectionSummary | null; // the person's correction for that day, if any
  corrected: boolean; // an approved TIME correction exists ("Corrected" chip)
  canRequestCorrection: boolean; // canCorrect, only when the actor is the person
  canMarkException: boolean; // canMarkAttendanceException for the actor
}

export interface TodayStatus {
  day: AttendanceDay;
  officeTime: OfficeTime;
  lateCountThisMonth: number;
  canClockIn: boolean;
  canClockOut: boolean;
  correctionToday: CorrectionSummary | null;
}

export type AwardName = 'PERFECT_ATTENDANT' | 'TIME_CHAMPION' | 'NONE';

export interface AwardState {
  award: AwardName;
  late: number;
  limit: number;
  over: boolean;
  gap: boolean;
  fixable: boolean;
  left: number; // remaining working days this month (award.js:14)
  done: number; // days with a clock-in (award.js:15)
  closed: boolean; // month closed and stored
  lastMonth: AwardName | null; // previous month: stored result, else computed live; null for the owner
  onTimeBy: Minutes;
  latestBy: Minutes;
}

export interface MonthKpis {
  onTimeDays: number;
  daysWithClockIn: number; // "On time this month"
  avgFullDayMinutes: number; // "Average full day"
  lateCount: number;
  limit: number; // "Late allowances"
  correctionsWaiting: number | null; // null for the owner (KPI hidden)
  scored: number;
  scoredOk: number;
  scoredLate: number; // score card / member overview
  leaveDays: number; // member overview "Leave taken"
}

export interface AttendanceMonth {
  person: PersonRef;
  month: MonthKey;
  firstMonth: MonthKey;
  lastMonth: MonthKey; // picker range
  start: IsoDate;
  end: IsoDate;
  days: AttendanceDay[]; // working days start..end, ascending (UI shows them reversed)
  kpis: MonthKpis;
  award: AwardState | null; // null for the owner
}

/** What HR can do about someone's late days this month. */
export type LateAction = 'WARN' | 'DECIDE' | 'VIEW';

export interface LateCell {
  lateThisMonth: number;
  lateAction: LateAction | null; // null without late days
}

export interface RosterRow extends LateCell {
  person: PersonRef;
  day: AttendanceDay;
}

export interface RosterResponse {
  date: IsoDate;
  previousWorkingDay: IsoDate | null;
  nextWorkingDay: IsoDate | null; // within MONTH_DAYS (current month up to today)
  isWorkingDay: boolean;
  kpis: {
    clockedIn: number;
    total: number;
    onTime: number;
    grace: number;
    late: number;
    onLeave: number;
    notClockedIn: number;
  };
  lateLimit: number;
  rows: RosterRow[]; // after filters, name order
  poolSize: number; // "Showing N of M employees"
}

export type Whereabouts = 'ON_LEAVE' | 'NOT_IN_YET' | 'LEFT' | 'IN_OFFICE';

export interface WhereaboutsRow {
  person: PersonRef;
  where: Whereabouts;
}

export interface ClockRow extends LateCell {
  person: PersonRef;
  where: Whereabouts;
  day: AttendanceDay;
}

export type WarningStatus = 'ISSUED' | 'EXPLAINED' | 'CONFIRMED' | 'WITHDRAWN';
export type WarningEventKind = 'ISSUED' | 'RESPONDED' | 'CONFIRMED' | 'WITHDRAWN' | 'READ';

export interface WarningEvent {
  kind: WarningEventKind;
  byName: string;
  on: IsoDate;
  text: string;
}

export interface AttendanceWarning {
  id: string;
  person: PersonRef;
  month: MonthKey;
  lateDays: number;
  status: WarningStatus;
  acknowledged: boolean; // the employee read the decision
  events: WarningEvent[]; // oldest first
  days: { date: IsoDate; clockIn: Minutes | null }[]; // late days of the month when it was issued
  canDecide: boolean;
}

export interface LateRow extends LateCell {
  person: PersonRef;
  lateThisYear: number;
  lastLateDay: IsoDate | null;
  step: { kind: 'ok' | 'warn' | 'bad' | 'neutral'; text: string };
  warningDue: boolean; // the policy asks for a warning now
  warningOpen: boolean;
}

/** Team attendance → Late arrivals. */
export interface LateOverview {
  limit: number;
  warnFrom: number; // late days in a month that ask for a formal warning
  rows: LateRow[];
  warnings: AttendanceWarning[]; // newest first
}

/** One person's late days and warnings this year. */
export interface LateRecord {
  person: PersonRef;
  limit: number;
  warnFrom: number;
  lateThisMonth: number;
  lateThisYear: number;
  managerName: string | null;
  canWarn: boolean;
  warnings: AttendanceWarning[]; // newest first
  days: { day: AttendanceDay; lateBy: number }[]; // newest first; minutes after the start
}

export interface IssueWarningRequest {
  userId: string;
  message: string;
}

export interface DecideWarningRequest {
  confirm: boolean;
  note: string | null; // required to withdraw
}

export interface RespondWarningRequest {
  text: string;
}

export interface MonthlyCounts {
  onTime: number;
  grace: number;
  late: number;
  noClockIn: number;
  onLeave: number;
}

/** Monthly attendance of everyone the caller can look up. */
export interface MonthlyAttendance {
  month: MonthKey;
  firstMonth: MonthKey;
  lastMonth: MonthKey;
  lateLimit: number;
  rows: { person: PersonRef; counts: MonthlyCounts | null }[]; // null = not employed yet
}

export interface CorrectionHistoryRow {
  id: string;
  person: PersonRef;
  date: IsoDate;
  type: 'Time correction' | 'Exception' | 'Exception by HR';
  recorded: string;
  requested: string;
  decision: 'APPROVED' | 'REJECTED';
  decidedByName: string | null;
  decidedOn: IsoDate | null;
  note: string | null;
}

/** Rows of the attendance CSV, without the header. */
export interface AttendanceExport {
  month: MonthKey;
  rows: string[][];
}

export interface CorrectionRow {
  id: string;
  person: PersonRef;
  date: IsoDate;
  kind: CorrectionKind;
  recordedIn: Minutes | null;
  recordedOut: Minutes | null;
  requestedIn: Minutes | null;
  requestedOut: Minutes | null;
  evidence: FileRef | null;
  reason: string;
  appliedOn: IsoDate;
  canReview: boolean;
  reviewerLabel: 'HR' | 'Admin' | 'Owner';
  canMarkAsException: boolean; // approve dialog checkbox: TIME kind and the day is excusable
}

export interface CreateCorrectionRequest {
  date: IsoDate;
  kind: CorrectionKind;
  clockIn?: Minutes;
  clockOut?: Minutes | null;
  reason: string;
  evidenceFileId?: string | null;
}

export interface ApproveCorrectionRequest {
  note?: string | null;
  asException?: boolean;
}

export interface RejectCorrectionRequest {
  reason: string;
}

export interface CreateAttendanceExceptionRequest {
  userId: string;
  date: IsoDate;
  reason: string;
  evidenceFileId?: string | null;
}

export interface OfficeTimeChange {
  id: string;
  setting: string;
  before: string;
  after: string;
  startsOn: IsoDate;
  changedByName: string;
}

/** changes [] unless canManage */
export interface OfficeTimeView {
  current: OfficeTime;
  upcoming: OfficeTime | null;
  changes: OfficeTimeChange[];
}

export interface SaveOfficeTimeRequest {
  start: Minutes;
  end: Minutes;
  graceMinutes: number;
  latestArrival: Minutes;
  monthlyLateLimit: number;
  startsOn: IsoDate;
}
