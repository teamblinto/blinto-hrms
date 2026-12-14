import type { LeaveStatus } from '@repo/types';
import { describe, expect, it } from 'vitest';

import {
  type Actor,
  canAddMember,
  canApplyLeave,
  canRequestCorrections,
  canAskReview,
  canAssignLeads,
  canDecideLeave,
  canEditMember,
  canExcuseLeave,
  canKeepOrReopen,
  canManage,
  canManageEvents,
  canOpenLeaveRequest,
  canMarkAttendanceException,
  canReadFile,
  canReviewCorrection,
  canSeeExceptionNote,
  canSeeLeaveDetailsOnCalendar,
  canSeeLeaveQueue,
  canSeeTeamAttendance,
  canViewLeaveRequest,
  canViewPersonRecords,
  canWithdrawLeave,
  employmentLocked,
  finalBy,
  firstStatus,
  hasAward,
  hasCorrections,
  type Subject,
} from './policy';

// Fictional org: department D (led by `lead`), department X (led by `otherLead`).
const emp: Actor = { id: 'emp', role: 'EMPLOYEE', departmentId: 'D', leadsDepartmentId: null };
const lead: Actor = { id: 'lead', role: 'EMPLOYEE', departmentId: 'D', leadsDepartmentId: 'D' };
const otherLead: Actor = {
  id: 'xlead',
  role: 'EMPLOYEE',
  departmentId: 'X',
  leadsDepartmentId: 'X',
};
const hr: Actor = { id: 'hr', role: 'HR', departmentId: 'P', leadsDepartmentId: null };
const hr2: Actor = { id: 'hr2', role: 'HR', departmentId: 'P', leadsDepartmentId: null };
const admin: Actor = { id: 'admin', role: 'ADMIN', departmentId: 'L', leadsDepartmentId: null };
const owner: Actor = { id: 'owner', role: 'OWNER', departmentId: 'L', leadsDepartmentId: null };

const actors = { emp, lead, otherLead, hr, admin, owner };
type Name = keyof typeof actors;
const all = Object.keys(actors) as Name[];

function expectOnly(fn: (a: Actor) => boolean, allowed: Name[]): void {
  for (const name of all) {
    expect(fn(actors[name]), name).toBe(allowed.includes(name));
  }
}

describe('role capabilities (§3.3)', () => {
  it('manage-level actions are HR, Admin and Owner', () => {
    for (const fn of [canManage, canAddMember, canManageEvents]) {
      expectOnly(fn, ['hr', 'admin', 'owner']);
    }
  });

  it('only Admin and Owner assign leads', () => {
    expectOnly(canAssignLeads, ['admin', 'owner']);
  });

  it('team attendance and the leave queue are for managers and leads', () => {
    expectOnly(canSeeTeamAttendance, ['lead', 'otherLead', 'hr', 'admin', 'owner']);
    expectOnly(canSeeLeaveQueue, ['lead', 'otherLead', 'hr', 'admin', 'owner']);
  });

  it('the owner applies for no leave, has no corrections and no award (D13)', () => {
    expectOnly(canApplyLeave, ['emp', 'lead', 'otherLead', 'hr', 'admin']);
    expectOnly(hasCorrections, ['emp', 'lead', 'otherLead', 'hr', 'admin']);
    expectOnly(hasAward, ['emp', 'lead', 'otherLead', 'hr', 'admin']);
  });

  it('a system account is a login, not a person: no leave and no corrections of its own', () => {
    const system: Actor = { ...admin, id: 'system', isSystemAccount: true };

    expect(canApplyLeave(system)).toBe(false);
    expect(canRequestCorrections(system)).toBe(false);
    expect(canApplyLeave(admin)).toBe(true);
    expect(canRequestCorrections(admin)).toBe(true);
  });

  it('finalBy follows the level of the requester', () => {
    expect(finalBy(emp)).toBe('HR');
    expect(finalBy(hr)).toBe('Admin');
    expect(finalBy(admin)).toBe('Owner');
    expect(finalBy(owner)).toBe('Owner');
  });
});

