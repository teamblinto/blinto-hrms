import { resolveEmploymentDates, type EmploymentTypePolicy } from './employment';

const FULL_TIME: EmploymentTypePolicy = {
  name: 'Full-Time',
  annualLeaveEligible: true,
  eligibleAfterPeriod: false,
  requiresDuration: false,
};

const PROBATION: EmploymentTypePolicy = {
  name: 'Probation',
  annualLeaveEligible: true,
  eligibleAfterPeriod: true,
  requiresDuration: true,
};

const INTERN: EmploymentTypePolicy = {
  name: 'Intern',
  annualLeaveEligible: false,
  eligibleAfterPeriod: false,
  requiresDuration: true,
};

const CONTRACTUAL: EmploymentTypePolicy = {
  name: 'Contractual',
  annualLeaveEligible: true,
  eligibleAfterPeriod: false,
  requiresDuration: true,
};

const JOINED = '2026-04-01';

describe('hiring somebody directly', () => {
  it('makes a permanent hire eligible from the day they joined', () => {
    // Their period begins and ends on the joining date: there is no qualifying period to
    // serve, so annual leave counts from day one.
    const dates = resolveEmploymentDates({
      joinedOn: JOINED,
      durationMonths: null,
      policy: FULL_TIME,
    });

    expect(dates.employmentPeriodEndDate).toBe(JOINED);
    expect(dates.annualLeaveEligibleFrom).toBe(JOINED);
    expect(dates.employmentDurationMonths).toBeNull();
  });

  it('makes a probationer eligible from the end of the probation', () => {
    const dates = resolveEmploymentDates({
      joinedOn: JOINED,
      durationMonths: 3,
      policy: PROBATION,
    });

    expect(dates.employmentPeriodEndDate).toBe('2026-06-30');
    expect(dates.annualLeaveEligibleFrom).toBe('2026-06-30');
  });

  it('gives an intern a period but no eligibility at all', () => {
    // The end date still matters -- it is what a later promotion inherits -- but while the
    // internship runs there is no date from which annual leave is earned.
    const dates = resolveEmploymentDates({
      joinedOn: JOINED,
      durationMonths: 6,
      policy: INTERN,
    });

    expect(dates.employmentPeriodEndDate).toBe('2026-09-30');
    expect(dates.annualLeaveEligibleFrom).toBeNull();
  });

  it('lets a contractor earn from day one despite having an end date', () => {
    /*
     * The distinction the two flags exist for.
     *
     * A contract's duration says how long the job lasts, not how long somebody must wait.
     * Treating it as a qualifying period would mean a twelve-month contractor earning
     * nothing across the entire contract.
     */
    const dates = resolveEmploymentDates({
      joinedOn: JOINED,
      durationMonths: 12,
      policy: CONTRACTUAL,
    });

    expect(dates.employmentPeriodEndDate).toBe('2027-03-31');
    expect(dates.annualLeaveEligibleFrom).toBe(JOINED);
  });
});

