import { type ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLE_DEFAULT_PERMISSIONS } from '@repo/types';

import { PERMISSIONS_KEY } from '../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Role } from '../../database/enums';
import { Permission } from '../rbac/permission';
import { effectivePermissionsFor } from '../rbac/role-permissions';
import { ConfigurationController } from './configuration.controller';

/** Every route that changes where, or whether, the announcement group is posted to. */
const HANDLERS = [
  'announcementGroupLink',
  'connectAnnouncementGroup',
  'disconnectAnnouncementGroup',
  'testAnnouncementGroup',
] as const;

/** The route handler itself, which is what the decorators attach their metadata to. */
function handler(name: (typeof HANDLERS)[number]): object {
  return Object.getOwnPropertyDescriptor(ConfigurationController.prototype, name)?.value as object;
}

function contextFor(name: (typeof HANDLERS)[number], role: Role): ExecutionContext {
  const user = { permissions: effectivePermissionsFor({ role, permissionOverrides: [] }) };

  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () => handler(name),
    getClass: () => ConfigurationController,
  } as unknown as ExecutionContext;
}

describe('the announcement group settings', () => {
  const guard = new PermissionsGuard(new Reflector());

  it.each(HANDLERS)('%s requires the Telegram configuration capability', (name) => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, handler(name))).toEqual([
      Permission.CONFIG_TELEGRAM,
    ]);
  });

  it.each(HANDLERS)('%s is refused to an ordinary employee', (name) => {
    expect(() => guard.canActivate(contextFor(name, Role.EMPLOYEE))).toThrow(ForbiddenException);
  });

  it.each(HANDLERS)('%s is open to an administrator', (name) => {
    expect(guard.canActivate(contextFor(name, Role.ADMIN))).toBe(true);
  });

  it('follows the role defaults for HR rather than a second permission system', () => {
    const hrHasIt = ROLE_DEFAULT_PERMISSIONS[Role.HR].includes(Permission.CONFIG_TELEGRAM);
    const attempt = () => guard.canActivate(contextFor('connectAnnouncementGroup', Role.HR));

    if (hrHasIt) {
      expect(attempt()).toBe(true);
    } else {
      expect(attempt).toThrow(ForbiddenException);
    }
  });
});
