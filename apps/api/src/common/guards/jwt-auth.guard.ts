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
import { effectivePermissionsFor } from '../../modules/rbac/role-permissions';
import { UserStatus } from '../../database/enums';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

const BEARER_PREFIX = 'Bearer ';

/**
 * Authenticates every request unless the route is marked `@Public()`.
 *
 * Registered globally, so the default for a new endpoint is "protected". Adding a route
 * cannot accidentally expose data; it can only accidentally require a login.
 *
 * Two kinds of credential arrive here. A session's access token comes in the cookie or as a
 * bearer; an API key comes as a bearer only, and is told apart by its prefix before either
 * verifier sees it. The name of the guard predates the second kind and is kept because every
 * module and test refers to it.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly apiKeys: ApiKeyService,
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

    // Told apart by shape, before either verifier runs. A key arriving in the cookie is
    // treated the same as one in the header: it names a row or it does not, and the channel
    // it came by changes nothing about what it may do.
    if (looksLikeApiKey(token)) {
      request.user = await this.apiKeys.authenticate(token);

      return true;
    }

    const claims = await this.tokens.verifyAccessToken(token);

    // A valid signature is not sufficient: the session may have been revoked and the
    // user's role or status may have changed since the token was minted.
    const session = await this.tokens.loadLiveSessionForFamily(claims.fid);

    // Optional all the way down to `id`, and the `user` link has to be. Offboarding
    // soft-deletes the row, and a joined relation to a soft-deleted row comes back empty
    // while the session row itself still loads -- so `session?.user.id` would read `id`
    // off nothing and answer a removed employee with a 500 instead of "sign in again".
    // Their sessions are revoked at the same moment, which should make this unreachable;
    // it is written this way because "should" is doing a lot of work in a security check.
    if (session?.user?.id !== claims.sub) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_ACCESS_TOKEN,
        message: 'Session is no longer valid. Please sign in again.',
      });
    }

    if (session.user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException({
        code: AuthErrorCode.ACCOUNT_SUSPENDED,
        message: 'This account has been suspended.',
      });
    }

    // Spread the loaded row -- read from the record, not the token, so a role change
    // applies at once -- but drop the credentials, which nothing downstream needs and
    // which must never be one careless spread away from a response body.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- destructured to drop
    const { passwordHash, sessions, ...principal } = session.user;

    // Whether a password exists still has to travel: the profile screen offers "set" or
    // "change" on the strength of it. The boolean is safe where the hash is not.
    //
    // Permissions are resolved here, from the row and the overrides loaded beside it, for
    // the same reason the role is read from the row: an administrator's change has to take
    // effect on the next request, not when a token happens to expire.
    request.user = {
      ...principal,
      hasPassword: passwordHash !== null,
      sessionId: claims.sid,
      permissions: effectivePermissionsFor(session.user),
    };

    return true;
  }

  /**
   * Cookies first, `Authorization` header second. Browsers get the `httpOnly` cookie
   * (which script cannot read), while Swagger and service clients can still send a
   * bearer token.
   */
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
