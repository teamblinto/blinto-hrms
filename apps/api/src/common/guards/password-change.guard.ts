import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { AuthErrorCode } from '../../modules/auth/auth.constants';
import { ALLOW_PASSWORD_CHANGE_KEY } from '../decorators/allow-password-change.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

/**
 * Refuses every request from an account that still owes a password change.
 *
 * The web client already redirects such an account to a change-password screen, but a client
 * cannot enforce anything: the session is a perfectly valid cookie, and `curl` does not run
 * the router. Without this guard, an account whose password is known to more people than its
 * owner -- a seeded administrator, most of all, whose default password is written down in the
 * project -- could use the entire API indefinitely without ever changing it. That is the whole
 * point of the flag, so it has to be enforced where the data is.
 *
 * Runs after {@link JwtAuthGuard}, which is what attaches the user. Anonymous and `@Public()`
 * routes are none of its business: sign-in has to work for an account in this state, since
 * signing in is how it gets the session it needs to fix the problem.
 */
@Injectable()
export class PasswordChangeGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];

    if (this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, targets)) {
      return true;
    }

    if (this.reflector.getAllAndOverride<boolean | undefined>(ALLOW_PASSWORD_CHANGE_KEY, targets)) {
      return true;
    }

    const user = context.switchToHttp().getRequest<Request>().user;

    // No user means an unauthenticated route that is not marked public; `JwtAuthGuard` has
    // already dealt with that, so there is nothing for this guard to decide.
    if (user?.kind !== 'user' || !user.mustChangePassword) {
      return true;
    }

    throw new ForbiddenException({
      code: AuthErrorCode.PASSWORD_CHANGE_REQUIRED,
      message: 'You must change your password before using the application.',
    });
  }
}
