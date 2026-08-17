import { Role } from '../../generated/prisma/enums';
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
    expect(ROLE_PERMISSIONS[Role.EMPLOYEE]).toEqual([Permission.USER_READ_SELF]);
    expect(roleHasPermission(Role.EMPLOYEE, Permission.USER_LIST)).toBe(false);
    expect(roleHasPermission(Role.EMPLOYEE, Permission.USER_READ_ANY)).toBe(false);
  });

  it('requires all listed permissions, not merely one', () => {
    expect(
      roleHasEveryPermission(Role.HR, [Permission.USER_LIST, Permission.USER_MANAGE_ROLES]),
    ).toBe(false);
    expect(roleHasEveryPermission(Role.HR, [Permission.USER_LIST, Permission.USER_READ_ANY])).toBe(
      true,
    );
  });
});