describe('member editing', () => {
  it('edits self or people strictly below', () => {
    expectOnly((a) => canEditMember(a, emp), ['hr', 'admin', 'owner']);
    expectOnly((a) => canEditMember(a, hr), ['hr', 'admin', 'owner']);
    expect(canEditMember(hr2, hr)).toBe(false);
    expectOnly((a) => canEditMember(a, admin), ['admin', 'owner']);
    expectOnly((a) => canEditMember(a, owner), ['owner']);
  });

  it('locks employment for self and for the owner', () => {
    expect(employmentLocked(hr, hr)).toBe(true);
    expect(employmentLocked(admin, owner)).toBe(true);
    expect(employmentLocked(hr, emp)).toBe(false);
  });
});

describe('records visibility', () => {
  it('self, managers and the own lead see person records', () => {
    expectOnly((a) => canViewPersonRecords(a, emp), ['emp', 'lead', 'hr', 'admin', 'owner']);
    expectOnly(
      (a) => canViewLeaveRequest(a, { userId: emp.id }, emp),
      ['emp', 'lead', 'hr', 'admin', 'owner'],
    );
  });

  it("request details (colleagues' leave) are for HR-family and the department's lead", () => {
    expectOnly((a) => canOpenLeaveRequest(a, emp), ['lead', 'hr', 'admin', 'owner']);
    expectOnly((a) => canOpenLeaveRequest(a, lead), ['lead', 'hr', 'admin', 'owner']);
  });

  it('calendar leave details are for managers and the owner of the leave', () => {
    expectOnly((a) => canSeeLeaveDetailsOnCalendar(a, emp.id), ['emp', 'hr', 'admin', 'owner']);
  });

  it('exception notes are for managers other than the person', () => {
    expectOnly((a) => canSeeExceptionNote(a, emp), ['hr', 'admin', 'owner']);
    expect(canSeeExceptionNote(hr, hr)).toBe(false);
  });
});

describe('leave state machine', () => {
  const pm = { userId: emp.id, status: 'PENDING_MANAGER' as const };
  const pf = { userId: emp.id, status: 'PENDING_FINAL' as const };

  it('manager step is decided by the lead of the requester only', () => {
    expectOnly((a) => canDecideLeave(a, pm, emp), ['lead']);
  });

  it('final step is decided by someone above the requester', () => {
    expectOnly((a) => canDecideLeave(a, pf, emp), ['hr', 'admin', 'owner']);
    expectOnly(
      (a) => canDecideLeave(a, { userId: hr.id, status: 'PENDING_FINAL' }, hr),
      ['admin', 'owner'],
    );
    expectOnly(
      (a) => canDecideLeave(a, { userId: admin.id, status: 'PENDING_FINAL' }, admin),
      ['owner'],
    );
  });

  it('nobody decides their own request', () => {
    expect(canDecideLeave(hr, { userId: hr.id, status: 'PENDING_FINAL' }, hr)).toBe(false);
    expect(canDecideLeave(lead, { userId: lead.id, status: 'PENDING_MANAGER' }, lead)).toBe(false);
  });

  it('decided requests cannot be decided again', () => {
    expect(canDecideLeave(admin, { userId: emp.id, status: 'APPROVED' }, emp)).toBe(false);
  });

  it('only the requester withdraws pending or approved leave until its first day', () => {
    const today = '2026-11-02';
    const own = (status: LeaveStatus, from = today) => ({ userId: emp.id, status, from });
    expectOnly((a) => canWithdrawLeave(a, { ...pm, from: today }, today), ['emp']);
    expect(canWithdrawLeave(emp, own('PENDING_FINAL'), today)).toBe(true);
    expect(canWithdrawLeave(emp, own('APPROVED'), today)).toBe(true);
    expect(canWithdrawLeave(emp, own('APPROVED', '2026-11-01'), today)).toBe(false);
    expect(canWithdrawLeave(emp, own('PENDING_MANAGER', '2026-11-01'), today)).toBe(false);
    for (const s of ['REJECTED', 'WITHDRAWN', 'DRAFT'] as const)
      expect(canWithdrawLeave(emp, own(s, '2026-12-01'), today)).toBe(false);
  });

  it('only the requester asks for review of a rejection, once', () => {
    const rejected = { userId: emp.id, status: 'REJECTED' as const, reviewState: null };
    expectOnly((a) => canAskReview(a, rejected), ['emp']);
    expect(canAskReview(emp, { ...rejected, reviewState: 'KEPT' })).toBe(false);
    expect(canAskReview(emp, { ...rejected, reviewState: 'REQUESTED' })).toBe(false);
    // Reopened, then rejected again: a second review (leave.js:76).
    expect(canAskReview(emp, { ...rejected, reviewState: 'REOPENED' })).toBe(true);
  });

  it('keep/reopen needs a requested review and someone above', () => {
    const r = { status: 'REJECTED' as const, reviewState: 'REQUESTED' as const };
    expectOnly((a) => canKeepOrReopen(a, r, emp), ['hr', 'admin', 'owner']);
    expect(canKeepOrReopen(admin, { ...r, reviewState: null }, emp)).toBe(false);
  });

  it('excusing needs a manager above, an unexcused request and a break', () => {
    expectOnly((a) => canExcuseLeave(a, { excusedAt: null }, emp, 1), ['hr', 'admin', 'owner']);
    expect(canExcuseLeave(admin, { excusedAt: null }, emp, 0)).toBe(false);
    expect(canExcuseLeave(admin, { excusedAt: '2026-12-01T00:00:00Z' }, emp, 1)).toBe(false);
    expect(canExcuseLeave(hr, { excusedAt: null }, hr2, 1)).toBe(false);
  });

  it('firstStatus skips the manager step without a lead, for the lead and for an owner lead', () => {
    const leadSubject: Subject = lead;
    expect(firstStatus(emp, leadSubject)).toBe('PENDING_MANAGER');
    expect(firstStatus(emp, null)).toBe('PENDING_FINAL');
    expect(firstStatus(lead, leadSubject)).toBe('PENDING_FINAL');
    expect(firstStatus(emp, owner)).toBe('PENDING_FINAL');
  });
});

