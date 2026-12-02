import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ApiKeyScope } from '@repo/types';
import type { Request } from 'express';

import { AuthErrorCode } from '../../modules/auth/auth.constants';
import { API_KEY_SCOPE_KEY } from '../decorators/api-key-scope.decorator';

/** API keys reach only `@ApiKeyScope(scope)` routes, and only with that scope (SPEC §3.4). */
@Injectable()
export class ApiKeyScopeGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest<Request>().user;

    if (user?.kind !== 'apiKey') {
      return true;
    }

    const scope = this.reflector.getAllAndOverride<ApiKeyScope | undefined>(API_KEY_SCOPE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (scope && user.scopes.includes(scope)) {
      return true;
    }

    throw new ForbiddenException({
      code: AuthErrorCode.API_KEY_OUT_OF_SCOPE,
      message: 'This endpoint is not available to API keys.',
    });
  }
}
