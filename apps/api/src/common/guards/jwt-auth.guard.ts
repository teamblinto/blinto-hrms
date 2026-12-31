import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { looksLikeApiKey } from '../../modules/api-keys/api-key-format';
import { ApiKeyService } from '../../modules/api-keys/api-key.service';
import { ACCESS_TOKEN_COOKIE, AuthErrorCode } from '../../modules/auth/auth.constants';
import { TokenService } from '../../modules/auth/token.service';
import { DirectoryService } from '../../modules/core/directory.service';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

const BEARER_PREFIX = 'Bearer ';

/**
 * Authenticates every request unless the route is `@Public()`. A session's access token comes
 * in the cookie or as a bearer; an API key only as a bearer, told apart by its prefix.
 *
 * The user (and the department they lead) is loaded per request so role, status and lead
 * changes apply on the next request, not when the token expires.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly apiKeys: ApiKeyService,
    private readonly directory: DirectoryService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const token = this.extractToken(request);

    if (!token) {
      throw new UnauthorizedException({
        code: AuthErrorCode.MISSING_ACCESS_TOKEN,
        message: 'Authentication required.',
      });
    }

    if (looksLikeApiKey(token)) {
      request.user = await this.apiKeys.authenticate(token);

      return true;
    }

    const claims = await this.tokens.verifyAccessToken(token);
    const session = await this.tokens.loadLiveSessionForFamily(claims.fid);
    const user = session?.user;

    if (user?.id !== claims.sub) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_ACCESS_TOKEN,
        message: 'Session is no longer valid. Please sign in again.',
      });
    }

    if (user.status !== 'ACTIVE') {
      throw new ForbiddenException({
        code: AuthErrorCode.ACCOUNT_SUSPENDED,
        message: 'This account has been suspended.',
      });
    }

    const led = await this.directory.departmentLedBy(user.id);

    request.user = {
      kind: 'user',
      id: user.id,
      role: user.role,
      departmentId: user.departmentId,
      leadsDepartmentId: led?.id ?? null,
      employmentType: user.employmentType,
      isSystemAccount: user.isSystemAccount,
      mustChangePassword: user.mustChangePassword,
      firstDayLock: user.firstDayLock,
      hasPassword: user.passwordHash !== null,
      sessionId: claims.sid,
    };

    return true;
  }

  /** Cookie first (browsers), then the `Authorization` header (Swagger, service clients). */
  private extractToken(request: Request): string | undefined {
    const cookies = request.cookies as Record<string, string | undefined> | undefined;
    const fromCookie = cookies?.[ACCESS_TOKEN_COOKIE];

    if (fromCookie) {
      return fromCookie;
    }

    const header = request.headers.authorization;

    return header?.startsWith(BEARER_PREFIX) ? header.slice(BEARER_PREFIX.length) : undefined;
  }
}
