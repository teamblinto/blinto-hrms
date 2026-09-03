import { ForbiddenException, type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { Role, UserStatus } from '../../database/enums';
import { Permission } from '../../modules/rbac/permission';
import type { RequestUser } from '../types/request-user';
import { ALLOW_PASSWORD_CHANGE_KEY } from '../decorators/allow-password-change.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { PasswordChangeGuard } from './password-change.guard';
import { PermissionsGuard } from './permissions.guard';
import { RolesGuard } from './roles.guard';

/**
 * The principal carries the whole user row, but authorization only ever reads `role`.
 * The rest is filled in to satisfy the type without implying the guards depend on it.
 */
function buildUser(role: Role): RequestUser {
  return {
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
