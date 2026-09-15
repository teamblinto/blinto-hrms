import type { LeaveApprovalScope } from '@repo/types';

/** A team as the routing needs it: who leads it, and whether it is still in use. */
export interface RoutingTeam {
  id: string;
  isActive: boolean;
  leadUserId: string | null;
}

/**
 * Why a request ended up with HR rather than with a lead.
 *
 * Carried rather than collapsed to a null approver because the four cases are genuinely
 * different to anyone reading a screen or a log: "this person is in no team" is an
 * organisational gap somebody may want to close, while "this person *is* the lead" is the
 * rule working exactly as intended and nothing to act on.
 */
export type HrReason = 'NO_TEAM' | 'INACTIVE_TEAM' | 'NO_LEAD' | 'IS_LEAD';

export type LeaveRoute =
  { to: 'LEAD'; leadUserId: string; teamId: string } | { to: 'HR'; reason: HrReason };

/**
 * Who decides this person's leave.
 *
 * The single rule the whole feature rests on, kept as a pure function so it can be stated
 * once and read by everything that needs it: the approval queue, the guard on a decision, and
 * the notification that tells somebody there is a decision to make. Three readers of one rule
 * is the only way they cannot drift apart.
 *
 * A lead's own request goes to HR. That is not a special case bolted on -- it is the same
 * principle that already stops an HR user approving their own leave, applied one level down.
 * Somebody who could sign off their own absence is not being approved by anybody.
 *
 * Everything else that is not a live team with a live lead also lands on HR: no team, a team
 * switched off, a team whose lead has left. HR is the floor, and there is deliberately no
 * state in which a request has no approver at all.
 */
export function routeLeaveApproval(requesterId: string, team: RoutingTeam | null): LeaveRoute {
  if (!team) {
    return { to: 'HR', reason: 'NO_TEAM' };
  }

  if (!team.isActive) {
    return { to: 'HR', reason: 'INACTIVE_TEAM' };
  }

  if (!team.leadUserId) {
    return { to: 'HR', reason: 'NO_LEAD' };
  }

  if (team.leadUserId === requesterId) {
    return { to: 'HR', reason: 'IS_LEAD' };
  }

  return { to: 'LEAD', leadUserId: team.leadUserId, teamId: team.id };
}

/**
 * Whether this actor may decide this request.
 *
 * `ALL` covers everything, which is the override HR and administrators keep: a lead goes on
 * leave, leaves the company, or is simply slow, and a request nobody senior could reach would
 * sit there. `TEAM` is exactly the requests routed to this actor -- their own members, and
 * not the lead of another team who happens to sit in their department.
 *
 * Self-review is refused at both scopes and is checked by the caller, which already refuses
 * it for HR. Routing a lead's own request to HR means the check should never fire for a lead,
 * but "should" is doing enough work elsewhere without being load-bearing here too.
 */
export function mayDecide(scope: LeaveApprovalScope, actorId: string, route: LeaveRoute): boolean {
  if (scope === 'ALL') {
    return true;
  }

  return scope === 'TEAM' && route.to === 'LEAD' && route.leadUserId === actorId;
}
