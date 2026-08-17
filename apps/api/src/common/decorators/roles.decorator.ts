import { SetMetadata } from '@nestjs/common';

import type { Role } from '../../generated/prisma/enums';

export const ROLES_KEY = 'auth:roles';

/**
 * Restricts a route to the listed roles. Access is granted if the caller holds any one
 * of them.
 *
 * Prefer `@Permissions()` for capability checks; reach for roles only when the rule is
 * genuinely about the role itself.
 */
export const Roles = (...roles: [Role, ...Role[]]): MethodDecorator & ClassDecorator =>
  SetMetadata(ROLES_KEY, roles);
