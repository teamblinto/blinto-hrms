import type { LeaveApprovalScope } from '@repo/types';

export type LeaveRoute =
  | { to: 'MANAGER'; managerUserId: string }
  | { to: 'SELF'; userId: string }
  | { to: 'HR'; reason: 'NO_MANAGER' };

/**
 * Who decides this person's leave.
 *
 * The single rule the whole feature rests on, kept as a pure function so it can be stated
 * once and read by everything that needs it: the approval queue, the guard on a decision, and
 * the notification that tells somebody there is a decision to make. Three readers of one rule
 * is the only way they cannot drift apart.
 *
 * Somebody set as their own manager decides their own request. That is the one place this
 * system lets anybody sign off their own absence, and it is an appointment rather than a gap
 * -- an administrator has to name them as their own manager, which is how the organisation
 * records the people nobody sits above. Every other self-review is still refused.
 *
 * No manager named lands on HR, which is where everybody starts and where anybody whose
 * manager has left returns to. There is deliberately no state in which a request has no
 * approver at all.
 */
export function routeLeaveApproval(requesterId: string, managerUserId: string | null): LeaveRoute {
  if (!managerUserId) {
    return { to: 'HR', reason: 'NO_MANAGER' };
  }

  if (managerUserId === requesterId) {
    return { to: 'SELF', userId: requesterId };
  }

  return { to: 'MANAGER', managerUserId };
}

/**
 * Whether this actor may decide this request.
 *
 * The employee's manager, and nobody else with the same capability: a manager may not decide
 * the leave of somebody who reports to a different manager. The capability opens the
 * endpoint; the route decides the request.
 *
 * HR and the administrators are deliberately *not* an override here. They hold `ALL` and
 * are told about every request, but the decision on a managed employee's leave belongs to
 * the person responsible for the work -- the same rule as {@link mayManage}, because it is
 * the same relationship. What `ALL` still decides is the leave of anybody with no manager
 * named, which routes to HR and would otherwise have nobody to answer it. A manager who is
 * away is handled by naming another manager, not by HR reaching past them.
 */
export function mayDecide(scope: LeaveApprovalScope, actorId: string, route: LeaveRoute): boolean {
  if (scope === 'NONE') {
    return false;
  }

  return mayManage(scope, actorId, route);
}

/**
 * Whether a person deciding their own request is allowed here.
 *
 * Asked separately from {@link mayDecide} because the two answer different questions, and
 * collapsing them would quietly widen the second. This one is read by the self-review guard,
 * which refuses everybody by default: HR may decide anything *except* their own leave, and
 * that stays true even though their scope is `ALL`. Only an explicit self-appointment lifts
 * it.
 */
export function mayDecideOwn(route: LeaveRoute, actorId: string): boolean {
  return route.to === 'SELF' && route.userId === actorId;
}

/**
 * Whether this actor may oversee leave that approved itself.
 *
 * Narrower than {@link mayDecide}, and that is the whole point. Auto-approved leave is
 * announced to HR and to the administrators so they know it happened, but the actions on it
 * -- proposing a change, cancelling it, recording the handover -- belong to the one person
 * who knows what the absence costs the work. Holding `ALL` does not make somebody everybody's
 * manager, so HR seeing a leave is not HR moving it.
 *
 * The exception is an employee with no manager named. Their leave routes to HR, so HR *is*
 * their manager for this purpose; leaving it to nobody would mean a leave with no handover
 * question and no way to raise one.
 */
export function mayManage(scope: LeaveApprovalScope, actorId: string, route: LeaveRoute): boolean {
  if (route.to === 'MANAGER') {
    return route.managerUserId === actorId;
  }

  if (route.to === 'SELF') {
    return route.userId === actorId;
  }

  return scope === 'ALL';
}
