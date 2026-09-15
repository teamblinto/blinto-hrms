import { mayDecide, routeLeaveApproval, type RoutingTeam } from './leave-approver';

const LEAD = 'lead-1';
const MEMBER = 'member-1';
const HR_USER = 'hr-1';

function team(overrides: Partial<RoutingTeam> = {}): RoutingTeam {
  return { id: 'team-1', isActive: true, leadUserId: LEAD, ...overrides };
}

describe('routing a leave request', () => {
  it('sends a member to their own team lead', () => {
    expect(routeLeaveApproval(MEMBER, team())).toEqual({
      to: 'LEAD',
      leadUserId: LEAD,
      teamId: 'team-1',
    });
  });

  it("sends the lead's own request to HR, which is the point of having a lead", () => {
    // The same principle that stops an HR user approving their own leave, one level down:
    // nobody signs off their own absence.
    expect(routeLeaveApproval(LEAD, team())).toEqual({ to: 'HR', reason: 'IS_LEAD' });
  });

  it('sends somebody in no team to HR, which is everybody until a team exists', () => {
    expect(routeLeaveApproval(MEMBER, null)).toEqual({ to: 'HR', reason: 'NO_TEAM' });
  });

  it('falls back to HR for a team that has no lead or has been switched off', () => {
    expect(routeLeaveApproval(MEMBER, team({ leadUserId: null }))).toEqual({
      to: 'HR',
      reason: 'NO_LEAD',
    });
    expect(routeLeaveApproval(MEMBER, team({ isActive: false }))).toEqual({
      to: 'HR',
      reason: 'INACTIVE_TEAM',
    });
  });
});

describe('who may decide', () => {
  it('lets HR decide anything, including a request routed to a lead', () => {
    // The override that keeps a request from being stuck behind a lead who is away.
    expect(mayDecide('ALL', HR_USER, routeLeaveApproval(MEMBER, team()))).toBe(true);
    expect(mayDecide('ALL', HR_USER, routeLeaveApproval(MEMBER, null))).toBe(true);
  });

  it('lets a lead decide their own members and nobody else', () => {
    expect(mayDecide('TEAM', LEAD, routeLeaveApproval(MEMBER, team()))).toBe(true);
    expect(
      mayDecide('TEAM', LEAD, routeLeaveApproval('other', team({ id: 'team-2', leadUserId: 'x' }))),
    ).toBe(false);
  });

  it('refuses a lead the requests that fall back to HR, their own included', () => {
    expect(mayDecide('TEAM', LEAD, routeLeaveApproval(LEAD, team()))).toBe(false);
    expect(mayDecide('TEAM', LEAD, routeLeaveApproval(MEMBER, null))).toBe(false);
  });

  it('refuses everybody else outright', () => {
    expect(mayDecide('NONE', MEMBER, routeLeaveApproval(MEMBER, team()))).toBe(false);
  });
});
