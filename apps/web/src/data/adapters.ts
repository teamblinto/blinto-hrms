import type {
  LifecycleStatus,
  Announcement as ApiAnnouncement,
  AttendanceDay,
  AttendanceStatus,
  CalendarEntry as ApiCalendarEntry,
  LeaveBalance as ApiLeaveBalance,
  LeaveRequest as ApiLeaveRequest,
  PersonSummary,
  PresenceState,
  WorkforceMemberStatus,
  Role as ApiRole,
  SessionUser,
  TodayAttendance,
  WorkforceStatus,
} from '@repo/types';

import type {
  Announcement,
  AttendanceState,
  CalendarEvent,
  CalendarEventKind,
  ArrivalVerdict,
  CurrentUser,
  LeaveBalance,
  LeaveRequest,
  Lifecycle,
  Person,
  RequestStatus,
  Role,
  TeamLeaveRequest,
  TodayStatus,
  UpcomingEvent,
  WorkforceMember,
  WorkingDay,
} from './types';

import { formatClockTime, formatDurationFromSeconds, formatInstantTime } from '@/lib/format';

/**
 * Translates API responses into the shapes the screens already render.
 *
 * The two vocabularies differ in small ways -- the API says `fullName` and `ADMIN`, the
 * interface says `name` and `admin` -- and this is the single place that reconciles them.
 * Keeping the boundary here meant the screens did not have to change when the fixtures
 * were replaced by real data, and it is the one file to revisit if the wire contract
 * moves.
 */

export function toRole(role: ApiRole): Role {
  return role.toLowerCase() as Role;
}

/** Formats an ISO instant as the local wall-clock time the designs show. */
export function toClockTime(iso: string | null): string | null {
  return iso ? formatInstantTime(iso) : null;
}

/** `7h 23m`, matching the "Working Hours" line on the dashboard. */
export function toDuration(seconds: number): string {
  return formatDurationFromSeconds(seconds);
}

export function toCurrentUser(user: SessionUser): CurrentUser {
  return {
    id: user.id,
    name: user.fullName,
    firstName: user.firstName,
    lastName: user.lastName,
    title: user.designation ?? '',
    ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
    role: toRole(user.role),
    /*
     * The company's own identifier, as HR entered it -- not the generated `BLT-0007` code,
     * which is retained in the database and deliberately never shown.
     *
     * No `#` prefix any more. The old value was a code this application invented and the
     * prefix marked it as one; this is the number the company already uses, and decorating
     * it would misquote it.
     *
     * A dash means nobody has entered one. That happens on an account created before the
     * field existed, and falling back to the generated code would be worse than the gap: it
     * would present a number nobody chose as though it were the company's own.
     */
    employeeId: user.employeeId ?? '—',
    email: user.email,
    phone: user.phone ?? '',
    department: user.department ?? '',
    managerUserId: user.managerUserId,
    managerName: user.managerName,
    // The banner renders "Shift start at: 08:30 am"; the API sends `08:30:00`.
    shiftStart: toShiftLabel(user.shiftStartTime),
    mustChangePassword: user.mustChangePassword,
    hasPassword: user.hasPassword,
    hasGoogle: user.hasGoogle,
    telegramLinked: user.telegramLinked,
    telegramUsername: user.telegramUsername,
    permissions: user.permissions,
  };
}

function toShiftLabel(time: string | null): string {
  // Unpadded now: this was the one place that wrote `08:30 am` while the dialogs wrote
  // `8:30 am` for the same kind of value.
  return time ? formatClockTime(time) : '—';
}

export function toPerson(person: PersonSummary): Person {
  return {
    id: person.id,
    name: person.fullName,
    title: person.designation ?? '',
    ...(person.avatarUrl ? { avatarUrl: person.avatarUrl } : {}),
  };
}

/**
 * The three verdicts the shift policy can reach about an arrival.
 *
 * Every other status a day can carry -- absent, on leave, a holiday -- is not an arrival at
 * all and falls through to `unknown`, which is why this is a partial map and not a total one.
 */
const ARRIVAL_VERDICT: Partial<Record<AttendanceStatus, ArrivalVerdict>> = {
  ON_TIME: 'on-time',
  BUFFER: 'grace',
  LATE: 'late',
};

export function toTodayStatus(today: TodayAttendance): TodayStatus {
  return {
    workingHours: toDuration(today.workedSeconds),
    active: today.presence === 'CLOCKED_IN',
    checkInAt: toClockTime(today.firstClockInAt),
    checkOutAt: toClockTime(today.lastClockOutAt),
    arrival: (today.attendanceStatus ? ARRIVAL_VERDICT[today.attendanceStatus] : null) ?? 'unknown',
    minutesLate: today.minutesLate,
  };
}

/**
 * The balance card shows remaining days as the large number, with the entitlement as the
 * denominator -- `13/15`, alongside `Used 2`. The bar fills by what has been consumed.
 *
 * Only approved leave counts as used. A request still awaiting a decision leaves both the
 * figure and the bar untouched, so nothing appears to have been taken until it actually
 * has been.
 */
