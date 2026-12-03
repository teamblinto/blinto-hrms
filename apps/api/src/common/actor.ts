import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { Actor } from '@repo/domain';
import type { Request } from 'express';

import type { RequestUser, UserPrincipal } from './types/request-user';

/** The signed-in person behind a request; refuses anonymous requests and API keys. */
export function assertUser(principal: Request | RequestUser | undefined): UserPrincipal {
  const user = principal && 'kind' in principal ? principal : principal?.user;

  if (!user) {
    throw new UnauthorizedException({
      code: 'MISSING_ACCESS_TOKEN',
      message: 'Authentication required.',
    });
  }

  if (user.kind !== 'user') {
    throw new ForbiddenException({
      code: 'API_KEY_OUT_OF_SCOPE',
      message: 'This endpoint is not available to API keys.',
    });
  }

  return user;
}

/** The `@repo/domain` policy actor for a request or principal. */
export function actorOf(principal: Request | RequestUser | undefined): Actor {
  const user = assertUser(principal);

  return {
    id: user.id,
    role: user.role,
    departmentId: user.departmentId,
    leadsDepartmentId: user.leadsDepartmentId,
    isSystemAccount: user.isSystemAccount,
  };
}

export const FORBIDDEN = {
  code: 'FORBIDDEN',
  message: 'You do not have permission to perform this action.',
} as const;

export const NOT_FOUND = { code: 'NOT_FOUND', message: 'Not found.' } as const;
