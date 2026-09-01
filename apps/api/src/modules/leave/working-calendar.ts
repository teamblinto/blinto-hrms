import { addDays, datesBetween, isoWeekday } from '../../common/time/business-date';
import type { AttendancePolicyVersionEntity } from '../../database/entities';

/** Applied when no attendance policy exists at all, matching the rest of the codebase. */
const FALLBACK_WORKING_DAYS = [1, 2, 3, 4, 5];

/** The first day of a leave year. 1 January with the default start month. */
export function leaveYearStart(leaveYear: number, startMonth: number): string {
  return `${String(leaveYear)}-${String(startMonth).padStart(2, '0')}-01`;
}

/** The last day of a leave year: the day before the next one begins. */
export function leaveYearEnd(leaveYear: number, startMonth: number): string {
  return addDays(leaveYearStart(leaveYear + 1, startMonth), -1);
}

/**
 * The attendance policy version in force on a date.
 *
 * The same rule as `UsersService.resolvePolicyVersion`: a version covers a date while
 * `effectiveFrom <= date < effectiveTo`, so a boundary day belongs to the incoming version.
 * Resolved in memory because counting a year asks this three hundred times over.
 *
 * Callers pass versions newest-first, so the first match is the one in force.
 */
export function policyVersionOn(
  versions: readonly AttendancePolicyVersionEntity[],
  date: string,
): AttendancePolicyVersionEntity | null {
  return (
    versions.find(
      (version) =>
        version.effectiveFrom <= date &&
        (version.effectiveTo === null || version.effectiveTo > date),
    ) ?? null
  );
}

/**
 * How many days in a range the office was open.
 *
 * A day counts when the policy version in force on *that date* calls its weekday a working
 * day and no holiday falls on it. Resolving per date is what keeps history stable: move the
 * working week in July and June still counts Saturdays off while August does not.
 *
 * This is the single definition of "a working day" for leave. Entitlement divides by it, and
 * leave requests are charged by it, so a holiday declared in March changes both at once
 * rather than one of them.
 */
export function countOfficeWorkingDays(
  from: string,
  to: string,
  versions: readonly AttendancePolicyVersionEntity[],
  holidayDates: ReadonlySet<string>,
): number {
  let count = 0;

  for (const date of datesBetween(from, to)) {
    if (holidayDates.has(date)) {
      continue;
    }

    const workingDays = policyVersionOn(versions, date)?.workingDays ?? FALLBACK_WORKING_DAYS;

    if (workingDays.includes(isoWeekday(date))) {
      count += 1;
    }
  }

  return count;
}
