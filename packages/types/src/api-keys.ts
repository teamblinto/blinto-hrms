import type { PersonSummary } from './auth';
import type { Permission } from './permissions';

/**
 * The prefix every key starts with, and how the API tells a key from a JWT.
 *
 * A JWT is three base64url segments and starts with `eyJ`; a key starts with this. The guard
 * branches on it before doing anything else, so the two credential kinds never share a
 * verification path and a malformed key is never handed to the JWT verifier to be reported
 * as a bad signature.
 */
export const API_KEY_PREFIX = 'hrms_ak_';

/**
 * A key as the settings screen sees it: everything except the secret.
 *
 * The secret is shown exactly once, on creation, and is not stored -- only its hash is -- so
 * there is nothing to read back. `prefix` is the first few characters, enough for somebody
 * holding a key to tell which row it is without the row ever revealing the rest.
 */
export interface ApiKey {
  id: string;
  /** What the key is for, in the administrator's words: "Performance System". */
  name: string;
  /** The first characters of the secret, for recognising it. Never enough to use it. */
  prefix: string;
  /** What the key may do. A subset of `API_KEY_PERMISSIONS`. */
  permissions: Permission[];
  /** Who minted it. Null once that account has been removed. */
  createdBy: PersonSummary | null;
  createdAt: string;
  /** The last request it authenticated, to a minute's precision. Null if never used. */
  lastUsedAt: string | null;
  /** Null means it does not expire. */
  expiresAt: string | null;
  /** Set when an administrator revokes it. A revoked key is refused and kept for the record. */
  revokedAt: string | null;
}

/** The creation response: the row, plus the one and only look at the secret. */
export interface CreatedApiKey extends ApiKey {
  /** The full key. Shown once; the server keeps only its hash. */
  secret: string;
}

export interface CreateApiKeyInput {
  name: string;
  permissions: Permission[];
  /** ISO 8601 instant. Omit for a key that does not expire. */
  expiresAt?: string | null;
}
