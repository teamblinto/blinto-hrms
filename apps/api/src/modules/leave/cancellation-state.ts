import type { LeaveRequestStatus as WireLeaveRequestStatus } from '@repo/types';

import { LeaveRequestStatus } from '../../database/enums';

/** The three columns the cancellation state is read from, plus the stored status. */
export interface CancellationColumns {
  status: LeaveRequestStatus;
  cancellationRequestedAt: Date | null;
  cancellationReviewedAt: Date | null;
}

export type CancellationOutcome = 'PENDING' | 'APPROVED' | 'REFUSED';

/**
 * Whether a cancellation has been asked for and not yet decided.
 *
 * The one predicate the decision endpoints and the approval queue both need, so that
 * "waiting for HR" cannot mean one thing to the queue and another to the endpoint that acts
 * on it.
 */
export function isCancellationPending(row: CancellationColumns): boolean {
  return (
    row.status === LeaveRequestStatus.APPROVED &&
    row.cancellationRequestedAt !== null &&
    row.cancellationReviewedAt === null
  );
}

/**
 * What became of the ask to cancel, or null if nobody asked.
 *
 * `REFUSED` exists as its own answer rather than being inferred from the leave still being
 * approved. An employee who asked and was told no needs to see that; a request that quietly
 * reverted to "approved" would leave them unsure whether it had been sent at all.
 */
export function cancellationOutcome(row: CancellationColumns): CancellationOutcome | null {
  if (row.cancellationRequestedAt === null) {
    return null;
  }

  if (row.cancellationReviewedAt === null) {
    return 'PENDING';
  }

  // Reviewed, so the stored status says which way it went: cancelled means it was allowed,
  // and anything else means the leave still stands.
  return row.status === LeaveRequestStatus.CANCELLED ? 'APPROVED' : 'REFUSED';
}

/**
 * The status a client is told, which is not always the one stored.
 *
 * A leave whose cancellation is awaiting a decision stays `APPROVED` in the database,
 * because that is what it still is: the days are still spent, it still shows on the calendar,
 * the person is still away, and the shift reminders still leave them alone. Four places
 * outside this module decide those things from `status = 'APPROVED'`, and a stored
 * `CANCELLATION_REQUESTED` would have had to be threaded through every one of them, with each
 * omission being a silent bug -- somebody dropping off the calendar because they had asked to
 * cancel.
 *
 * So the distinction is made here, on the way out, where only the screens that care about it
 * can see it. The same choice as the announcement board and the polls: a state that is
 * computed from its columns cannot fall out of step with them.
 */
export function publishedLeaveStatus(row: CancellationColumns): WireLeaveRequestStatus {
  return isCancellationPending(row) ? 'CANCELLATION_REQUESTED' : row.status;
}
