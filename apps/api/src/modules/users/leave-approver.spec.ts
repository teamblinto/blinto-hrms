import { Permission } from '@repo/types';

import {
  decidesOwn,
  type LeaveActor,
  mayDecide,
  mayManage,
  routeLeaveApproval,
} from './leave-approver';

const MANAGER = 'manager-1';
const REPORT = 'report-1';
const FOUNDER = 'founder-1';

/** An ordinary employee: no say in anybody's leave, including their own. */
const employee = (id: string): LeaveActor => ({ id, permissions: [Permission.LEAVE_SELF] });
/** A line manager: the derived report-scoped capability, and nothing that decides. */
const manager = (id: string): LeaveActor => ({
  id,
  permissions: [Permission.LEAVE_SELF, Permission.LEAVE_APPROVE_REPORTS],
});
const hr = (id: string): LeaveActor => ({
  id,
  permissions: [Permission.LEAVE_SELF, Permission.LEAVE_APPROVE, Permission.LEAVE_READ_ANY],
});
const admin = (id: string): LeaveActor => ({
  id,
  permissions: [
    Permission.LEAVE_SELF,
    Permission.LEAVE_APPROVE,
    Permission.LEAVE_READ_ANY,
    Permission.PERMISSION_MANAGE,
  ],
});

/** An ordinary employee's request: a manager named, no say in leave of their own. */
const ordinary = routeLeaveApproval(REPORT, MANAGER, false);

describe('routing a leave request', () => {
  it('sends an ordinary request to HR, whether or not a manager is named', () => {
    // The line manager is told about it and answers the handover; the decision is one desk's.
    expect(ordinary).toEqual({ to: 'HR' });
    expect(routeLeaveApproval(REPORT, null, false)).toEqual({ to: 'HR' });
  });

  it('sends the request of somebody who decides leave to an administrator', () => {
    // An HR user's own leave cannot be waved through by the colleague sitting next to them.
    expect(routeLeaveApproval('hr-1', MANAGER, true)).toEqual({ to: 'ADMIN' });
  });

  it('never lets an employee named as their own manager decide their own leave', () => {
    /*
     * Every request goes to HR. Somebody set as their own manager who is not an administrator
     * is routed like everybody else -- otherwise their request would wait on themselves, and
     * an employee holds no approval rights to answer it with.
     */
    expect(routeLeaveApproval(REPORT, REPORT, false)).toEqual({ to: 'HR' });
    expect(mayDecide(admin('admin-1'), routeLeaveApproval(REPORT, REPORT, false), REPORT)).toBe(
      true,
    );
    expect(mayDecide(hr('hr-1'), routeLeaveApproval(REPORT, REPORT, false), REPORT)).toBe(true);

    // An HR user named as their own manager goes to an administrator, like any HR request.
    expect(routeLeaveApproval('hr-1', 'hr-1', true)).toEqual({ to: 'ADMIN' });
    expect(decidesOwn(routeLeaveApproval('hr-1', 'hr-1', true), 'hr-1')).toBe(false);
  });

  it('routes an administrator set as their own manager to themselves', () => {
    /*
     * How the organisation records the person nobody sits above, and the one case the
     * administrator rule cannot answer: that person is usually the only administrator, so
     * "another administrator" would be nobody at all. An administrator has to name them,
     * which makes it an appointment rather than a gap.
     */
    expect(routeLeaveApproval(FOUNDER, FOUNDER, true, true)).toEqual({
      to: 'SELF',
      userId: FOUNDER,
    });
  });
});

describe('who may decide', () => {
  it('lets HR decide an ordinary employee’s request', () => {
    expect(mayDecide(hr('hr-1'), ordinary, REPORT)).toBe(true);
    expect(mayDecide(admin('admin-1'), ordinary, REPORT)).toBe(true);
  });

  it('does not let the line manager decide, whatever they used to', () => {
    // The change this rewrite is about: a manager is told, and answers the handover, and
    // decides nothing. The capability that opens the handover endpoint decides no request.
    expect(mayDecide(manager(MANAGER), ordinary, REPORT)).toBe(false);
    expect(mayDecide(employee('someone'), ordinary, REPORT)).toBe(false);
  });

  it('gives an HR user’s own request to an administrator and to nobody in HR', () => {
    const route = routeLeaveApproval('hr-1', MANAGER, true);

    expect(mayDecide(admin('admin-1'), route, 'hr-1')).toBe(true);
    expect(mayDecide(hr('hr-2'), route, 'hr-1')).toBe(false);
    // Not even the administrator whose request it is.
    expect(mayDecide(admin('admin-1'), route, 'admin-1')).toBe(false);
  });

  it('refuses everybody their own request unless they were appointed to it', () => {
    expect(mayDecide(hr('hr-1'), routeLeaveApproval('hr-1', MANAGER, true), 'hr-1')).toBe(false);
    expect(mayDecide(employee(REPORT), ordinary, REPORT)).toBe(false);
    expect(
      mayDecide(admin(FOUNDER), routeLeaveApproval(FOUNDER, FOUNDER, true, true), FOUNDER),
    ).toBe(true);
  });

  it('does not let anybody else reach a self-managed person’s request', () => {
    const route = routeLeaveApproval(FOUNDER, FOUNDER, true, true);

    expect(mayDecide(hr('hr-1'), route, FOUNDER)).toBe(false);
    expect(mayDecide(admin('admin-1'), route, FOUNDER)).toBe(false);
  });
});

describe('deciding your own request', () => {
  it('is allowed only for somebody named as their own manager', () => {
    expect(decidesOwn(routeLeaveApproval(FOUNDER, FOUNDER, true, true), FOUNDER)).toBe(true);
  });

  it('is refused for everybody else, HR and administrators included', () => {
    /*
     * The safeguard the self-appointment is a deliberate exception to. Holding the whole
     * queue does not include your own request: an HR user may decide anybody's leave except
     * their own, which is the same principle that stops an administrator changing their own
     * role.
     */
    expect(decidesOwn(routeLeaveApproval('hr-1', null, true), 'hr-1')).toBe(false);
    expect(decidesOwn(ordinary, REPORT)).toBe(false);
    // And nobody reaches it by claiming somebody else's self-route.
    expect(decidesOwn(routeLeaveApproval(FOUNDER, FOUNDER, true, true), MANAGER)).toBe(false);
  });
});

describe('who may oversee leave: the handover and the suggested dates', () => {
  it('is the employee’s own manager, and nobody else', () => {
    expect(mayManage(MANAGER, REPORT, MANAGER)).toBe(true);
    expect(mayManage('another-manager', REPORT, MANAGER)).toBe(false);
    /*
     * Not HR, even though HR decides the request and is told when the policy grants it. The
     * handover question belongs to the one person responsible for the work; deciding leave
     * does not make somebody everybody's manager.
     */
    expect(mayManage('hr-1', REPORT, MANAGER)).toBe(false);
  });

  it('has no fallback for somebody with no manager named', () => {
    // Nobody to hand work over to, so the question does not exist for them rather than
    // falling to HR. Their request still routes to HR for the decision itself.
    expect(mayManage('hr-1', REPORT, null)).toBe(false);
    expect(mayDecide(hr('hr-1'), routeLeaveApproval(REPORT, null, false), REPORT)).toBe(true);
  });

  it('is nobody’s for somebody who is their own manager', () => {
    // Handing work over to yourself is not a handover, and the score asks nothing of them.
    expect(mayManage(FOUNDER, FOUNDER, FOUNDER)).toBe(false);
    expect(mayManage('hr-1', FOUNDER, FOUNDER)).toBe(false);
  });
});
