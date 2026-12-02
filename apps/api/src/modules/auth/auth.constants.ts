/** Cookie carrying the short-lived access token. Sent on every request. */
export const ACCESS_TOKEN_COOKIE = 'hrms_access_token';

/** Cookie carrying the refresh token, path-scoped to the auth routes. */
export const REFRESH_TOKEN_COOKIE = 'hrms_refresh_token';

/** Per-route limits for the credential endpoints (`@Throttle` needs constants). */
export const LOGIN_RATE_LIMIT = { limit: 5, ttl: 60_000 } as const;
export const GOOGLE_RATE_LIMIT = { limit: 10, ttl: 60_000 } as const;
export const REFRESH_RATE_LIMIT = { limit: 30, ttl: 60_000 } as const;

/** Machine-readable `code` values in auth error responses. */
export const AuthErrorCode = {
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  ACCOUNT_SUSPENDED: 'ACCOUNT_SUSPENDED',
  INVALID_REFRESH_TOKEN: 'INVALID_REFRESH_TOKEN',
  REFRESH_TOKEN_REUSED: 'REFRESH_TOKEN_REUSED',
  MISSING_ACCESS_TOKEN: 'MISSING_ACCESS_TOKEN',
  INVALID_ACCESS_TOKEN: 'INVALID_ACCESS_TOKEN',
  INVALID_GOOGLE_TOKEN: 'INVALID_GOOGLE_TOKEN',
  GOOGLE_EMAIL_UNVERIFIED: 'GOOGLE_EMAIL_UNVERIFIED',
  GOOGLE_NOT_CONFIGURED: 'GOOGLE_NOT_CONFIGURED',
  /** D16: a verified Google identity that is not an ACTIVE member. */
  NOT_A_MEMBER: 'NOT_A_MEMBER',
  PASSWORD_CHANGE_REQUIRED: 'PASSWORD_CHANGE_REQUIRED',
  /** Google-only account asked to change a password it does not have. */
  NO_PASSWORD: 'NO_PASSWORD',
  INVALID_CURRENT_PASSWORD: 'INVALID_CURRENT_PASSWORD',
  INVALID_API_KEY: 'INVALID_API_KEY',
  API_KEY_OUT_OF_SCOPE: 'API_KEY_OUT_OF_SCOPE',
} as const;

export type AuthErrorCode = (typeof AuthErrorCode)[keyof typeof AuthErrorCode];
