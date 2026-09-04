/** What one leave type's balance is worked out from, once the rows have been gathered. */
export interface BalanceInput {
  /** The type's flat allocation, and the reduced one for somebody still qualifying. */
  defaultDays: number;
  probationDefaultDays: number | null;
  /**
   * Whether this employee is still serving a qualifying period.
   *
   * Decided by whether their employee type restricts which leave they may apply for -- the
   * same rule that leaves a probationer with sick leave alone -- so the reduced allowance
   * and the restricted list can never describe different people.
   */
  qualifying: boolean;
  /** The figure on this employee's own balance row, when one has been written. */
  storedAllocated: number | null;
  carriedForward: number;
  /** True for a type that is earned from office working days rather than granted. */
  accrues: boolean;
  approvedDays: number;
  pendingDays: number;
  /** Leave taken before this system kept the record. */
  openingUsed: number;
  adjustments: number;
}

export interface BalanceFigures {
  allocated: number;
  carriedForward: number;
  used: number;
  openingUsed: number;
  reserved: number;
  adjustments: number;
  remaining: number;
}

/**
 * The arithmetic behind one balance card.
 *
 * Pure, and separated from the queries that feed it, because these are the numbers an
 * employee reads against their own memory of the year and an administrator answers questions
 * about. Every one of them is a decision rather than a sum:
 *
 * - **Which allocation applies.** A type may carry a reduced one for somebody still serving a
 *   qualifying period -- three days of sick leave on probation, the full allowance once
 *   confirmed. A figure written on the employee's own row beats both defaults, because
 *   somebody set it deliberately.
 * - **An earned type has no flat grant at all.** Falling back to a default is what once
 *   handed everybody the same entitlement the instant a balance was read, so somebody who
 *   joined in December held a full year of leave on their first day. For an earned type the
 *   figure starts at nothing and is whatever the accrual has credited.
 * - **Leave taken before this system counts as taken.** It is added to `used` rather than
 *   deducted from the allocation, because that is what it is: days off that happened. It
 *   therefore reads as "taken" wherever the breakdown is shown, which is the only place an
 *   employee could reconcile it.
 * - **Only approved leave reduces what is left.** Days awaiting a decision are reported
 *   separately, so a screen can show them without a request that may yet be refused reading
 *   as though it had already been taken.
 */
export function composeBalance(input: BalanceInput): BalanceFigures {
  const granted =
    input.qualifying && input.probationDefaultDays !== null
      ? input.probationDefaultDays
      : input.defaultDays;

  const allocated = input.accrues
    ? (input.storedAllocated ?? 0)
    : (input.storedAllocated ?? granted);

  const used = input.approvedDays + input.openingUsed;

  return {
    allocated,
    carriedForward: input.carriedForward,
    used,
    openingUsed: input.openingUsed,
    reserved: input.pendingDays,
    adjustments: input.adjustments,
    remaining: allocated + input.carriedForward + input.adjustments - used,
  };
}
