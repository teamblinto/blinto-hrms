import type { AttendancePolicyVersionEntity } from '../../database/entities';
import { LeaveRoundingPolicy } from '../../database/enums';
import { employmentPeriodEnd } from '../../common/time/business-date';
import {
  applyRounding,
  calculateEntitlement,
  eligibilityStartFor,
} from './leave-entitlement.service';
import { countOfficeWorkingDays, leaveYearEnd, leaveYearStart } from './working-calendar';

/** Monday to Friday, in force from before any date these tests use. */
const WEEKDAYS = [
  { effectiveFrom: '2020-01-01', effectiveTo: null, workingDays: [1, 2, 3, 4, 5] },
] as AttendancePolicyVersionEntity[];

const NO_HOLIDAYS = new Set<string>();

/** The real counter, so the examples below are checked against the actual calendar. */
const count = (from: string, to: string): number =>
  countOfficeWorkingDays(from, to, WEEKDAYS, NO_HOLIDAYS);

function entitlementFor(options: {
  eligibilityStart: string | null;
  year: number;
  cycle: number;
  policy?: LeaveRoundingPolicy;
}) {
  return calculateEntitlement({
    eligibilityStart: options.eligibilityStart,
    yearStart: leaveYearStart(options.year, 1),
    yearEnd: leaveYearEnd(options.year, 1),
    cycleWorkingDays: options.cycle,
    roundingPolicy: options.policy ?? LeaveRoundingPolicy.FLOOR,
    countWorkingDays: count,
  });
}

describe('the end of a probation, internship or contract', () => {
  it('ends the day before the same date recurs', () => {
    // The requirement's own example: joined 1 April, three months, ends 30 June.
    expect(employmentPeriodEnd('2026-04-01', 3)).toBe('2026-06-30');
  });

  it('carries a period across the turn of the year', () => {
    // Joined 1 November, three months: the period ends 31 January of the following year, so
    // the employee is under probation for the whole of the year they joined in.
    expect(employmentPeriodEnd('2026-11-01', 3)).toBe('2027-01-31');
  });

  it('clamps to the end of a shorter month rather than overflowing into the next', () => {
    // 31 January plus a month is February, and February has no 31st. Letting the runtime roll
    // the overflow forward would end the period in March.
    expect(employmentPeriodEnd('2026-01-31', 1)).toBe('2026-02-27');
  });

  it('has nothing to compute without a duration', () => {
    expect(employmentPeriodEnd('2026-04-01', null)).toBeNull();
    expect(employmentPeriodEnd(null, 3)).toBeNull();
  });
});

describe('when somebody becomes eligible', () => {
  const joined = { joinedOn: '2026-04-01', employmentPeriodEndDate: '2026-06-30' } as never;

  it('earns from the joining date on a type with no waiting period', () => {
    expect(
      eligibilityStartFor(joined, { annualLeaveEligible: true, eligibleAfterPeriod: false }),
    ).toBe('2026-04-01');
  });

  it('earns from the day after the period ends when the type says so', () => {
    expect(
      eligibilityStartFor(joined, { annualLeaveEligible: true, eligibleAfterPeriod: true }),
    ).toBe('2026-07-01');
  });

  it('never earns on a type that is not eligible at all', () => {
    // An intern, on an arrangement that carries no annual leave. Distinct from a probationer,
    // who earns nothing *yet* -- which is why the two are separate flags.
    expect(
      eligibilityStartFor(joined, { annualLeaveEligible: false, eligibleAfterPeriod: false }),
    ).toBeNull();
  });

  it('waits, rather than guessing, when a waiting period has no end recorded', () => {
    const noPeriod = { joinedOn: '2026-04-01', employmentPeriodEndDate: null } as never;

    expect(
      eligibilityStartFor(noPeriod, { annualLeaveEligible: true, eligibleAfterPeriod: true }),
    ).toBeNull();
  });

  it('falls back to the joining date for an account with no employee type', () => {
    // Every account predating employee types is in this position, and must keep earning.
    expect(eligibilityStartFor(joined, null)).toBe('2026-04-01');
  });

  it('earns nothing without a joining date', () => {
    const undated = { joinedOn: null, employmentPeriodEndDate: null } as never;

    expect(eligibilityStartFor(undated, null)).toBeNull();
  });
});

