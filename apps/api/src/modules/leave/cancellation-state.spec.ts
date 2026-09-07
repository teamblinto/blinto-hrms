import { LeaveRequestStatus } from '../../database/enums';
import {
  cancellationOutcome,
  isCancellationPending,
  publishedLeaveStatus,
  type CancellationColumns,
} from './cancellation-state';

const REQUESTED = new Date('2026-09-05T04:00:00.000Z');
const REVIEWED = new Date('2026-09-05T09:00:00.000Z');

/** Approved leave that nobody has asked to cancel, which is the ordinary case. */
function leave(overrides: Partial<CancellationColumns> = {}): CancellationColumns {
  return {
    status: LeaveRequestStatus.APPROVED,
    cancellationRequestedAt: null,
    cancellationReviewedAt: null,
    ...overrides,
  };
}

describe('leave nobody has asked to cancel', () => {
  it('is published with the status it is stored as', () => {
    expect(publishedLeaveStatus(leave())).toBe('APPROVED');
    expect(publishedLeaveStatus(leave({ status: LeaveRequestStatus.PENDING }))).toBe('PENDING');
    expect(publishedLeaveStatus(leave({ status: LeaveRequestStatus.REJECTED }))).toBe('REJECTED');
    expect(cancellationOutcome(leave())).toBeNull();
    expect(isCancellationPending(leave())).toBe(false);
  });

  it('reports no cancellation for a request the employee simply withdrew', () => {
    /*
     * A draft or pending request taken back needs nobody's permission, so it is cancelled
     * outright and no cancellation record exists. Reporting one would invent an approval that
     * never happened.
     */
    const withdrawn = leave({ status: LeaveRequestStatus.CANCELLED });

    expect(publishedLeaveStatus(withdrawn)).toBe('CANCELLED');
    expect(cancellationOutcome(withdrawn)).toBeNull();
  });
});

describe('a cancellation waiting for a decision', () => {
  const waiting = leave({ cancellationRequestedAt: REQUESTED });

  it('is published as CANCELLATION_REQUESTED while the row stays approved', () => {
    /*
     * The distinction this module exists for. The leave is still approved in the database --
     * its days are still spent, it still shows on the calendar, the person is still away, and
     * the shift reminders still leave them alone -- and every reader of "is this approved"
     * keeps working without knowing cancellations exist.
     */
    expect(waiting.status).toBe(LeaveRequestStatus.APPROVED);
    expect(publishedLeaveStatus(waiting)).toBe('CANCELLATION_REQUESTED');
    expect(isCancellationPending(waiting)).toBe(true);
    expect(cancellationOutcome(waiting)).toBe('PENDING');
  });
});

describe('a cancellation that has been decided', () => {
  it('reads as approved once the leave is cancelled', () => {
    const allowed = leave({
      status: LeaveRequestStatus.CANCELLED,
      cancellationRequestedAt: REQUESTED,
      cancellationReviewedAt: REVIEWED,
    });

    expect(publishedLeaveStatus(allowed)).toBe('CANCELLED');
    expect(cancellationOutcome(allowed)).toBe('APPROVED');
    expect(isCancellationPending(allowed)).toBe(false);
  });

  it('reads as refused when the leave still stands', () => {
    /*
     * A refusal has to be its own answer rather than being inferred from the leave being
     * approved again: somebody who asked and was told no needs to see that, where a request
     * that quietly reverted would leave them unsure it had been sent at all.
     */
    const refused = leave({
      cancellationRequestedAt: REQUESTED,
      cancellationReviewedAt: REVIEWED,
    });

    expect(publishedLeaveStatus(refused)).toBe('APPROVED');
    expect(cancellationOutcome(refused)).toBe('REFUSED');
    expect(isCancellationPending(refused)).toBe(false);
  });

  it('is pending again once somebody asks a second time', () => {
    // Asking again clears the last decision, so the state is "waiting" and not "refused with
    // a newer request attached", which nothing could render.
    const asked = leave({ cancellationRequestedAt: REVIEWED, cancellationReviewedAt: null });

    expect(isCancellationPending(asked)).toBe(true);
    expect(cancellationOutcome(asked)).toBe('PENDING');
  });
});
