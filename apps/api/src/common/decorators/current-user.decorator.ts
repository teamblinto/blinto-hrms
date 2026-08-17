import { createParamDecorator, type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';

import type { RequestUser } from '../types/request-user';

/**
 * Injects the authenticated principal, optionally narrowed to a single field:
 *
 * ```ts
 * findMe(@CurrentUser() user: RequestUser) {}
 * findMine(@CurrentUser('id') userId: string) {}
 * ```
 *
 * Throws rather than returning `undefined` when unauthenticated, so a handler that was
 * accidentally marked `@Public()` fails loudly instead of operating on a missing user.
 */
export const CurrentUser = createParamDecorator(
  (field: keyof RequestUser | undefined, context: ExecutionContext): unknown => {
    const request = context.switchToHttp().getRequest<Request>();
    const user = request.user;

    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }

    return field ? user[field] : user;
  },
);
