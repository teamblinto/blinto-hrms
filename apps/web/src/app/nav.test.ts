import type { Actor } from '@repo/domain';
import { describe, expect, it } from 'vitest';

import { makeUser } from '@/lib/test-utils';

import { navFor, ownActionsPath, roleLabel, tabsFor, titleFor } from './nav';

const actor = (role: Actor['role'], leads: string | null = null): Actor => ({
  id: 'me',
  role,
  departmentId: 'd1',
  leadsDepartmentId: leads,
});
const labels = (a: Actor) => navFor(a).map((n) => n.label);
const tabs = (a: Actor) => tabsFor(a).map((t) => `${t.label}:${t.to}`);

describe('sidebar per role (app.js:9, SPEC §6.2)', () => {
  it('gives an employee the base pages', () => {
    expect(labels(actor('EMPLOYEE'))).toEqual([
      'Dashboard',
      'Inbox',
      'My Attendance',
      'My Leave',
      'Calendar',
    ]);
  });

  it('adds Team attendance and Team leave for a lead', () => {
    expect(labels(actor('EMPLOYEE', 'd1'))).toEqual([
      'Dashboard',
      'Inbox',
      'My Attendance',
      'Team attendance',
      'Team leave',
      'My Leave',
      'Calendar',
    ]);
  });

  it('gives HR and Admin the management pages, leads or not', () => {
    const staff = [
      'Dashboard',
      'Inbox',
      'My Attendance',
      'Team attendance',
      'Leave management',
      'My Leave',
      'Calendar',
      'Team members',
      'Onboarding',
    ];
    expect(labels(actor('HR'))).toEqual(staff);
    expect(labels(actor('ADMIN', 'd1'))).toEqual(staff);
  });

  it('shows Onboarding to an employee only while the first day is not finished', () => {
    expect(labels(actor('EMPLOYEE'))).not.toContain('Onboarding');
    expect(navFor(actor('EMPLOYEE'), true).map((n) => n.label)).toContain('Onboarding');
  });

  it('has no My Leave for the owner', () => {
    expect(labels(actor('OWNER'))).not.toContain('My Leave');
  });
});

describe('phone tab bar per role (mobile.js:38-41)', () => {
  it('matches SPEC §6.2 for every kind of user', () => {
    expect(tabs(actor('OWNER'))).toEqual([
      'Dashboard:/dashboard',
      'Inbox:/inbox',
      'Attendance:/attendance',
      'Requests:/team',
      'Calendar:/calendar',
    ]);
    expect(tabs(actor('HR'))).toEqual([
      'Dashboard:/dashboard',
      'Inbox:/inbox',
      'Attendance:/attendance',
      'Requests:/team',
      'Events:/calendar',
    ]);
    expect(tabs(actor('EMPLOYEE', 'd1'))).toEqual([
      'Dashboard:/dashboard',
      'Inbox:/inbox',
      'Attendance:/attendance',
      'Team leave:/team',
      'My Leave:/leaves',
    ]);
    expect(tabs(actor('EMPLOYEE'))).toEqual([
      'Dashboard:/dashboard',
      'Inbox:/inbox',
      'Attendance:/attendance',
      'My Leave:/leaves',
      'Calendar:/calendar',
    ]);
    // A system account cannot apply: no My Leave tab that would bounce to the dashboard.
    expect(tabs({ ...actor('ADMIN'), isSystemAccount: true })).toEqual([
      'Dashboard:/dashboard',
      'Inbox:/inbox',
      'Attendance:/attendance',
      'Requests:/team',
      'Calendar:/calendar',
    ]);
  });
});

describe('account role label (data.js:37-45)', () => {
  it('uses the role, then lead, then employment type', () => {
    expect(roleLabel(makeUser({ role: 'HR' }))).toBe('Human Resources');
    expect(roleLabel(makeUser({ role: 'OWNER' }))).toBe('Owner');
    expect(roleLabel(makeUser({ leadsDepartmentId: 'd1' }))).toBe('Line manager');
    expect(roleLabel(makeUser({ employmentType: 'PROBATION' }))).toBe('Probation employee');
    expect(roleLabel(makeUser({ employmentType: 'INTERN' }))).toBe('Intern');
    expect(roleLabel(makeUser())).toBe('Employee');
  });
});

describe('page titles and own-action screens', () => {
  it('titles a page by its nav label, else My Leave or Profile (app.js:27-28)', () => {
    expect(titleFor('/team/rules', actor('HR'))).toBe('Leave management');
    expect(titleFor('/team/abc', actor('EMPLOYEE', 'd1'))).toBe('Team leave');
    expect(titleFor('/team-attendance/office-time', actor('HR'))).toBe('Team attendance');
    expect(titleFor('/profile', actor('HR'))).toBe('Profile');
  });

  it('hides the tab bar on the apply screen and every workforce/<sub> page (mobile.js:44)', () => {
    expect(ownActionsPath('/leaves/apply')).toBe(true);
    expect(ownActionsPath('/workforce/new')).toBe(true);
    expect(ownActionsPath('/workforce/abc/edit')).toBe(true);
    expect(ownActionsPath('/workforce/abc')).toBe(true);
    expect(ownActionsPath('/workforce')).toBe(false);
    expect(ownActionsPath('/leaves')).toBe(false);
  });
});
