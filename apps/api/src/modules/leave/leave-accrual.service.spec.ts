import type { AttendancePolicyVersionEntity } from '../../database/entities';
import {
  countOfficeWorkingDays,
  leaveYearEnd,
  leaveYearStart,
  policyVersionOn,
} from './leave-accrual.service';

/**
 * A policy version, reduced to the three fields the counting logic reads.
 *
 * Built rather than loaded because none of this touches the database: what is under test is
 * the arithmetic that decides whether the office was open on a given date.
 */
function version(
  effectiveFrom: string,
  effectiveTo: string | null,
  workingDays: number[],
): AttendancePolicyVersionEntity {
  return { effectiveFrom, effectiveTo, workingDays } as AttendancePolicyVersionEntity;
}

/** Monday to Friday. */
const WEEKDAYS = [1, 2, 3, 4, 5];
/** Sunday to Thursday, the shape a Gulf working week takes. */
const SUNDAY_TO_THURSDAY = [7, 1, 2, 3, 4];

describe('leave year boundaries', () => {
  it('runs January to December with the default start month', () => {
    expect(leaveYearStart(2026, 1)).toBe('2026-01-01');
    expect(leaveYearEnd(2026, 1)).toBe('2026-12-31');
  });

  it('follows a fiscal start month into the next calendar year', () => {
    // An April start means leave year 2026 ends on the last day of March 2027, which is what
    // lets the start month be a settings change rather than a migration.
    expect(leaveYearStart(2026, 4)).toBe('2026-04-01');
    expect(leaveYearEnd(2026, 4)).toBe('2027-03-31');
  });
});

describe('resolving the policy version for a date', () => {
  // Newest first, which is the order the service loads them in.
  const versions = [
    version('2026-07-01', null, SUNDAY_TO_THURSDAY),
    version('2026-01-01', '2026-07-01', WEEKDAYS),
  ];

  it('uses the outgoing version up to the day before the change', () => {
    expect(policyVersionOn(versions, '2026-06-30')?.workingDays).toEqual(WEEKDAYS);
  });

  it('gives the boundary day itself to the incoming version', () => {
    // effectiveFrom <= date < effectiveTo, the same rule UsersService.resolvePolicyVersion
    // applies. Getting this backwards is what once made historical dates match no version.
    expect(policyVersionOn(versions, '2026-07-01')?.workingDays).toEqual(SUNDAY_TO_THURSDAY);
  });

  it('has no version for a date before the first one took effect', () => {
    expect(policyVersionOn(versions, '2025-12-31')).toBeNull();
  });
});

describe('counting the days the office was open', () => {
  const weekdayPolicy = [version('2026-01-01', null, WEEKDAYS)];
  const noHolidays = new Set<string>();

  it('counts five days across a Monday-to-Sunday week', () => {
    expect(countOfficeWorkingDays('2026-04-06', '2026-04-12', weekdayPolicy, noHolidays)).toBe(5);
  });

  it('counts ten days across a fortnight, which is the rule as stated', () => {
    expect(countOfficeWorkingDays('2026-04-06', '2026-04-19', weekdayPolicy, noHolidays)).toBe(10);
  });

  it('skips a declared holiday that falls on a working day', () => {
    const holidays = new Set(['2026-04-08']);

    expect(countOfficeWorkingDays('2026-04-06', '2026-04-12', weekdayPolicy, holidays)).toBe(4);
  });

  it('ignores a holiday that falls on a day the office was closed anyway', () => {
    // 11 April 2026 is a Saturday. It was already not counted, so the holiday changes
    // nothing -- a weekend holiday must not be deducted twice.
    const holidays = new Set(['2026-04-11']);

    expect(countOfficeWorkingDays('2026-04-06', '2026-04-12', weekdayPolicy, holidays)).toBe(5);
  });

  it('resolves the working week per date, so a mid-range change applies from its own day', () => {
    const versions = [
      version('2026-07-01', null, SUNDAY_TO_THURSDAY),
      version('2026-01-01', '2026-07-01', WEEKDAYS),
    ];

    /*
     * 29 June to 5 July, across the change:
     *   Mon 29, Tue 30  -- weekday policy, both count      = 2
     *   Wed 1, Thu 2    -- Sunday-to-Thursday, both count  = 2
     *   Fri 3, Sat 4    -- not working days under the new week
     *   Sun 5           -- a working day under the new week = 1
     * This is the property that keeps history stable: moving the working week in July does
     * not retroactively change what June counted.
     */
    expect(countOfficeWorkingDays('2026-06-29', '2026-07-05', versions, noHolidays)).toBe(5);
  });

  it('falls back to a Monday-to-Friday week when no policy exists at all', () => {
    expect(countOfficeWorkingDays('2026-04-06', '2026-04-12', [], noHolidays)).toBe(5);
  });

  it('counts nothing when the range has not started yet', () => {
    // The service relies on this: an employee whose joining date is in the future has a
    // window whose start is after its end, and must accrue nothing rather than throw.
    expect(countOfficeWorkingDays('2026-04-12', '2026-04-06', weekdayPolicy, noHolidays)).toBe(0);
  });
});