describe('rounding a fractional entitlement', () => {
  // 240 working days over a 14-day cycle is 17.142857, the requirement's own figure.
  const value = 240 / 14;

  it('floors by default, never granting an unearned day', () => {
    expect(applyRounding(value, LeaveRoundingPolicy.FLOOR)).toBe(17);
  });

  it('ceilings when the organisation rounds in the employee favour', () => {
    expect(applyRounding(value, LeaveRoundingPolicy.CEIL)).toBe(18);
  });

  it('takes the nearest whole day', () => {
    expect(applyRounding(value, LeaveRoundingPolicy.NEAREST)).toBe(17);
    expect(applyRounding(17.6, LeaveRoundingPolicy.NEAREST)).toBe(18);
  });

  it('steps down to the half day', () => {
    // Down rather than to the nearest half: 17.4 becoming 17.5 would grant part of a day
    // nobody has worked toward.
    expect(applyRounding(17.14, LeaveRoundingPolicy.HALF_DAY)).toBe(17);
    expect(applyRounding(17.6, LeaveRoundingPolicy.HALF_DAY)).toBe(17.5);
  });
});

describe('the worked examples from the requirement', () => {
  it('gives a full-year employee the whole year over the cycle', () => {
    // 2026 has 261 Monday-to-Friday days. 261 / 14 = 18.6, floored to 18.
    const result = entitlementFor({ eligibilityStart: '2026-01-01', year: 2026, cycle: 14 });

    expect(result.eligibleWorkingDays).toBe(261);
    expect(result.entitledDays).toBe(18);
  });

  it('prorates somebody whose probation ends mid-year', () => {
    /*
     * Example B: joined 1 April, probation to 30 June, eligible from 1 July.
     *
     * July to December is roughly half the year, so the entitlement is roughly half -- which
     * the requirement puts at "approximately 9 days". Nothing here special-cases a part year:
     * the range simply starts later.
     */
    const result = entitlementFor({ eligibilityStart: '2026-07-01', year: 2026, cycle: 14 });

    expect(result.eligibleWorkingDays).toBe(132);
    expect(result.entitledDays).toBe(9);
  });

  it('gives nothing for a year spent entirely under probation', () => {
    // Example C, 2026: joined 1 November, probation runs to 31 January 2027, so eligibility
    // starts after the year has ended.
    const result = entitlementFor({ eligibilityStart: '2027-02-01', year: 2026, cycle: 14 });

    expect(result.eligibleWorkingDays).toBe(0);
    expect(result.entitledDays).toBe(0);
  });

  it('prorates the year the probation finishes in', () => {
    // Example C, 2027: eligible from 1 February.
    const result = entitlementFor({ eligibilityStart: '2027-02-01', year: 2027, cycle: 14 });

    expect(result.entitledDays).toBeGreaterThan(15);
    expect(result.entitledDays).toBeLessThan(18);
  });

  it('gives the full entitlement the year after, from the same eligibility date', () => {
    // Example C, 2028. The eligibility date has not moved; the year has, so the whole of it
    // counts. This is what makes January grant a full year without anything being reset.
    const prorated = entitlementFor({ eligibilityStart: '2027-02-01', year: 2027, cycle: 14 });
    const full = entitlementFor({ eligibilityStart: '2027-02-01', year: 2028, cycle: 14 });

    expect(full.entitledDays).toBeGreaterThan(prorated.entitledDays);
    expect(full.eligibleWorkingDays).toBe(260);
  });

  it('gives nothing to somebody who is never eligible', () => {
    expect(entitlementFor({ eligibilityStart: null, year: 2026, cycle: 14 })).toEqual({
      eligibleWorkingDays: 0,
      entitledDays: 0,
    });
  });

  it('refuses to divide by a cycle of zero', () => {
    // A rate of zero would mean "a day of leave per no days worked", which is not a policy.
    expect(entitlementFor({ eligibilityStart: '2026-01-01', year: 2026, cycle: 0 })).toEqual({
      eligibleWorkingDays: 0,
      entitledDays: 0,
    });
  });

  it('follows the configured cycle rather than any built-in number', () => {
    // The rule the requirement rules out is a hard-coded one. Same year, three cycles.
    const at14 = entitlementFor({ eligibilityStart: '2026-01-01', year: 2026, cycle: 14 });
    const at18 = entitlementFor({ eligibilityStart: '2026-01-01', year: 2026, cycle: 18 });
    const at5 = entitlementFor({ eligibilityStart: '2026-01-01', year: 2026, cycle: 5 });

    expect(at14.entitledDays).toBe(18);
    expect(at18.entitledDays).toBe(14);
    expect(at5.entitledDays).toBe(52);
  });
});
