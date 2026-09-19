import type { Permission } from '@repo/types';

import type { UserEntity } from '../../database/entities';

/**
 * The authenticated principal attached to the request by {@link JwtAuthGuard}.
 *
 * It is the loaded user row minus its credentials, plus the session that presented the
 * token, plus what the person may do. Carrying the whole row means a handler can map a full
 * profile without a second query, while `passwordHash` is dropped at the guard so it cannot
 * reach a response by accident even if a mapper is bypassed.
 */
export type RequestUser = Omit<UserEntity, 'passwordHash' | 'sessions'> & {
  /** Whether a password is set, which is all a handler ever needs to know about one. */
  hasPassword: boolean;
  /** Session that issued the presented access token. */
  sessionId: string;
  /**
   * Everything this person may do: their role's defaults with their overrides applied.
   *
   * Resolved once, at authentication, from the row and its overrides -- so a change made by
   * an administrator applies on the very next request, and nothing downstream ever has to
   * ask the database what a role means.
   */
  permissions: readonly Permission[];
  /**
   * Set when the request was authenticated with an API key rather than a session.
   *
   * The rest of the principal is then a stand-in built by the key service -- a name, a
   * placeholder address, the lowest role -- and `id` is the key's own id, which no `users`
   * row backs. Anything that would write that id somewhere must not run for a key, which is
   * why keys carry only read capabilities and why `PermissionsGuard` refuses a key on any
   * route that does not name one.
   */
  apiKeyId?: string;
};

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: RequestUser;
    }
  }
}
