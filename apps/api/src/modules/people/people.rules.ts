import { addDays, type Actor, canManage, threeMonths } from '@repo/domain';
import type { EmploymentType, IsoDate } from '@repo/types';

/** SPEC §1.1: the first word is the first name, the rest (maybe '') the last name. */
export function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const [firstName = '', ...rest] = fullName.trim().split(/\s+/);

  return { firstName, lastName: rest.join(' ') };
}

/** Null for Full time; otherwise the given end date, defaulting to `threeMonths(from)` (people.js:84). */
export const trialEndsOnFor = (
  type: EmploymentType,
  given: IsoDate | null | undefined,
  from: IsoDate,
): IsoDate | null => (type === 'FULL_TIME' ? null : (given ?? threeMonths(from)));

/** people.js:99 */
export const END_DATE_MESSAGE = 'End date must be after the joining date.';

export interface EmploymentState {
  employmentType: EmploymentType;
  employmentTypeSince: IsoDate;
  trialEndsOn: IsoDate | null;
  joinedOn: IsoDate;
}

export interface EmploymentChange {
  fromType: EmploymentType;
  toType: EmploymentType;
  previousSince: IsoDate;
  previousEndsOn: IsoDate | null;
  effectiveOn: IsoDate;
}

/**
 * The employment edit of §7.13 (people.js:101-108). A type change starts a new period today and
 * records the previous one (ending yesterday when it was a trial); a dates-only edit keeps the
 * history. Returns `error` when the end date is not after the joining date.
 */
export function applyEmployment(
  current: EmploymentState,
  next: {
    employmentType: EmploymentType;
    joinedOn: IsoDate;
    trialEndsOn: IsoDate | null | undefined;
  },
  today: IsoDate,
): { state: EmploymentState; change: EmploymentChange | null; error: string | null } {
  const changed = next.employmentType !== current.employmentType;
  const trialEndsOn = trialEndsOnFor(
    next.employmentType,
    next.trialEndsOn ?? (changed ? null : current.trialEndsOn),
    today,
  );
  const error = trialEndsOn !== null && trialEndsOn <= next.joinedOn ? END_DATE_MESSAGE : null;

  if (!changed) {
    // A period that has never changed type starts on the joining date (`p.since || p.joined`).
    const since =
      current.employmentTypeSince === current.joinedOn
        ? next.joinedOn
        : current.employmentTypeSince;

    return {
      state: { ...current, joinedOn: next.joinedOn, trialEndsOn, employmentTypeSince: since },
      change: null,
      error,
    };
  }

  return {
    state: {
      employmentType: next.employmentType,
      employmentTypeSince: today,
      trialEndsOn,
      joinedOn: next.joinedOn,
    },
    change: {
      fromType: current.employmentType,
      toType: next.employmentType,
      previousSince: current.employmentTypeSince,
      previousEndsOn: current.employmentType === 'FULL_TIME' ? null : addDays(today, -1),
      effectiveOn: today,
    },
    error,
  };
}

/** Main or other department (`inDept`, data.js). */
export const worksIn = (
  user: { departmentId: string | null; otherDepartments?: { id: string }[] },
  departmentId: string,
): boolean =>
  user.departmentId === departmentId ||
  (user.otherDepartments ?? []).some((d) => d.id === departmentId);

export interface LeadCandidateInput {
  id: string;
  departmentId: string | null;
  otherDepartments?: { id: string }[];
  employmentType: EmploymentType;
  joinedOn: IsoDate;
}

/**
 * §7.13 (people.js:18): a full time member of the department (main or other) who has joined, is not its current
 * lead and does not lead another department. Callers pass active, non-system staff only.
 */
export const isLeadCandidate = (
  user: LeadCandidateInput,
  department: { id: string; leadUserId: string | null },
  leadIds: ReadonlySet<string>,
  today: IsoDate,
): boolean =>
  worksIn(user, department.id) &&
  user.employmentType === 'FULL_TIME' &&
  user.id !== department.leadUserId &&
  user.joinedOn <= today &&
  !leadIds.has(user.id);

/**
 * `reportPeople` (attendance.js:94) from active staff who have joined: managers see everyone but
 * themselves, a lead sees their department, anyone else nobody. Managers are checked first so an
 * HR person who also leads keeps the whole-company picker of §3.3.
 */
export function reportsOf<T extends { id: string; departmentId: string | null }>(
  actor: Actor,
  staff: readonly T[],
): T[] {
  if (canManage(actor)) {
    return staff.filter((p) => p.id !== actor.id);
  }

  if (actor.leadsDepartmentId !== null) {
    return staff.filter((p) => p.id !== actor.id && p.departmentId === actor.leadsDepartmentId);
  }

  return [];
}
