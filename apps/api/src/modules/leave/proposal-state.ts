/** The columns a manager's proposal -- other dates, or a cancellation -- is read from. */
export interface ProposalColumns {
  proposalKind: 'CHANGE' | 'CANCEL' | null;
  proposedAt: Date | null;
  proposedStartDate: string | null;
  proposedEndDate: string | null;
  proposalDecidedAt: Date | null;
  proposalAccepted: boolean | null;
}

export type ProposalOutcome = 'PENDING' | 'ACCEPTED' | 'DECLINED';

/**
 * Whether a manager has asked something the employee has not answered yet.
 *
 * The one predicate the endpoints and the employee's own leave list both read, so "waiting
 * on you" cannot mean one thing to the badge and another to the button under it.
 */
export function isProposalPending(row: ProposalColumns): boolean {
  return row.proposedAt !== null && row.proposalDecidedAt === null;
}

/** Whether what is waiting is a cancellation rather than a change of dates. */
export function isCancellationProposed(row: ProposalColumns): boolean {
  return isProposalPending(row) && row.proposalKind === 'CANCEL';
}

/**
 * What became of the proposal, or null when nobody has made one.
 *
 * `DECLINED` is its own answer rather than being inferred from the dates still being the
 * original ones. A manager who suggested moving a leave and was turned down needs to see
 * that they were; a row that silently reverted would leave them unsure whether the employee
 * had been asked at all.
 */
export function proposalOutcome(row: ProposalColumns): ProposalOutcome | null {
  if (row.proposedAt === null) {
    return null;
  }

  if (row.proposalDecidedAt === null) {
    return 'PENDING';
  }

  return row.proposalAccepted ? 'ACCEPTED' : 'DECLINED';
}
