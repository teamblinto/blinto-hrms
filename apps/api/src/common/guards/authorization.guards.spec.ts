import { ForbiddenException, type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { Role, UserStatus } from '../../database/enums';
import { Permission } from '../../modules/rbac/permission';
import type { RequestUser } from '../types/request-user';
import { PermissionsGuard } from './permissions.guard';
import { RolesGuard } from './roles.guard';

/**
 * The principal carries the whole user row, but authorization only ever reads `role`.
 * The rest is filled in to satisfy the type without implying the guards depend on it.
 */
function buildUser(role: Role): RequestUser {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    employeeCode: 'BLT-0001',
    email: 'user@example.com',
    firstName: 'Test',
    lastName: 'User',
    phone: null,
    avatarUrl: null,
    joinedOn: null,
    role,
    status: UserStatus.ACTIVE,
    departmentId: null,
    designationId: null,
    attendancePolicyId: null,
    googleSub: null,
    approvedById: null,
    approvedAt: null,
    approvedBy: null,
    hasPassword: true,
    department: null,
    designation: null,
    attendancePolicy: null,
    mustChangePassword: false,
    failedLoginAttempts: 0,
    lockedUntil: null,
    lastLoginAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    sessionId: '22222222-2222-4222-8222-222222222222',
  };
}

function buildContext(user?: RequestUser): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () =>
      function handler() {
        return undefined;
      },
    getClass: () => class Controller {},
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  const reflector = new Reflector();
  const guard = new RolesGuard(reflector);

  it('allows a route with no role requirement', () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);

    expect(guard.canActivate(buildContext(buildUser(Role.EMPLOYEE)))).toBe(true);
  });

  it('allows a caller holding one of the required roles', () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue([Role.ADMIN, Role.HR]);

    expect(guard.canActivate(buildContext(buildUser(Role.HR)))).toBe(true);
  });

  it('rejects a caller without any required role', () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue([Role.ADMIN]);

    expect(() => guard.canActivate(buildContext(buildUser(Role.EMPLOYEE)))).toThrow(
      ForbiddenException,
    );
  });

  it('rejects an unauthenticated request on a restricted route', () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue([Role.ADMIN]);

    expect(() => guard.canActivate(buildContext(undefined))).toThrow(UnauthorizedException);
  });
});

describe('PermissionsGuard', () => {
  const reflector = new Reflector();
  const guard = new PermissionsGuard(reflector);

  it('allows a route with no permission requirement', () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);

    expect(guard.canActivate(buildContext(buildUser(Role.EMPLOYEE)))).toBe(true);
  });

  it('resolves permissions through the caller role', () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue([Permission.USER_LIST]);

    expect(guard.canActivate(buildContext(buildUser(Role.HR)))).toBe(true);
    expect(() => guard.canActivate(buildContext(buildUser(Role.EMPLOYEE)))).toThrow(
      ForbiddenException,
    );
  });

  it('requires every listed permission', () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue([
      Permission.USER_LIST,
      Permission.USER_MANAGE_ROLES,
    ]);

    expect(() => guard.canActivate(buildContext(buildUser(Role.HR)))).toThrow(ForbiddenException);
    expect(guard.canActivate(buildContext(buildUser(Role.ADMIN)))).toBe(true);
  });
});
