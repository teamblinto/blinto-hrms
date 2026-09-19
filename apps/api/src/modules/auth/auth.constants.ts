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
/**
 * Google sign-in is public and creates rows, so it is limited harder than login: a signup
 * needs one call, and anything beyond a handful a minute from one address is not a person.
 */
export const GOOGLE_RATE_LIMIT = { limit: 10, ttl: 60_000 } as const;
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
  INVALID_GOOGLE_TOKEN: 'INVALID_GOOGLE_TOKEN',
  GOOGLE_EMAIL_UNVERIFIED: 'GOOGLE_EMAIL_UNVERIFIED',
  GOOGLE_NOT_CONFIGURED: 'GOOGLE_NOT_CONFIGURED',
  /** The account exists but nobody has approved it yet. */
  ACCOUNT_PENDING_APPROVAL: 'ACCOUNT_PENDING_APPROVAL',
  /**
   * The account was offboarded. Distinct from suspended and from unknown, because the
   * three need different things done about them: wait, ask for reinstatement, or sign up.
   */
  ACCOUNT_REMOVED: 'ACCOUNT_REMOVED',
  /**
   * The session is valid but the account still owes a password change, so every route
   * except changing it is refused. Distinct from the role and permission codes because the
   * client's response is different: send the user to the change-password screen rather than
   * telling them they lack access.
   */
  PASSWORD_CHANGE_REQUIRED: 'PASSWORD_CHANGE_REQUIRED',
  /** A password sign-in was attempted against a Google-only account. */
  PASSWORD_NOT_SET: 'PASSWORD_NOT_SET',
  /** A bearer credential shaped like an API key was unknown, revoked, or expired. */
  INVALID_API_KEY: 'INVALID_API_KEY',
  /**
   * An API key called a route that names no capability.
   *
   * Keys hold an explicit list and nothing else, so a route open to any signed-in person is
   * not open to a key: there is no person behind it to be "any signed-in person".
   */
  API_KEY_OUT_OF_SCOPE: 'API_KEY_OUT_OF_SCOPE',
} as const;

export type AuthErrorCode = (typeof AuthErrorCode)[keyof typeof AuthErrorCode];
