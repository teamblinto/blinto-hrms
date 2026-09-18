import { mayDecide, mayDecideOwn, mayManage, routeLeaveApproval } from './leave-approver';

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
  it('lets a manager decide their own reports and nobody else’s', () => {
    const route = routeLeaveApproval(REPORT, MANAGER);

    expect(mayDecide('TEAM', MANAGER, route)).toBe(true);
    expect(mayDecide('TEAM', 'another-manager', route)).toBe(false);
  });

  it('does not let HR decide a request routed to a manager', () => {
    /*
     * HR and the administrators are told about every request and can read every one; the
     * decision on a managed employee's leave is their manager's. Holding the whole
     * capability does not make somebody everybody's manager, and a manager who is away is
     * handled by naming another, not by HR reaching past them.
     */
    expect(mayDecide('ALL', HR_USER, routeLeaveApproval(REPORT, MANAGER))).toBe(false);
  });

  it('lets HR decide the requests that fall back to them', () => {
    // Somebody with no manager named routes to HR, and would otherwise have nobody.
    expect(mayDecide('ALL', HR_USER, routeLeaveApproval(REPORT, null))).toBe(true);
    expect(mayDecide('TEAM', MANAGER, routeLeaveApproval(REPORT, null))).toBe(false);
  });

  it('lets somebody who is their own manager decide their own request', () => {
    expect(mayDecide('TEAM', FOUNDER, routeLeaveApproval(FOUNDER, FOUNDER))).toBe(true);
  });

  it('does not let one self-managed person decide another’s', () => {
    expect(mayDecide('TEAM', MANAGER, routeLeaveApproval(FOUNDER, FOUNDER))).toBe(false);
    expect(mayDecide('ALL', HR_USER, routeLeaveApproval(FOUNDER, FOUNDER))).toBe(false);
  });

  it('refuses everybody else outright', () => {
    expect(mayDecide('NONE', MANAGER, routeLeaveApproval(REPORT, MANAGER))).toBe(false);
    expect(mayDecide('NONE', HR_USER, routeLeaveApproval(REPORT, null))).toBe(false);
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

describe('who may oversee leave that approved itself', () => {
  it('is the employee’s own manager, and nobody else with the same capability', () => {
    const route = routeLeaveApproval(REPORT, MANAGER);

    expect(mayManage('TEAM', MANAGER, route)).toBe(true);
    expect(mayManage('TEAM', 'another-manager', route)).toBe(false);
  });

  it('is not HR, even though HR could have decided it', () => {
    /*
     * The narrowing this function exists for. HR and the administrators are told that the
     * leave happened; the handover question and the power to move or call it off belong to
     * the one person responsible for the work. Holding the whole approval queue does not make
     * somebody everybody's manager.
     */
    expect(mayManage('ALL', HR_USER, routeLeaveApproval(REPORT, MANAGER))).toBe(false);
  });

  it('falls back to HR for somebody with no manager named', () => {
    // Their leave routes to HR, so HR is their manager for this purpose. Leaving it to nobody
    // would mean a leave with a handover question nobody could answer.
    expect(mayManage('ALL', HR_USER, routeLeaveApproval(REPORT, null))).toBe(true);
    expect(mayManage('TEAM', MANAGER, routeLeaveApproval(REPORT, null))).toBe(false);
  });

  it('lets somebody who is their own manager oversee their own leave', () => {
    expect(mayManage('TEAM', FOUNDER, routeLeaveApproval(FOUNDER, FOUNDER))).toBe(true);
    expect(mayManage('ALL', HR_USER, routeLeaveApproval(FOUNDER, FOUNDER))).toBe(false);
  });
});
