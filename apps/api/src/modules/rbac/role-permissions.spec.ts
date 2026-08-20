import { Role } from '../../database/enums';
import { ALL_PERMISSIONS, Permission } from './permission';
import { roleHasEveryPermission, roleHasPermission, ROLE_PERMISSIONS } from './role-permissions';

describe('role permissions registry', () => {
  it('defines permissions for every role', () => {
    for (const role of Object.values(Role)) {
      expect(ROLE_PERMISSIONS[role]).toBeDefined();
    }
  });

  it('grants an administrator every permission', () => {
    expect(roleHasEveryPermission(Role.ADMIN, ALL_PERMISSIONS)).toBe(true);
  });

  it('lets every role read its own profile', () => {
    for (const role of Object.values(Role)) {
      expect(roleHasPermission(role, Permission.USER_READ_SELF)).toBe(true);
    }
  });

  it('withholds role and status management from HR', () => {
    expect(roleHasPermission(Role.HR, Permission.USER_MANAGE_ROLES)).toBe(false);
    expect(roleHasPermission(Role.HR, Permission.USER_MANAGE_STATUS)).toBe(false);
  });

  it('confines an employee to their own record', () => {
    expect(roleHasPermission(Role.EMPLOYEE, Permission.USER_READ_SELF)).toBe(true);
    expect(roleHasPermission(Role.EMPLOYEE, Permission.ATTENDANCE_SELF)).toBe(true);
    expect(roleHasPermission(Role.EMPLOYEE, Permission.LEAVE_SELF)).toBe(true);

    expect(roleHasPermission(Role.EMPLOYEE, Permission.USER_LIST)).toBe(false);
    expect(roleHasPermission(Role.EMPLOYEE, Permission.USER_READ_ANY)).toBe(false);
    expect(roleHasPermission(Role.EMPLOYEE, Permission.LEAVE_APPROVE)).toBe(false);
    expect(roleHasPermission(Role.EMPLOYEE, Permission.ATTENDANCE_CORRECT)).toBe(false);
  });

  it('gives HR the operational capabilities but not account control', () => {
    expect(roleHasPermission(Role.HR, Permission.LEAVE_APPROVE)).toBe(true);
    expect(roleHasPermission(Role.HR, Permission.ATTENDANCE_CORRECT)).toBe(true);
    expect(roleHasPermission(Role.HR, Permission.CONFIG_HOLIDAYS)).toBe(true);

    expect(roleHasPermission(Role.HR, Permission.USER_MANAGE_ROLES)).toBe(false);
    expect(roleHasPermission(Role.HR, Permission.CONFIG_ORGANIZATION)).toBe(false);
  });

  it('requires all listed permissions, not merely one', () => {
    expect(
      roleHasEveryPermission(Role.HR, [Permission.USER_LIST, Permission.USER_MANAGE_ROLES]),
    ).toBe(false);
    expect(roleHasEveryPermission(Role.HR, [Permission.USER_LIST, Permission.USER_READ_ANY])).toBe(
      true,
    );
  });

  it('lets every role see the workforce board, but only managers read a colleague', () => {
    // These were once one capability. Because the board is shown to everyone, that made
    // every employee able to read anybody's arrival times; keeping them apart is the fix,
    // and this is the assertion that would fail if they were ever merged again.
    expect(roleHasPermission(Role.EMPLOYEE, Permission.ATTENDANCE_BOARD)).toBe(true);
    expect(roleHasPermission(Role.EMPLOYEE, Permission.ATTENDANCE_READ_ANY)).toBe(false);
    expect(roleHasPermission(Role.HR, Permission.ATTENDANCE_READ_ANY)).toBe(true);
  });
});
