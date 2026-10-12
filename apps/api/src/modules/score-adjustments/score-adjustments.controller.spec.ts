import { type ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ADMIN_ONLY_PERMISSIONS, ROLE_DEFAULT_PERMISSIONS } from '@repo/types';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Role } from '../../database/enums';
import { Permission } from '../rbac/permission';
import { effectivePermissionsFor } from '../rbac/role-permissions';
import { CreateScoreAdjustmentDto } from './dto/score-adjustment.dto';
import { ScoreAdjustmentsController } from './score-adjustments.controller';

const HANDLERS = ['list', 'findOne', 'create', 'update', 'remove'] as const;

function contextFor(
  name: (typeof HANDLERS)[number],
  role: Role,
  overrides: { permission: Permission; granted: boolean }[] = [],
): ExecutionContext {
  const user = {
    role,
    permissions: effectivePermissionsFor({ role, permissionOverrides: overrides }),
  };

  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () =>
      Object.getOwnPropertyDescriptor(ScoreAdjustmentsController.prototype, name)?.value as object,
    getClass: () => ScoreAdjustmentsController,
  } as unknown as ExecutionContext;
}

/** Both guards, in the order the application runs them. */
function allowed(context: ExecutionContext): boolean {
  const reflector = new Reflector();

  return (
    new RolesGuard(reflector).canActivate(context) &&
    new PermissionsGuard(reflector).canActivate(context)
  );
}

describe('who may adjust scores', () => {
  it.each(HANDLERS)('%s is open to an administrator', (name) => {
    expect(allowed(contextFor(name, Role.ADMIN))).toBe(true);
  });

  it.each(HANDLERS)('%s is refused to an employee', (name) => {
    expect(() => allowed(contextFor(name, Role.EMPLOYEE))).toThrow(ForbiddenException);
  });

  it.each(HANDLERS)('%s is refused to HR', (name) => {
    expect(() => allowed(contextFor(name, Role.HR))).toThrow(ForbiddenException);
  });

  it('is refused to HR even if somebody stored a grant of the capability', () => {
    // The editor refuses to store one, but the role check does not rely on that.
    const context = contextFor('create', Role.HR, [
      { permission: Permission.SCORE_ADJUST, granted: true },
    ]);

    expect(() => allowed(context)).toThrow(ForbiddenException);
  });

  it('is a capability only administrators hold, and one that cannot be delegated', () => {
    expect(ROLE_DEFAULT_PERMISSIONS.HR).not.toContain(Permission.SCORE_ADJUST);
    expect(ROLE_DEFAULT_PERMISSIONS.EMPLOYEE).not.toContain(Permission.SCORE_ADJUST);
    expect(ROLE_DEFAULT_PERMISSIONS.ADMIN).toContain(Permission.SCORE_ADJUST);
    expect(ADMIN_ONLY_PERMISSIONS).toContain(Permission.SCORE_ADJUST);
  });
});

describe('what an adjustment must say', () => {
  const valid = {
    userId: '11111111-1111-4111-8111-111111111111',
    scoreType: 'ATTENDANCE',
    month: '2026-09',
    criterion: 'UNAUTHORIZED_ABSENCE',
    adjustedDeduction: 0,
    reason: 'Attendance information was incorrect.',
  };

  async function errorsFor(body: Record<string, unknown>): Promise<string[]> {
    const errors = await validate(plainToInstance(CreateScoreAdjustmentDto, body));

    return errors.map((error) => error.property);
  }

  it('accepts the example from the feature request', async () => {
    await expect(errorsFor(valid)).resolves.toEqual([]);
  });

  it('refuses a criterion no score has, a score that does not exist, and a malformed month', async () => {
    await expect(errorsFor({ ...valid, criterion: 'SLEEPING_IN' })).resolves.toEqual(['criterion']);
    await expect(errorsFor({ ...valid, scoreType: 'PAYROLL' })).resolves.toEqual(['scoreType']);
    await expect(errorsFor({ ...valid, month: '2026-13' })).resolves.toEqual(['month']);
    await expect(errorsFor({ ...valid, month: '2026-9' })).resolves.toEqual(['month']);
  });

  it('refuses a deduction outside 0 to 100, or not a whole number', async () => {
    await expect(errorsFor({ ...valid, adjustedDeduction: -20 })).resolves.toEqual([
      'adjustedDeduction',
    ]);
    await expect(errorsFor({ ...valid, adjustedDeduction: 101 })).resolves.toEqual([
      'adjustedDeduction',
    ]);
    await expect(errorsFor({ ...valid, adjustedDeduction: 2.5 })).resolves.toEqual([
      'adjustedDeduction',
    ]);
  });

  it('accepts a corrected count, or none, and refuses one that is not a whole number from 0', async () => {
    await expect(errorsFor({ ...valid, adjustedCount: 0 })).resolves.toEqual([]);
    await expect(errorsFor({ ...valid, adjustedCount: null })).resolves.toEqual([]);
    await expect(errorsFor({ ...valid, adjustedCount: -1 })).resolves.toEqual(['adjustedCount']);
    await expect(errorsFor({ ...valid, adjustedCount: 1.5 })).resolves.toEqual(['adjustedCount']);
    await expect(errorsFor({ ...valid, adjustedCount: 101 })).resolves.toEqual(['adjustedCount']);
    await expect(errorsFor({ ...valid, adjustedCount: '0' })).resolves.toEqual(['adjustedCount']);
  });

  it('requires a reason', async () => {
    await expect(errorsFor({ ...valid, reason: '  ' })).resolves.toEqual(['reason']);
    await expect(errorsFor({ ...valid, reason: undefined })).resolves.toEqual(['reason']);
  });
});
