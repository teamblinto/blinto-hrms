/** Cookie carrying the short-lived access token. Sent on every request. */
export const ACCESS_TOKEN_COOKIE = 'hrms_access_token';

/**
 * Cookie carrying the refresh token. Path-scoped to the auth routes so it is never
 * transmitted to ordinary endpoints, which shrinks its exposure considerably.
 */
export const REFRESH_TOKEN_COOKIE = 'hrms_refresh_token';

/**
 * Per-route rate limits for the credential endpoints, far tighter than the global
 * default. These are constants rather than configuration because `@Throttle` is
 * evaluated when the class is defined, before configuration is available; the
 * account-lockout thresholds, which are applied at runtime, remain configurable.
 */
export const LOGIN_RATE_LIMIT = { limit: 5, ttl: 60_000 } as const;
export const REGISTER_RATE_LIMIT = { limit: 3, ttl: 60_000 } as const;
export const REFRESH_RATE_LIMIT = { limit: 30, ttl: 60_000 } as const;

/** Machine-readable `code` values in error responses. */
export const AuthErrorCode = {
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  ACCOUNT_SUSPENDED: 'ACCOUNT_SUSPENDED',
  EMAIL_ALREADY_REGISTERED: 'EMAIL_ALREADY_REGISTERED',
  INVALID_REFRESH_TOKEN: 'INVALID_REFRESH_TOKEN',
  REFRESH_TOKEN_REUSED: 'REFRESH_TOKEN_REUSED',
  MISSING_ACCESS_TOKEN: 'MISSING_ACCESS_TOKEN',
  INVALID_ACCESS_TOKEN: 'INVALID_ACCESS_TOKEN',
  INSUFFICIENT_ROLE: 'INSUFFICIENT_ROLE',
  INSUFFICIENT_PERMISSIONS: 'INSUFFICIENT_PERMISSIONS',
} as const;

export type AuthErrorCode = (typeof AuthErrorCode)[keyof typeof AuthErrorCode];
