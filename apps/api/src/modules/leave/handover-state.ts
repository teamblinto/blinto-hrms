/**
 * Whether somebody else is named as this employee's manager.
 *
 * The one condition the handover question hangs on, read by the request mapper and the score
 * alike so the two cannot disagree. No manager named, or somebody who is their own, has
 * nobody to hand work over to: the question does not exist for them and nothing is deducted.
 * HR is not a stand-in for a manager here, even though the decision on their leave falls
 * to HR.
 */
export function hasDistinctManager(request: {
  userId: string;
  user: { managerUserId: string | null };
}): boolean {
  return request.user.managerUserId !== null && request.user.managerUserId !== request.userId;
}
