import type { IsoDate, MonthKey, Minutes, PersonRef } from './common';
import type { FileRef } from './files';

export type DayStatus = 'ok' | 'warn' | 'bad' | 'leave' | 'none';
export type DayResult =
  | 'ON_TIME'
  | 'GRACE'
  | 'LATE_ALLOWANCE'
  | 'LATE_REVIEW'
  | 'LATE' // a warn day after the monthly allowance is used up (dayChipFor, attendance.js:21)
  | 'ON_LEAVE'
  | 'HALF_DAY_LEAVE'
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

export interface RosterRow {
  person: PersonRef;
  day: AttendanceDay;
}

export interface RosterResponse {
  date: IsoDate;
  previousWorkingDay: IsoDate | null;
  nextWorkingDay: IsoDate | null; // within MONTH_DAYS (current month up to today)
  isWorkingDay: boolean;
  kpis: { clockedIn: number; total: number; late: number; onLeave: number; notClockedIn: number };
  rows: RosterRow[]; // after filters, name order
  poolSize: number; // "Showing N of M employees"
}

export type Whereabouts = 'ON_LEAVE' | 'NOT_IN_YET' | 'LEFT' | 'IN_OFFICE';

export interface WhereaboutsRow {
  person: PersonRef;
  where: Whereabouts;
}

export interface ClockRow {
  person: PersonRef;
  where: Whereabouts;
  day: AttendanceDay;
}

export interface LateFollowUp {
  person: PersonRef;
  lateCount: number;
  step: string;
  severe: boolean;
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
