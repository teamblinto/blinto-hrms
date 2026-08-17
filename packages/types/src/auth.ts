/**
 * Authentication and authorization contracts shared between the API and clients.
 *
 * These are intentionally type-only. The API is CommonJS while this package is ESM, so
 * runtime values (the Prisma enums, the permission registry) stay inside the API and are
 * checked against these types at compile time.
 */

export type Role = 'ADMIN' | 'HR' | 'EMPLOYEE';

export type UserStatus = 'ACTIVE' | 'SUSPENDED';

/** The authenticated principal as returned to clients. Never includes credentials. */
export interface AuthenticatedUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  status: UserStatus;
  createdAt: string;
  lastLoginAt: string | null;
}

/**
 * Tokens travel in `httpOnly` cookies, so the body carries only the profile plus the
 * access-token lifetime, which lets a client schedule a refresh before expiry.
 */
export interface AuthSessionResponse {
  user: AuthenticatedUser;
  expiresIn: number;
}

export interface LogoutResponse {
  success: true;
  revokedSessions: number;
}

export interface PaginatedResponse<TItem> {
  items: TItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/** Uniform error body emitted by the global exception filter. */
export interface ApiErrorResponse {
  statusCode: number;
  code: string;
  message: string;
  path: string;
  timestamp: string;
  requestId?: string;
  details?: Record<string, string[]>;
}
