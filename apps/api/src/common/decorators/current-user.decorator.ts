import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

import { assertUser } from '../actor';
import type { UserPrincipal } from '../types/request-user';

/**
 * Injects the signed-in person (the `user` principal), optionally one field of it:
 * `@CurrentUser() user: UserPrincipal`, `@CurrentUser('id') userId: string`.
 *
 * Throws for anonymous requests and for API keys, so it is for non-API-key routes only. Routes
 * carrying `@ApiKeyScope` read `@Req()` and branch on `request.user.kind`.
 */
export const CurrentUser = createParamDecorator(
  (field: keyof UserPrincipal | undefined, context: ExecutionContext): unknown => {
    const user = assertUser(context.switchToHttp().getRequest<Request>());

    return field ? user[field] : user;
  },
);