export function toLeaveBalance(balance: ApiLeaveBalance): LeaveBalance {
  return {
    kind: balance.leaveTypeCode.toLowerCase() as LeaveBalance['kind'],
    label: balance.leaveTypeName,
    remaining: balance.remaining,
    used: balance.used,
    pending: balance.reserved,
    total: balance.allocated + balance.carriedForward + balance.adjustments,
    accent: balance.color,
    entitlement: balance.entitlement
      ? {
          eligibleFrom: balance.entitlement.eligibilityStartDate,
          eligibleWorkingDays: balance.entitlement.eligibleWorkingDays,
          perDays: balance.entitlement.cycleWorkingDays,
          prorated: balance.entitlement.prorated,
        }
      : null,
  };
}

const PRESENCE_STATE: Record<PresenceState, AttendanceState> = {
  CLOCKED_IN: 'clocked-in',
  CLOCKED_OUT: 'clocked-out',
  ON_LEAVE: 'on-leave',
  NOT_STARTED: 'not-started',
};

/**
 * How present somebody is, smallest first.
 *
 * The board answers "who is here right now", so the people who are answer it first. Ordered
 * by name alone, the two colleagues actually in the office sat wherever the alphabet put
 * them, among thirty who were not.
 *
 * Past the top it is a descending scale of how much of the day somebody has been here for:
 * in now, in earlier and gone home, away for a known reason, not in at all.
 */
const PRESENCE_ORDER: Record<PresenceState, number> = {
  CLOCKED_IN: 0,
  CLOCKED_OUT: 1,
  ON_LEAVE: 2,
  NOT_STARTED: 3,
};

/** The line under the name: when they arrived, or why they are not here. */
function presenceDetail(member: WorkforceMemberStatus): string {
  if (member.presence === 'ON_LEAVE') {
    return member.leaveTypeName ?? 'On leave';
  }

  if (member.presence === 'NOT_STARTED') {
    return 'Not in yet';
  }

  return toClockTime(member.firstClockInAt) ?? '—';
}

export function toWorkforceMembers(workforce: WorkforceStatus): WorkforceMember[] {
  return (
    [...workforce.members]
      /*
       * Copied before sorting, because the array belongs to the query cache and sorting in
       * place would reorder it for every other reader of the same data.
       *
       * The sort is stable, so people sharing a presence keep the order the server sent
       * them in, which is by first name.
       */
      .sort((left, right) => PRESENCE_ORDER[left.presence] - PRESENCE_ORDER[right.presence])
      .map((member) => ({
        ...toPerson(member.employee),
        state: PRESENCE_STATE[member.presence],
        detail: presenceDetail(member),
      }))
  );
}

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short' });
const DAY_MONTH = new Intl.DateTimeFormat('en-US', { month: 'short', day: '2-digit' });

export function toWorkingDay(day: AttendanceDay): WorkingDay {
  const date = new Date(`${day.attendanceDate}T12:00:00Z`);

  return {
    weekday: WEEKDAY.format(date),
    dateLabel: DAY_MONTH.format(date),
    // Carried through as well: a formatted label is a poor React key -- two months both
    // have a "Jun 30"-shaped day -- and comparing days needs the real value.
    isoDate: day.attendanceDate,
    clockIn: toClockTime(day.firstClockInAt) ?? '—',
    clockOut: toClockTime(day.lastClockOutAt) ?? '—',
    status:
      day.attendanceStatus === 'ABSENT'
        ? 'Absent'
        : day.attendanceStatus === 'ON_LEAVE'
          ? 'Leave'
          : 'Present',
  };
}

export const STATUS_BY_API: Record<string, RequestStatus> = {
  APPROVED: 'approved',
  PENDING: 'pending',
  DRAFT: 'pending',
  // Approved leave the employee has asked to undo, waiting on HR. Its own state rather than
  // "pending": the days are still spent and the person is still expected to be away.
  CANCELLATION_REQUESTED: 'cancellation-requested',
  REJECTED: 'rejected',
  // Withdrawn by the employee, which is a different thing from being refused by HR.
  CANCELLED: 'withdrawn',
};

