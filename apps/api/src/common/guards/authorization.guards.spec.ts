import { ForbiddenException, type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionOverride } from '@repo/types';

import { Role, UserStatus } from '../../database/enums';
import { Permission } from '../../modules/rbac/permission';
import { effectivePermissionsFor } from '../../modules/rbac/role-permissions';
import type { RequestUser } from '../types/request-user';
import { ALLOW_PASSWORD_CHANGE_KEY } from '../decorators/allow-password-change.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { PasswordChangeGuard } from './password-change.guard';
import { PermissionsGuard } from './permissions.guard';
import { RolesGuard } from './roles.guard';

/**
 * The principal carries the whole user row, but authorization only ever reads the resolved
 * `permissions` -- which here are the role's defaults with any overrides applied, exactly as
 * the JWT guard resolves them. The rest is filled in to satisfy the type without implying
 * the guards depend on it.
 */
function buildUser(role: Role, overrides: PermissionOverride[] = []): RequestUser {
  return {
    permissions: effectivePermissionsFor({ role, permissionOverrides: overrides }),
    id: '11111111-1111-4111-8111-111111111111',
    employeeId: 'EMP-0001',
    employeeCode: 'BLT-0001',
    employeeTypeId: null,
    employeeType: null,
    employmentDurationMonths: null,
    employmentPeriodStartDate: null,
    employmentPeriodEndDate: null,
    annualLeaveEligibleFrom: null,
    telegramChatId: null,
    telegramUsername: null,
    telegramLinkedAt: null,
    email: 'user@example.com',
    firstName: 'Test',
    lastName: 'User',
    phone: null,
    avatarUrl: null,
    joinedOn: null,
    role,
    status: UserStatus.ACTIVE,
    departmentId: null,
    teamId: null,
    managerUserId: null,
    designationId: null,
    attendancePolicyId: null,
    googleSub: null,
    approvedById: null,
    approvedAt: null,
    approvedBy: null,
    hasPassword: true,
    department: null,
    team: null,
    manager: null,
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

  it('resolves permissions through the effective list, not the role', () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue([Permission.USER_LIST]);

    expect(guard.canActivate(buildContext(buildUser(Role.HR)))).toBe(true);
    expect(() => guard.canActivate(buildContext(buildUser(Role.EMPLOYEE)))).toThrow(
      ForbiddenException,
    );
  });

  it('honours a grant and a revocation on top of the role', () => {
    // The point of the change: the role is where a person starts, not what decides them.
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue([Permission.LEAVE_APPROVE]);

    const promotedEmployee = buildUser(Role.EMPLOYEE, [
      { permission: Permission.LEAVE_APPROVE, granted: true },
    ]);
    const narrowedHr = buildUser(Role.HR, [
      { permission: Permission.LEAVE_APPROVE, granted: false },
    ]);

    expect(guard.canActivate(buildContext(promotedEmployee))).toBe(true);
    expect(() => guard.canActivate(buildContext(narrowedHr))).toThrow(ForbiddenException);
  });

  it('cannot narrow an administrator', () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue([Permission.LEAVE_APPROVE]);

    const admin = buildUser(Role.ADMIN, [{ permission: Permission.LEAVE_APPROVE, granted: false }]);

    expect(guard.canActivate(buildContext(admin))).toBe(true);
  });

  it('requires every listed permission', () => {
    // CONFIG_ORGANIZATION as the administrator-only half. The user-management
    // capabilities are all HR's now -- each bounded by a level rule rather than by the
    // capability itself -- so none of them serves as "something HR cannot do" any more.
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue([
      Permission.USER_LIST,
      Permission.CONFIG_ORGANIZATION,
    ]);

    expect(() => guard.canActivate(buildContext(buildUser(Role.HR)))).toThrow(ForbiddenException);
    expect(guard.canActivate(buildContext(buildUser(Role.ADMIN)))).toBe(true);
  });

  describe('for an API key', () => {
    /** A key's principal: the lowest role, an explicit list, and the marker the guard reads. */
    const keyWith = (permissions: Permission[]): RequestUser => ({
      ...buildUser(Role.EMPLOYEE),
      permissions,
      apiKeyId: '33333333-3333-4333-8333-333333333333',
    });

    it('passes a route naming a capability the key holds', () => {
      vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue([Permission.ATTENDANCE_READ_ANY]);

      expect(guard.canActivate(buildContext(keyWith([Permission.ATTENDANCE_READ_ANY])))).toBe(true);
    });

    it('refuses a route naming a capability the key lacks', () => {
      vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue([Permission.LEAVE_READ_ANY]);

      expect(() =>
        guard.canActivate(buildContext(keyWith([Permission.ATTENDANCE_READ_ANY]))),
      ).toThrow(ForbiddenException);
    });

    it('refuses a route that names no capability, which a person would be allowed', () => {
      // The announcement feed, the bell, `/auth/me`: open to any signed-in person, and a
      // key is not one. The same route lets an ordinary employee through.
      vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);

      expect(guard.canActivate(buildContext(buildUser(Role.EMPLOYEE)))).toBe(true);
      expect(() =>
        guard.canActivate(buildContext(keyWith([Permission.ATTENDANCE_READ_ANY]))),
      ).toThrow(ForbiddenException);
    });
  });
});

describe('PasswordChangeGuard', () => {
  const reflector = new Reflector();
  const guard = new PasswordChangeGuard(reflector);

  /** Neither `@Public()` nor `@AllowPasswordChange()`, which is every ordinary route. */
  function ordinaryRoute(): void {
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);
  }

  function markedWith(key: string): void {
    vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((metadataKey: unknown) =>
      metadataKey === key ? true : undefined,
    );
  }

  function owing(): RequestUser {
    return { ...buildUser(Role.ADMIN), mustChangePassword: true };
  }

  it('lets an ordinary account through', () => {
    ordinaryRoute();

    expect(guard.canActivate(buildContext(buildUser(Role.EMPLOYEE)))).toBe(true);
  });

  it('refuses an account that still owes a password change', () => {
    // The web client redirects such an account to a change-password screen, but a client
    // cannot enforce anything -- the session cookie is valid and `curl` does not run the
    // router. This is what makes a known bootstrap password safe to ship.
    ordinaryRoute();

    expect(() => guard.canActivate(buildContext(owing()))).toThrow(ForbiddenException);
  });

  it('refuses the highest privilege just the same', () => {
    // An administrator is exactly the account most likely to be holding a default password.
    ordinaryRoute();

    expect(() => guard.canActivate(buildContext(owing()))).toThrow(ForbiddenException);
  });

  it('allows a route marked as the way out', () => {
    // Changing the password, reading your session, and signing out have to stay reachable,
    // otherwise the account is locked out with no means of fixing it.
    markedWith(ALLOW_PASSWORD_CHANGE_KEY);

    expect(guard.canActivate(buildContext(owing()))).toBe(true);
  });

  it('ignores public routes', () => {
    // Signing in must work for an account in this state: it is how the session that fixes
    // the problem is obtained in the first place.
    markedWith(IS_PUBLIC_KEY);

    expect(guard.canActivate(buildContext(owing()))).toBe(true);
  });

  it('has nothing to say about an unauthenticated request', () => {
    // `JwtAuthGuard` runs first and has already refused it.
    ordinaryRoute();

    expect(guard.canActivate(buildContext(undefined))).toBe(true);
  });
});
