import { API_KEY_PREFIX } from '@repo/types';
import { createHash, randomBytes } from 'node:crypto';

/**
 * The shape of a key, and nothing else: no database, no clock.
 *
 * Kept apart from the service so the format can be tested as arithmetic and so exactly one
 * file knows what a key looks like. The guard asks {@link looksLikeApiKey}, the service asks
 * {@link hashApiKey}, and neither needs to know the other's half.
 */

/** 32 random bytes, base64url: 43 characters of secret after the prefix. */
const SECRET_BYTES = 32;

/**
 * How much of the secret is kept in clear for display.
 *
 * Eight characters of a 43-character base64url secret is 48 bits shown against 208 kept
 * hidden, which is plenty to recognise a key on a list and nothing towards guessing it.
 */
const PREFIX_VISIBLE_CHARS = 8;

export interface MintedApiKey {
  /** The full key, handed to the caller once. */
  secret: string;
  /** What the settings screen shows: the prefix and the first few characters. */
  prefix: string;
  /** What the database keeps: the SHA-256 of the full key, hex. */
  hash: string;
}

/** Whether a bearer credential is a key at all, as opposed to a JWT. */
export function looksLikeApiKey(credential: string): boolean {
  return credential.startsWith(API_KEY_PREFIX);
}

/**
 * The stored digest of a presented key.
 *
 * SHA-256 without a salt or a slow hash on purpose. A key is 256 bits of randomness, not a
 * password somebody chose, so there is nothing for a rainbow table to find and no need to make
 * verification slow -- and it runs on every request, where argon2 would be a denial of
 * service waiting to happen.
 */
export function hashApiKey(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

export function displayPrefix(secret: string): string {
  return secret.slice(0, API_KEY_PREFIX.length + PREFIX_VISIBLE_CHARS);
}

export function mintApiKey(): MintedApiKey {
  const secret = `${API_KEY_PREFIX}${randomBytes(SECRET_BYTES).toString('base64url')}`;

  return { secret, prefix: displayPrefix(secret), hash: hashApiKey(secret) };
}
