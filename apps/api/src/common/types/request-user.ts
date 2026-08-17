import type { Role, UserStatus } from '../../generated/prisma/enums';

/**
 * The authenticated principal attached to the request by {@link JwtAuthGuard}.
 *
 * Deliberately narrow: it carries what authorization decisions need plus the session id
 * used for logout, and never the password hash.
 */
export interface RequestUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  status: UserStatus;
  createdAt: Date;
  lastLoginAt: Date | null;
  /** Session that issued the presented access token. */
  sessionId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: RequestUser;
    }
  }
}
