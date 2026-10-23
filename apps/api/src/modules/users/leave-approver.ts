import { Permission } from '@repo/types';

/**
 * Who decides a leave request, once the policy has not decided it already.
 *
 * `HR` is the ordinary answer and covers nearly everybody. `ADMIN` is the answer for somebody
 * who decides leave themselves -- an HR user's own request cannot be waved through by the
 * colleague sitting next to them. `SELF` is the one deliberate exception, and it is an
 * appointment rather than a gap: an administrator has to name somebody as their own manager,
 * which is how the organisation records the person nobody sits above.
 */
export type LeaveRoute = { to: 'SELF'; userId: string } | { to: 'ADMIN' } | { to: 'HR' };

/** Whoever the decision may be asked of. The session's own shape, narrowed to what is read. */
export interface LeaveActor {
  id: string;
  permissions: readonly Permission[];
}

/**
 * Whether somebody is an administrator, asked as a capability rather than as a role.
 *
 * `permission:manage` is the one capability an administrator holds and HR does not, and it is
 * never granted on its own -- the editor locks an administrator's switches on and offers this
 * one to nobody else. So it is the honest way to ask "is this the top of the tree" without
 * reaching for the role column, which the rest of this system deliberately does not read.
 */
function isAdministrator(actor: LeaveActor): boolean {
  return actor.permissions.includes(Permission.PERMISSION_MANAGE);
}

/**
 * Who decides this person's leave.
 *
 * The single rule the whole feature rests on, kept as a pure function so it can be stated
 * once and read by everything that needs it: the approval queue, the guard on a decision, and
 * the notification that tells somebody there is a decision to make. Three readers of one rule
 * is the only way they cannot drift apart.
 *
 * The line manager is deliberately not in it. They are told about every request and they
 * answer the handover, but the decision is HR's -- one desk, one policy, one queue, rather
 * than as many interpretations of the notice rules as there are managers.
 */
export function routeLeaveApproval(
  requesterId: string,
  managerUserId: string | null,
  requesterDecidesLeave: boolean,
  /**
   * Whether the requester is an administrator.
   *
   * Only an administrator named as their own manager decides their own leave: that is how the
   * organisation records the person nobody sits above, who is usually the only administrator
   * and would otherwise have nobody to ask. Anybody else named as their own manager is routed
   * like everybody else -- every request goes to HR, and an employee never approves their own.
   */
  requesterIsAdministrator = false,
): LeaveRoute {
  if (managerUserId === requesterId && requesterIsAdministrator) {
    return { to: 'SELF', userId: requesterId };
  }

  return requesterDecidesLeave ? { to: 'ADMIN' } : { to: 'HR' };
}

/**
 * Whether this actor may decide this request.
 *
 * Nobody decides their own, whatever they hold -- the same principle that stops an
 * administrator changing their own role -- unless they were explicitly appointed as their own
 * manager. Beyond that the capability is the whole of it: `leave:approve` decides an ordinary
 * employee's request, and only an administrator decides the request of somebody who holds
 * `leave:approve` themselves.
 */
export function mayDecide(actor: LeaveActor, route: LeaveRoute, requesterId: string): boolean {
  if (route.to === 'SELF') {
    return route.userId === actor.id;
  }

  if (actor.id === requesterId) {
    return false;
  }

  return route.to === 'ADMIN'
    ? isAdministrator(actor)
    : actor.permissions.includes(Permission.LEAVE_APPROVE);
}

/** Whether a person deciding their own request was appointed to, read by the self-review guard. */
export function decidesOwn(route: LeaveRoute, actorId: string): boolean {
  return route.to === 'SELF' && route.userId === actorId;
}

/**
 * Whether this actor may oversee this employee's leave: answer the handover, suggest other
 * dates.
 *
 * A different question from deciding it, and asked of a different person. The decision is
 * HR's; these two belong to the one person who knows what the absence costs the work, which
 * is the employee's named manager and nobody else. There is no fallback: somebody with no
 * manager named has nobody to hand work over to, so the question does not exist for them
 * rather than falling to HR.
 */
export function mayManage(
  actorId: string,
  employeeId: string,
  managerUserId: string | null,
): boolean {
  return managerUserId !== null && managerUserId === actorId && actorId !== employeeId;
}