export function toLeaveRequest(request: ApiLeaveRequest): LeaveRequest {
  return {
    id: request.id,
    employeeId: request.employee.id,
    employeeName: request.employee.fullName,
    leaveTypeId: request.leaveTypeId,
    kind: request.leaveTypeName.toLowerCase().replace(/\s+leave$/, '') as LeaveRequest['kind'],
    label: request.leaveTypeName,
    durationDays: request.requestedDays,
    durationType: request.durationType,
    halfDayPeriod: request.halfDayPeriod,
    chargedLeaveTypeName: request.chargedLeaveType.name,
    projectedChargedLeaveTypeName: request.projectedChargedLeaveType?.name ?? null,
    lockState: request.lockState,
    teamName: request.team?.name ?? null,
    capacityOverride: request.capacityOverride
      ? {
          authorizedBy: request.capacityOverride.authorizedBy?.fullName ?? null,
          reason: request.capacityOverride.reason,
        }
      : null,
    startDate: request.startDate,
    endDate: request.endDate,
    appliedOn: request.appliedAt ?? request.startDate,
    status: STATUS_BY_API[request.status] ?? 'pending',
    reason: request.reason,
    urgency: request.urgency === 'EMERGENCY' ? 'emergency' : 'regular',
    // The decision, which used to stop here. A rejection requires a comment on the server,
    // and not carrying it meant the requester was told no and never told why.
    reviewComment: request.reviewComment,
    reviewedBy: request.reviewedBy?.fullName ?? null,
    reviewedAt: request.reviewedAt,
    cancellation: request.cancellation
      ? {
          reason: request.cancellation.reason,
          outcome: request.cancellation.outcome,
          reviewedBy: request.cancellation.reviewedBy?.fullName ?? null,
          comment: request.cancellation.comment,
        }
      : null,
    policyVerdict: request.policyVerdict,
    outOfPolicyReason: request.outOfPolicyReason,
    autoApproved: request.autoApproved,
    proposal: request.proposal
      ? {
          kind: request.proposal.kind,
          startDate: request.proposal.startDate,
          endDate: request.proposal.endDate,
          note: request.proposal.note,
          proposedBy: request.proposal.proposedBy?.fullName ?? null,
          outcome: request.proposal.outcome,
        }
      : null,
    manager: request.manager ? { id: request.manager.id, name: request.manager.fullName } : null,
  };
}

export function toTeamLeaveRequest(request: ApiLeaveRequest): TeamLeaveRequest {
  return {
    id: request.id,
    employee: toPerson(request.employee),
    kind: request.leaveTypeName.toLowerCase().replace(/\s+leave$/, '') as TeamLeaveRequest['kind'],
    label: request.leaveTypeName,
    reason: request.reason,
    durationDays: request.requestedDays,
    durationType: request.durationType,
    halfDayPeriod: request.halfDayPeriod,
    chargedLeaveTypeName: request.chargedLeaveType.name,
    policyVerdict: request.policyVerdict,
    teamName: request.team?.name ?? null,
    startDate: request.startDate,
    endDate: request.endDate,
    isCancellation: request.status === 'CANCELLATION_REQUESTED',
    cancellationReason: request.cancellation?.reason ?? null,
  };
}

/** `10:00 am` from a `HH:MM:SS` clock time, which is how the dialogs read a time range. */
function toDisplayTime(clock: string | null): string | undefined {
  return clock ? formatClockTime(clock) : undefined;
}

const CALENDAR_KIND: Record<ApiCalendarEntry['kind'], CalendarEventKind> = {
  LEAVE: 'leave',
  HOLIDAY: 'holiday',
  COMPANY_EVENT: 'company-event',
  ANNIVERSARY: 'anniversary',
  WEEKEND: 'weekend',
};

/**
 * One calendar entry, whichever of the four sources produced it.
 *
 * The colour and the `editable` flag come straight from the server rather than being
 * looked up from the kind here: a leave type's colour is configurable, and which entries
 * can be edited is a permission question the client should not be re-deciding.
 */
export function toCalendarEvent(entry: ApiCalendarEntry): CalendarEvent {
  return {
    id: entry.id,
    sourceId: entry.sourceId,
    title: entry.title,
    date: entry.startDate,
    endDate: entry.endDate,
    kind: CALENDAR_KIND[entry.kind],
    ...(toDisplayTime(entry.startTime) ? { startTime: toDisplayTime(entry.startTime) } : {}),
    ...(toDisplayTime(entry.endTime) ? { endTime: toDisplayTime(entry.endTime) } : {}),
    ...(entry.location ? { location: entry.location } : {}),
    ...(entry.audienceLabel ? { visibility: entry.audienceLabel } : {}),
    ...(entry.description ? { description: entry.description } : {}),
    color: entry.color,
    person: entry.person ? toPerson(entry.person) : null,
    editable: entry.editable,
  };
}

export function toAnnouncement(announcement: ApiAnnouncement): Announcement {
  return {
    id: announcement.id,
    subject: announcement.title,
    summary: announcement.summary,
    body: announcement.body,
    category: announcement.category,
    audience: announcement.audienceLabel,
    publishedAt: announcement.publishAt,
    // The server derives the status from the release time; lower-casing it is the whole
    // translation, so the badge cannot disagree with what the server decided.
    status: announcement.status.toLowerCase() as Announcement['status'],
    effectiveFrom: announcement.effectiveFrom,
    effectiveUntil: announcement.effectiveUntil,
    lifecycle: toLifecycle(announcement.lifecycle),
  };
}

/** The server's lifecycle, lower-cased like every other status the screens show. */
export function toLifecycle(value: LifecycleStatus | null): Lifecycle | null {
  return value ? (value.toLowerCase() as Lifecycle) : null;
}

/** A calendar entry rendered as a feed item, for the "Upcoming Events" panel. */
export function toUpcomingEvent(entry: ApiCalendarEntry): UpcomingEvent {
  return {
    id: entry.id,
    title: entry.title,
    date: entry.startDate,
    description: entry.description ?? '',
  };
}
