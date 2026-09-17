import { mayDecide, mayDecideOwn, routeLeaveApproval } from './leave-approver';

const MANAGER = 'manager-1';
const REPORT = 'report-1';
const HR_USER = 'hr-1';
const FOUNDER = 'founder-1';

describe('routing a leave request', () => {
  it('sends somebody to their manager', () => {
    expect(routeLeaveApproval(REPORT, MANAGER)).toEqual({
      to: 'MANAGER',
      managerUserId: MANAGER,
    });
  });

  it('sends somebody with no manager to HR, which is where everybody starts', () => {
    expect(routeLeaveApproval(REPORT, null)).toEqual({ to: 'HR', reason: 'NO_MANAGER' });
  });

  it('routes somebody set as their own manager to themselves', () => {
    // How the organisation records the people nobody sits above: their leave is theirs to
    // approve. An administrator has to name them, so it is an appointment rather than a gap.
    expect(routeLeaveApproval(FOUNDER, FOUNDER)).toEqual({ to: 'SELF', userId: FOUNDER });
  });
});

describe('who may decide', () => {
  it('lets HR decide anything routed to a manager', () => {
    // The override that keeps a request from being stuck behind a manager who is away.
    expect(mayDecide('ALL', HR_USER, routeLeaveApproval(REPORT, MANAGER))).toBe(true);
    expect(mayDecide('ALL', HR_USER, routeLeaveApproval(REPORT, null))).toBe(true);
  });

  it('lets a manager decide their own reports and nobody else’s', () => {
    expect(mayDecide('TEAM', MANAGER, routeLeaveApproval(REPORT, MANAGER))).toBe(true);
    // Another manager's report, and the same capability: the capability opens the endpoint,
    // the route decides the request.
    expect(mayDecide('TEAM', MANAGER, routeLeaveApproval('other', 'manager-2'))).toBe(false);
  });

  it('refuses a manager the requests that fall back to HR', () => {
    expect(mayDecide('TEAM', MANAGER, routeLeaveApproval(REPORT, null))).toBe(false);
  });

  it('lets somebody who is their own manager decide their own request', () => {
    expect(mayDecide('TEAM', FOUNDER, routeLeaveApproval(FOUNDER, FOUNDER))).toBe(true);
  });

  it('does not let one self-managed person decide another’s', () => {
    // Two people can each be their own manager without either gaining anything over the
    // other; a `SELF` route belongs to exactly one person.
    expect(mayDecide('TEAM', FOUNDER, routeLeaveApproval('other-founder', 'other-founder'))).toBe(
      false,
    );
  });

  it('refuses everybody else outright', () => {
    expect(mayDecide('NONE', REPORT, routeLeaveApproval(REPORT, MANAGER))).toBe(false);
  });
});

describe('deciding your own request', () => {
  it('is allowed only for somebody named as their own manager', () => {
    expect(mayDecideOwn(routeLeaveApproval(FOUNDER, FOUNDER), FOUNDER)).toBe(true);
  });

  it('is refused for everybody else, HR and administrators included', () => {
    /*
     * The safeguard the self-appointment is a deliberate exception to. Holding the whole
     * queue does not include your own request: an HR user may decide anybody's leave except
     * their own, which is the same principle that stops an administrator changing their own
     * role.
     */
    expect(mayDecideOwn(routeLeaveApproval(HR_USER, null), HR_USER)).toBe(false);
    expect(mayDecideOwn(routeLeaveApproval(REPORT, MANAGER), REPORT)).toBe(false);
    // And a manager cannot reach it by claiming somebody else's self-route.
    expect(mayDecideOwn(routeLeaveApproval(FOUNDER, FOUNDER), MANAGER)).toBe(false);
  });
});