describe('corrections and attendance exceptions', () => {
  it('reviews pending corrections of people below', () => {
    expectOnly((a) => canReviewCorrection(a, { status: 'PENDING' }, emp), ['hr', 'admin', 'owner']);
    expect(canReviewCorrection(hr, { status: 'PENDING' }, hr2)).toBe(false);
    expect(canReviewCorrection(admin, { status: 'PENDING' }, hr)).toBe(true);
    expect(canReviewCorrection(admin, { status: 'APPROVED' }, emp)).toBe(false);
  });

  it('marks exceptions only for excusable, unexcused days of people below', () => {
    expectOnly((a) => canMarkAttendanceException(a, emp, true, false), ['hr', 'admin', 'owner']);
    expect(canMarkAttendanceException(hr, emp, false, false)).toBe(false);
    expect(canMarkAttendanceException(hr, emp, true, true)).toBe(false);
  });
});

describe('canReadFile', () => {
  const file = (purpose: Parameters<typeof canReadFile>[1]['purpose']) => ({
    purpose,
    subject: emp,
    uploadedById: emp.id,
  });

  it('avatars are public to signed-in users', () => {
    expectOnly((a) => canReadFile(a, file('AVATAR'), {}), all);
  });

  it('leave attachments follow the linked request', () => {
    expect(canReadFile(emp, file('LEAVE_ATTACHMENT'), { canViewLinkedLeave: true })).toBe(true);
    expect(canReadFile(admin, file('LEAVE_ATTACHMENT'), {})).toBe(false);
  });

  it('medical certificates are for managers above the person, not the uploader', () => {
    expectOnly((a) => canReadFile(a, file('MEDICAL_CERTIFICATE'), {}), ['hr', 'admin', 'owner']);
  });

  it('correction evidence is for the person and managers above', () => {
    expectOnly(
      (a) => canReadFile(a, file('CORRECTION_EVIDENCE'), {}),
      ['emp', 'hr', 'admin', 'owner'],
    );
  });

  it('exception evidence is for managers other than the person', () => {
    for (const purpose of ['ATTENDANCE_EXCEPTION_EVIDENCE', 'LEAVE_EXCEPTION_EVIDENCE'] as const) {
      expectOnly((a) => canReadFile(a, file(purpose), {}), ['hr', 'admin', 'owner']);
    }
  });
});
