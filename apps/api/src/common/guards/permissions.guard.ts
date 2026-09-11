import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { AuthErrorCode } from '../../modules/auth/auth.constants';
import { hasEveryPermission, type Permission } from '../../modules/rbac/permission';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';

/**
 * Enforces `@Permissions(...)` against the caller's effective permissions -- the list
 * {@link JwtAuthGuard} resolved from their role and their overrides. Requires all listed
 * permissions.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Permission[] | undefined>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!required || required.length === 0) {
      return true;
    }

    const user = context.switchToHttp().getRequest<Request>().user;

    if (!user) {
      throw new UnauthorizedException({
        code: AuthErrorCode.MISSING_ACCESS_TOKEN,
        message: 'Authentication required.',
      });
    }

    if (!hasEveryPermission(user, required)) {
      throw new ForbiddenException({
        code: AuthErrorCode.INSUFFICIENT_PERMISSIONS,
        message: 'You do not have permission to perform this action.',
      });
    }

    return true;
  }
}
