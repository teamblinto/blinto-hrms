import { employmentPeriodEnd } from '../../common/time/business-date';

/** What the chosen employee type says, without needing the entity. */
export interface EmploymentTypePolicy {
  name: string;
  annualLeaveEligible: boolean;
  eligibleAfterPeriod: boolean;
  requiresDuration: boolean;
}

export interface EmploymentDatesInput {
  joinedOn: string | null;
  durationMonths: number | null;
  policy: EmploymentTypePolicy;
  /** The period end this employee already had, when one is being replaced. */
  previousPeriodEndDate?: string | null;
  /**
   * A period end stated outright, for a type that derives none of its own.
   *
   * This is how an employment that ended before the system existed gets recorded. An
   * organisation adopting this software has staff who served their probation years ago:
   * there is no earlier row to inherit from, and their joining date is not the answer
   * either, because months of it carried no annual leave. HR states the date the probation
   * ended and eligibility starts there.
   *
   * Three values, and the third is the reason this is not simply nullable. `undefined` means
   * nothing was said, so whatever the employee already had stands. `null` means somebody
   * said there was no qualifying period, so eligibility falls back to the joining date --
   * which is how a date entered by mistake gets taken back. A date means use it.
   *
   * Read only where there is no duration to derive from, so it can never contradict one: a
   * probation still running computes its end from its months, and a permanent employment has
   * no months to compute from.
   */
  periodEndDate?: string | null;
}

export interface EmploymentDates {
  employmentDurationMonths: number | null;
  employmentPeriodStartDate: string | null;
  employmentPeriodEndDate: string | null;
  annualLeaveEligibleFrom: string | null;
}

/**
 * The dates that follow from a kind of employment, a joining date, and a duration or a
 * stated period end.
 *
 * Every employee ends up with a period, including permanent staff, where it begins and ends
 * on the joining date. One field that is always populated is what makes a promotion work:
 * when an intern becomes full-time, the day the internship ended is already recorded and can
 * simply be kept, rather than having to be reconstructed from a duration that no longer
 * applies.
 *
 * Three cases, and the middle one is the reason this is worth its own function:
 *
 * - **A period that qualifies you.** Probation delays annual leave to its end, so that is
 *   where eligibility starts.
 * - **A period that is merely how long the job lasts.** A fixed-term contract has an end
 *   date, but waiting for it would mean a twelve-month contractor earning nothing across the
 *   whole contract. Eligibility stays at the joining date.
 * - **No period of its own.** Permanent staff. Eligibility is the joining date, *unless* a
 *   period has already been served -- and then it is the end of that one.
 *
 * Nothing here reads the type's name; all three answers come from its flags.
 */
export function resolveEmploymentDates(input: EmploymentDatesInput): EmploymentDates {
  const { joinedOn, policy } = input;

  if (!policy.requiresDuration) {
    /*
     * Hired permanently, promoted into it, or recorded after the fact.
     *
     * The first two look identical on the row and are not. Resetting to the joining date on a
     * promotion would hand back every month the earlier employment carried no leave for,
     * which is exactly the mistake storing the date exists to prevent.
     *
     * The third is somebody whose probation ended before this system was installed, so there
     * is no earlier period on the row to inherit. A date stated outright wins over what is
     * stored, because it is the more recent statement of the same fact -- and an explicit
     * null says there was no period at all, which is the only way back to the joining date
     * once a date has been written.
     */
    const periodEnd =
      input.periodEndDate !== undefined
        ? (input.periodEndDate ?? joinedOn)
        : (input.previousPeriodEndDate ?? joinedOn);

    return {
      // Dropped: the months belonged to a period that has ended.
      employmentDurationMonths: null,
      employmentPeriodStartDate: joinedOn,
      employmentPeriodEndDate: periodEnd,
      annualLeaveEligibleFrom: policy.annualLeaveEligible ? periodEnd : null,
    };
  }

  const periodEnd = employmentPeriodEnd(joinedOn, input.durationMonths);

  return {
    employmentDurationMonths: input.durationMonths,
    employmentPeriodStartDate: joinedOn,
    employmentPeriodEndDate: periodEnd,
    annualLeaveEligibleFrom: !policy.annualLeaveEligible
      ? null
      : policy.eligibleAfterPeriod
        ? periodEnd
        : joinedOn,
  };
}
