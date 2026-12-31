import { type ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ApiKeyScope } from '@repo/types';

import type { RequestUser } from '../types/request-user';
import { ApiKeyScopeGuard } from './api-key-scope.guard';

function check(user: RequestUser | undefined, routeScope: ApiKeyScope | undefined): boolean {
  const reflector = new Reflector();
  vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(routeScope);
  const context = {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as unknown as ExecutionContext;

  return new ApiKeyScopeGuard(reflector).canActivate(context);
}

const key = (scopes: ApiKeyScope[]): RequestUser => ({
  kind: 'apiKey',
  id: 'key-1',
  apiKeyId: 'key-1',
  scopes,
});

const person: RequestUser = {
  kind: 'user',
  id: 'user-1',
  role: 'EMPLOYEE',
  departmentId: null,
  leadsDepartmentId: null,
  employmentType: 'FULL_TIME',
  isSystemAccount: false,
  mustChangePassword: false,
  firstDayLock: false,
  hasPassword: true,
  sessionId: 'sess-1',
};

describe('ApiKeyScopeGuard', () => {
  it('refuses an API key on a route without @ApiKeyScope', () => {
    expect(() => check(key(['attendance:read:any']), undefined)).toThrow(ForbiddenException);
  });

  it('allows an API key that holds the route scope', () => {
    expect(check(key(['attendance:read:any']), 'attendance:read:any')).toBe(true);
  });

  it('refuses an API key without the route scope', () => {
    expect(() => check(key(['leave:read:any']), 'attendance:read:any')).toThrow(ForbiddenException);
  });

  it('lets people and anonymous requests through (other guards and services decide)', () => {
    expect(check(person, undefined)).toBe(true);
    expect(check(person, 'attendance:read:any')).toBe(true);
    expect(check(undefined, undefined)).toBe(true);
  });
});
