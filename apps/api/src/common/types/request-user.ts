import type { ApiKeyScope, EmploymentType, Role } from '@repo/types';

export interface UserPrincipal {
  kind: 'user';
  id: string;
  role: Role;
  departmentId: string | null;
  leadsDepartmentId: string | null;
  employmentType: EmploymentType;
  isSystemAccount: boolean;
  mustChangePassword: boolean;
  /** A new employee who can only open their information and first day items. */
  firstDayLock: boolean;
  hasPassword: boolean;
  sessionId: string;
}

export interface ApiKeyPrincipal {
  kind: 'apiKey';
  id: string;
  apiKeyId: string;
  scopes: ApiKeyScope[];
}

/** The authenticated principal attached by `JwtAuthGuard` (SPEC §3.4). */
export type RequestUser = UserPrincipal | ApiKeyPrincipal;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: RequestUser;
    }
  }
}
