import type { HalfDayPeriod, LeaveLockState } from '@repo/types';

/**
 * The leave rules that have to give the same answer on every path: the historical lock, how
 * a half day overlaps, which balance pays for a half day, the monthly allowance, and the team
 * capacity rule.
 *
 * Pure arithmetic over plain values, with no database in sight, so that submission, approval,
 * the preview the form shows, the team conflict view and the tests all read one definition.
 * The service gathers rows and asks; nothing here knows what a repository is.
 *
 * Amounts of leave are counted in integer hundredths of a day -- one full day is 100, a half
 * day 50 -- whenever they are added up or compared. Every amount the schema holds has two
 * decimal places at most, so the conversion is exact: two half days make exactly one day, and
 * a balance of 0.25 stays 0.25 rather than rounding into half a day it does not have.
 */

/* ------------------------------------------------------------------ *
 * Units
 * ------------------------------------------------------------------ */

/** An amount of leave in whole hundredths of a day. 1 → 100, 0.5 → 50. */
export function toUnits(days: number): number {
  return Math.round(days * 100);
}

/** Hundredths back to days. 150 → 1.5. */
export function fromUnits(units: number): number {
  return units / 100;
}

/** The sum of some amounts of leave, exactly. */
export function sumDays(amounts: readonly number[]): number {
  return fromUnits(amounts.reduce((total, amount) => total + toUnits(amount), 0));
}

/* ------------------------------------------------------------------ *
 * The historical lock
 * ------------------------------------------------------------------ */

/**
 * How much of a request can still be changed, given today's date in the organisation's
 * timezone.
 *
 * Judged on dates alone, so the same `YYYY-MM-DD` the rest of the system uses for "today"
 * decides it: leave on 22 October is open all of the 22nd and historical from the first
 * minute of the 23rd, office time. A request that has started but not finished is
 * `IN_PROGRESS` -- its earlier days are history, so cancelling or editing it would rewrite
 * days that already happened.
 */
export function lockStateOf(startDate: string, endDate: string, today: string): LeaveLockState {
  if (endDate < today) {
    return 'HISTORICAL';
  }

  return startDate < today ? 'IN_PROGRESS' : 'OPEN';
}

/** Whether a request may still be cancelled or edited: nothing in it has happened yet. */
export function isOpen(state: LeaveLockState): boolean {
  return state === 'OPEN';
}

/** Whether a pending request may still be decided: some of it is yet to happen. */
export function isDecidable(state: LeaveLockState): boolean {
  return state !== 'HISTORICAL';
}

/* ------------------------------------------------------------------ *
 * Overlap
 * ------------------------------------------------------------------ */

/** One date of one request, as much of it as is charged. */
export interface DaySlot {
  leaveDate: string;
  /** 1, 0.5, or 0 for a weekend or holiday inside the range. */
  dayFraction: number;
  /** Which half, for a half day. */
  halfDayPeriod: HalfDayPeriod | null;
}

/**
 * Whether two slots take the same person-time away.
 *
 * A non-working day overlaps nothing. A full day overlaps anything on its date. Two half days
 * overlap only when they are the same half: one colleague away in the morning and another in
 * the afternoon never leaves the team two short at once. A half day with no period recorded
 * is treated as overlapping everything on its date, the conservative reading.
 */
export function slotsOverlap(left: DaySlot, right: DaySlot): boolean {
  if (left.leaveDate !== right.leaveDate || left.dayFraction <= 0 || right.dayFraction <= 0) {
    return false;
  }

  if (left.dayFraction >= 1 || right.dayFraction >= 1) {
    return true;
  }

  if (!left.halfDayPeriod || !right.halfDayPeriod) {
    return true;
  }

  return left.halfDayPeriod === right.halfDayPeriod;
}

/** The dates on which two requests overlap, sorted. */
export function overlappingDates(left: readonly DaySlot[], right: readonly DaySlot[]): string[] {
  const dates = new Set<string>();

  for (const slot of left) {
    if (right.some((other) => slotsOverlap(slot, other))) {
      dates.add(slot.leaveDate);
    }
  }

  return [...dates].sort();
}

/* ------------------------------------------------------------------ *
 * Monthly allowance
 * ------------------------------------------------------------------ */

/** `YYYY-MM` of a `YYYY-MM-DD`. */
export function monthOfDate(date: string): string {
  return date.slice(0, 7);
}