describe('changing somebody type', () => {
  it('keeps the internship end date when an intern is made permanent', () => {
    /*
     * The case this whole stored date exists for.
     *
     * Six months of internship carried no annual leave. Recomputing from the current type
     * would say "Full-Time, so count from the joining date", handing back all six months.
     * The period that has ended is inherited instead.
     */
    const internship = resolveEmploymentDates({
      joinedOn: JOINED,
      durationMonths: 6,
      policy: INTERN,
    });

    const promoted = resolveEmploymentDates({
      joinedOn: JOINED,
      durationMonths: null,
      policy: FULL_TIME,
      previousPeriodEndDate: internship.employmentPeriodEndDate,
    });

    expect(promoted.annualLeaveEligibleFrom).toBe('2026-09-30');
    expect(promoted.annualLeaveEligibleFrom).not.toBe(JOINED);
  });

  it('keeps the probation end date when a probationer is confirmed', () => {
    const probation = resolveEmploymentDates({
      joinedOn: JOINED,
      durationMonths: 3,
      policy: PROBATION,
    });

    const confirmed = resolveEmploymentDates({
      joinedOn: JOINED,
      durationMonths: null,
      policy: FULL_TIME,
      previousPeriodEndDate: probation.employmentPeriodEndDate,
    });

    expect(confirmed.annualLeaveEligibleFrom).toBe('2026-06-30');
  });

  it('drops a duration that belonged to the period which has ended', () => {
    const promoted = resolveEmploymentDates({
      joinedOn: JOINED,
      durationMonths: 6,
      policy: FULL_TIME,
      previousPeriodEndDate: '2026-09-30',
    });

    // Permanent employment has no duration of its own, and leaving the old months behind
    // would make the row claim a period it is no longer serving.
    expect(promoted.employmentDurationMonths).toBeNull();
  });

  it('does not invent an earlier start for somebody hired permanently from the outset', () => {
    // No previous period, so nothing to inherit: the joining date stands.
    const dates = resolveEmploymentDates({
      joinedOn: JOINED,
      durationMonths: null,
      policy: FULL_TIME,
      previousPeriodEndDate: null,
    });

    expect(dates.annualLeaveEligibleFrom).toBe(JOINED);
  });

  it('takes a stated probation end for somebody whose probation is already over', () => {
    /*
     * The case an organisation adopting this software runs into on day one.
     *
     * Staff joined years ago and served their probation long before any of this existed.
     * There is no earlier row to inherit from, and the joining date is the wrong answer --
     * months of it carried no annual leave. So the type is Full-Time, because that is what
     * they are now, and HR states the day probation ended.
     */
    const dates = resolveEmploymentDates({
      joinedOn: '2025-01-15',
      durationMonths: null,
      policy: FULL_TIME,
      periodEndDate: '2025-07-14',
    });

    expect(dates.employmentPeriodEndDate).toBe('2025-07-14');
    expect(dates.annualLeaveEligibleFrom).toBe('2025-07-14');
    expect(dates.annualLeaveEligibleFrom).not.toBe('2025-01-15');
  });

  it('prefers what HR has just said to what the row already held', () => {
    // Correcting a date that was entered wrongly. Inheritance is for a period this system
    // recorded; a stated date is somebody looking at the paperwork now.
    const dates = resolveEmploymentDates({
      joinedOn: '2025-01-15',
      durationMonths: null,
      policy: FULL_TIME,
      previousPeriodEndDate: '2025-04-14',
      periodEndDate: '2025-07-14',
    });

    expect(dates.annualLeaveEligibleFrom).toBe('2025-07-14');
  });

  it('reads an explicit nothing as no qualifying period at all', () => {
    /*
     * The retraction, and the reason the field is three-valued rather than nullable.
     *
     * Absent means nobody said anything, so a stored period stands -- otherwise editing a
     * department would quietly wipe somebody's probation date. An explicit null means it has
     * been looked at and there was no probation, which is the only way back to the joining
     * date once a date has been written.
     */
    const cleared = resolveEmploymentDates({
      joinedOn: '2025-01-15',
      durationMonths: null,
      policy: FULL_TIME,
      previousPeriodEndDate: '2025-07-14',
      periodEndDate: null,
    });

    expect(cleared.annualLeaveEligibleFrom).toBe('2025-01-15');

    const untouched = resolveEmploymentDates({
      joinedOn: '2025-01-15',
      durationMonths: null,
      policy: FULL_TIME,
      previousPeriodEndDate: '2025-07-14',
    });

    expect(untouched.annualLeaveEligibleFrom).toBe('2025-07-14');
  });

  it('ignores a stated end date on a type that derives its own', () => {
    // A probation still running computes its end from its months. Honouring a second answer
    // would let the row hold a duration and an end date that disagree, which is the whole
    // reason only one of the two is ever typed.
    const dates = resolveEmploymentDates({
      joinedOn: JOINED,
      durationMonths: 3,
      policy: PROBATION,
      periodEndDate: '2027-01-01',
    });

    expect(dates.employmentPeriodEndDate).toBe('2026-06-30');
  });

  it('re-derives the period when a probation duration is corrected', () => {
    // Extending a probation from three months to six moves eligibility with it.
    const corrected = resolveEmploymentDates({
      joinedOn: JOINED,
      durationMonths: 6,
      policy: PROBATION,
      previousPeriodEndDate: '2026-06-30',
    });

    expect(corrected.employmentPeriodEndDate).toBe('2026-09-30');
    expect(corrected.annualLeaveEligibleFrom).toBe('2026-09-30');
  });
});
