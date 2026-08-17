import type { AuthenticatedUser } from '@repo/types';

import type { RequestUser } from '../../common/types/request-user';
import type { User } from '../../generated/prisma/client';

/**
 * The single boundary between the persisted user row and anything that leaves the
 * process. Routing every response through here is what guarantees `passwordHash` and the
 * lockout counters are never serialised by accident.
 */
export function toAuthenticatedUser(user: User | RequestUser): AuthenticatedUser {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt.toISOString(),
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
  };
}
