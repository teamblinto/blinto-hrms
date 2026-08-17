import { SetMetadata } from '@nestjs/common';

import type { Permission } from '../../modules/rbac/permission';

export const PERMISSIONS_KEY = 'auth:permissions';

/**
 * Requires the caller's role to grant every listed permission.
 *
 * `AND` rather than `OR`, because "needs both of these capabilities" is the common case
 * and an `OR` rule can always be expressed as a single coarser permission.
 */
export const Permissions = (
  ...permissions: [Permission, ...Permission[]]
): MethodDecorator & ClassDecorator => SetMetadata(PERMISSIONS_KEY, permissions);