/** The month after a `YYYY-MM`, across a year end. `2026-12` → `2027-01`. */
export function nextMonth(month: string): string {
  const [year, index] = month.split('-').map(Number);
  const next = new Date(Date.UTC(year ?? 1970, index ?? 1, 1));

  return `${String(next.getUTCFullYear())}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Charged hundredths of a day per calendar month. */
export function unitsByMonth(slots: readonly DaySlot[]): Map<string, number> {
  const months = new Map<string, number>();

  for (const slot of slots) {
    const units = toUnits(slot.dayFraction);

    if (units > 0) {
      const month = monthOfDate(slot.leaveDate);
      months.set(month, (months.get(month) ?? 0) + units);
    }
  }

  return months;
}

export interface MonthlyAllowanceLine {
  month: string;
  limitDays: number;
  usedDays: number;
  requestedDays: number;
  remainingDays: number;
  exceeded: boolean;
}

/**
 * How a request would leave each calendar month it touches.
 *
 * Counted by the month each *leave date* falls in, not the month it was filed in, so a
 * request on 31 January for 3 February counts against February -- and a multi-day request
 * across a month boundary counts each day in its own month. "Resets on the first" is then not
 * a job anybody has to run: a new month simply has nothing counted against it yet, December
 * to January included.
 *
 * `existing` is every other request that counts: pending and approved alike, because a
 * pending request has reserved its share. Rejected, cancelled and draft requests must not be
 * passed in -- that is how their reservation is released.
 */
export function monthlyAllowance(
  limitDays: number,
  existing: readonly DaySlot[],
  requested: readonly DaySlot[],
): MonthlyAllowanceLine[] {
  const limit = toUnits(limitDays);
  const used = unitsByMonth(existing);
  const wanted = unitsByMonth(requested);

  return [...wanted.keys()].sort().map((month) => {
    const usedUnits = used.get(month) ?? 0;
    const requestedUnits = wanted.get(month) ?? 0;
    const remaining = limit - usedUnits - requestedUnits;

    return {
      month,
      limitDays: fromUnits(limit),
      usedDays: fromUnits(usedUnits),
      requestedDays: fromUnits(requestedUnits),
      remainingDays: fromUnits(remaining),
      exceeded: remaining < 0,
    };
  });
}

/** How much of a month's allowance is left before a request, never below zero. */
export function monthlyRoomDays(
  limitDays: number,
  existing: readonly DaySlot[],
  month: string,
): number {
  const used = unitsByMonth(existing).get(month) ?? 0;

  return fromUnits(Math.max(0, toUnits(limitDays) - used));
}

/** `October 2026` from `2026-10`, for a message. Calendar arithmetic only, no timezone. */
export function monthLabel(month: string): string {
  const [year, index] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year ?? 1970, (index ?? 1) - 1, 1));

  return date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** `1 day`, `0.5 day`, `1.5 days`. */
export function describeDays(days: number): string {
  return `${String(days)} ${days === 1 || days === 0.5 ? 'day' : 'days'}`;
}

/** The sentence an employee is shown when a request would go past the monthly cap. */
export function monthlyAllowanceMessage(typeName: string, line: MonthlyAllowanceLine): string {
  const left = Math.max(0, line.limitDays - line.usedDays);
  const month = monthLabel(line.month);

  if (left <= 0) {
    return `You have already used your ${typeName} allowance of ${describeDays(line.limitDays)} for ${month}. You can apply again from the start of next month.`;
  }

  return `${typeName} is limited to ${describeDays(line.limitDays)} a month. You have ${describeDays(left)} left for ${month}, and this request needs ${describeDays(line.requestedDays)}.`;
}

/* ------------------------------------------------------------------ *
 * Which balance pays for a half day
 * ------------------------------------------------------------------ */

export interface FundingCandidate {
  leaveTypeId: string;
  leaveTypeName: string;
  /** The type's place in the half-day order: lower pays first. */
  order: number;
  /** What the balance can still spend, after anything it must keep back. */
  availableDays: number;
  /** What the type's monthly cap leaves for the month, or null when it has none. */
  monthlyRoomDays: number | null;
}

/**
 * The balance a half day comes out of, or null when none can pay for it.
 *
 * The first type in the half-day order with a whole half day to spend -- casual leave while
 * it has 0.5 left, annual leave otherwise. Never split: a casual balance of 0.25 cannot pay
 * for half a day, so the whole half comes out of the next type rather than a quarter from
 * each. A type whose monthly cap is used up for that month cannot pay either, which stops a
 * half day of annual leave being charged to casual leave past the casual monthly cap.
 *
 * Null rather than a negative balance: if nothing can pay, the request cannot be approved.
 */
export function chooseHalfDayFunding(
  candidates: readonly FundingCandidate[],
): FundingCandidate | null {
  const halfDay = toUnits(0.5);

  return (
    [...candidates]
      .sort((left, right) => left.order - right.order)
      .find(
        (candidate) =>
          toUnits(candidate.availableDays) >= halfDay &&
          (candidate.monthlyRoomDays === null || toUnits(candidate.monthlyRoomDays) >= halfDay),
      ) ?? null
  );
}

/**
 * What the employee is told about where their leave will be paid from.
 *
 * `passedOver` names the types earlier in the half-day order that could not pay, so a half
 * day falling back to annual leave says why: "You do not have sufficient Casual Leave
 * balance."
 */
export function deductionMessage(input: {
  halfDay: boolean;
  requestedTypeName: string;
  charged: { leaveTypeName: string } | null;
  requestedDays: number;
  passedOver: readonly string[];
  allFunders: readonly string[];
}): string {
  if (!input.halfDay) {
    return `This leave will be deducted from ${input.requestedTypeName}. ${input.requestedTypeName} balance will be reduced by ${describeDays(input.requestedDays)} once HR approves it.`;
  }

  if (!input.charged) {
    const names = input.allFunders.length > 0 ? input.allFunders.join(' or ') : 'any';

    return `You do not have half a day of ${names} balance left, so this half-day leave cannot be approved.`;
  }

  const reduced = `This half-day leave will be deducted from ${input.charged.leaveTypeName}. ${input.charged.leaveTypeName} balance will be reduced by 0.5 day once HR approves it.`;

  if (input.passedOver.length === 0) {
    return reduced;
  }

  return `You do not have sufficient ${input.passedOver.join(' or ')} balance. ${reduced}`;
}

/* ------------------------------------------------------------------ *
 * Team capacity
 * ------------------------------------------------------------------ */

/** Another team member's request, as the capacity rule needs it. */
export interface TeamRequest {
  requestId: string;
  userId: string;
  slots: readonly DaySlot[];
}

export interface CapacityConflict {
  requestId: string;
  userId: string;
  dates: string[];
}

/**
 * The approved team-mates a request would collide with.
 *
 * By default a team may have one member on approved leave at any moment, so any approved
 * request of another member overlapping this one -- by the half-day rule above -- is a
 * conflict, and approving needs an explicit HR exception. Pass approved requests only:
 * pending ones are a warning for the employee and for HR, never a block.
 */
export function capacityConflicts(
  candidate: { userId: string; slots: readonly DaySlot[] },
  approvedTeamRequests: readonly TeamRequest[],
): CapacityConflict[] {
  return approvedTeamRequests
    .filter((other) => other.userId !== candidate.userId)
    .map((other) => ({
      requestId: other.requestId,
      userId: other.userId,
      dates: overlappingDates(candidate.slots, other.slots),
    }))
    .filter((conflict) => conflict.dates.length > 0);
}

/* ------------------------------------------------------------------ *
 * Grouping conflicts for HR
 * ------------------------------------------------------------------ */

export type ConflictStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

/** One chargeable date of one request from somebody in a team. */
export interface ConflictRow {
  requestId: string;
  userId: string;
  teamId: string;
  status: ConflictStatus;
  slot: DaySlot;
}

export interface ConflictCluster {
  teamId: string;
  dates: string[];
  /** Requests pending or approved on every date of the cluster, which is what makes it one. */
  activeRequestIds: string[];
  /** Rejected or cancelled requests that touched any date of it, for context. */
  closedRequestIds: string[];
  /** More than one approved request overlapping on some date. */
  capacityExceeded: boolean;
}

function isActive(status: ConflictStatus): boolean {
  return status === 'PENDING' || status === 'APPROVED';
}

/**
 * Overlapping requests from the same team, gathered into clusters HR can act on.
 *
 * A date belongs to a cluster when at least two active requests from one team overlap on it
 * by the half-day rule -- a morning and an afternoon half day on the same date are not a
 * conflict. Consecutive conflict dates that hold exactly the same active requests are merged
 * into one cluster, so a week two people both asked for is one group rather than five. Every
 * request is a contiguous range, so two dates with the same set really are one run: a date
 * between them with any other request on it would have a different set and sit between them
 * in the sorted list, breaking the run.
 *
 * Every affected date is considered, so a multi-day request is never missed because only
 * one of its days collides.
 */
export function clusterConflicts(rows: readonly ConflictRow[]): ConflictCluster[] {
  const byTeamDate = new Map<string, ConflictRow[]>();

  for (const row of rows) {
    if (row.slot.dayFraction <= 0) {
      continue;
    }

    const key = `${row.teamId}|${row.slot.leaveDate}`;
    byTeamDate.set(key, [...(byTeamDate.get(key) ?? []), row]);
  }

  interface DateGroup {
    teamId: string;
    date: string;
    active: string[];
    closed: string[];
    capacityExceeded: boolean;
  }

  const dated: DateGroup[] = [];

  for (const group of byTeamDate.values()) {
    const first = group[0];

    if (!first) {
      continue;
    }

    const active = group.filter((row) => isActive(row.status));
    const overlapping = new Set<string>();
    let approvedOverlap = false;

    for (let i = 0; i < active.length; i += 1) {
      for (let j = i + 1; j < active.length; j += 1) {
        const left = active[i];
        const right = active[j];

        if (left && right && left.userId !== right.userId && slotsOverlap(left.slot, right.slot)) {
          overlapping.add(left.requestId);
          overlapping.add(right.requestId);

          if (left.status === 'APPROVED' && right.status === 'APPROVED') {
            approvedOverlap = true;
          }
        }
      }
    }

    if (overlapping.size < 2) {
      continue;
    }

    dated.push({
      teamId: first.teamId,
      date: first.slot.leaveDate,
      active: [...overlapping].sort(),
      closed: [
        ...new Set(group.filter((row) => !isActive(row.status)).map((row) => row.requestId)),
      ].sort(),
      capacityExceeded: approvedOverlap,
    });
  }

  dated.sort((left, right) =>
    left.teamId === right.teamId
      ? left.date.localeCompare(right.date)
      : left.teamId.localeCompare(right.teamId),
  );

  const clusters: ConflictCluster[] = [];
  const lastByTeam = new Map<string, { cluster: ConflictCluster; key: string }>();

  for (const group of dated) {
    const key = group.active.join(',');
    const last = lastByTeam.get(group.teamId);

    if (last?.key === key) {
      last.cluster.dates.push(group.date);
      last.cluster.closedRequestIds = [
        ...new Set([...last.cluster.closedRequestIds, ...group.closed]),
      ].sort();
      last.cluster.capacityExceeded ||= group.capacityExceeded;
      continue;
    }

    const cluster: ConflictCluster = {
      teamId: group.teamId,
      dates: [group.date],
      activeRequestIds: group.active,
      closedRequestIds: group.closed,
      capacityExceeded: group.capacityExceeded,
    };

    clusters.push(cluster);
    lastByTeam.set(group.teamId, { cluster, key });
  }

  return clusters;
}

/* ------------------------------------------------------------------ *
 * The team-conflict bulk rejection
 * ------------------------------------------------------------------ */

export interface BulkRejectCandidate {
  requestId: string;
  userId: string;
  teamId: string | null;
  status: ConflictStatus | 'DRAFT';
  lockState: LeaveLockState;
  slots: readonly DaySlot[];
}

/**
 * Why a request may not be rejected as part of keeping `retained`, or null when it may.
 *
 * The safeguards of the "one member already on leave" action, each one a reason it must
 * refuse rather than reject something it should not: the retained request must be approved
 * and in a team; each rejected one must be a different request, pending, from somebody else
 * in the same team, not wholly in the past, and actually overlapping the retained leave. An
 * approved request is never rejected by this, and neither is anything from another team or
 * on other dates.
 */
export function bulkRejectRefusal(
  retained: BulkRejectCandidate,
  candidate: BulkRejectCandidate,
): string | null {
  if (candidate.requestId === retained.requestId) {
    return 'The request being kept cannot also be rejected.';
  }

  if (candidate.status !== 'PENDING') {
    return 'Only pending requests can be rejected this way; it is no longer pending.';
  }

  if (candidate.lockState === 'HISTORICAL') {
    return 'It is entirely in the past and can no longer be changed.';
  }

  if (candidate.userId === retained.userId) {
    return 'It belongs to the same employee as the request being kept.';
  }

  if (!retained.teamId || candidate.teamId !== retained.teamId) {
    return 'It is not from the same team.';
  }

  if (overlappingDates(retained.slots, candidate.slots).length === 0) {
    return 'It does not overlap the leave being kept.';
  }

  return null;
}
