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
import type { Role } from '../../generated/prisma/enums';
import { ROLES_KEY } from '../decorators/roles.decorator';

/**
 * Enforces `@Roles(...)`. Runs after {@link JwtAuthGuard}, so a request that reaches it
 * is already authenticated; routes without the decorator pass straight through.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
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

    if (!required.includes(user.role)) {
      throw new ForbiddenException({
        code: AuthErrorCode.INSUFFICIENT_ROLE,
        message: 'Your role does not permit this action.',
      });
    }

    return true;
  }
}
