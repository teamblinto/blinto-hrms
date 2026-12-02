import { type ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import type { ApiKeyService } from '../../modules/api-keys/api-key.service';
import type { TokenService } from '../../modules/auth/token.service';
import type { DirectoryService } from '../../modules/core/directory.service';
import type { RequestUser } from '../types/request-user';
import { JwtAuthGuard } from './jwt-auth.guard';

function buildContext(request: Partial<Request>): { context: ExecutionContext; request: Request } {
  const full = { headers: {}, cookies: {}, ...request } as Request;

  return {
    request: full,
    context: {
      switchToHttp: () => ({ getRequest: () => full }),
      getHandler: () =>
        function handler() {
          return undefined;
        },
      getClass: () => class Controller {},
    } as unknown as ExecutionContext,
  };
}

function buildGuard(): {
  guard: JwtAuthGuard;
  tokens: {
    verifyAccessToken: ReturnType<typeof vi.fn>;
    loadLiveSessionForFamily: ReturnType<typeof vi.fn>;
  };
  apiKeys: { authenticate: ReturnType<typeof vi.fn> };
} {
  const reflector = new Reflector();
  vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);

  const tokens = {
    verifyAccessToken: vi.fn(() => Promise.reject(new UnauthorizedException('bad jwt'))),
    loadLiveSessionForFamily: vi.fn(),
  };
  const principal: RequestUser = { kind: 'apiKey', id: 'key', apiKeyId: 'key', scopes: [] };
  const apiKeys = { authenticate: vi.fn(() => Promise.resolve(principal)) };

  return {
    guard: new JwtAuthGuard(
      reflector,
      tokens as unknown as TokenService,
      apiKeys as unknown as ApiKeyService,
      {
        departmentLedBy: vi.fn(() => Promise.resolve({ id: 'dept-1' })),
      } as unknown as DirectoryService,
    ),
    tokens,
    apiKeys,
  };
}

describe('JwtAuthGuard with API keys', () => {
  it('sends a bearer key to the key service and never to the JWT verifier', async () => {
    const { guard, tokens, apiKeys } = buildGuard();
    const { context, request } = buildContext({
      headers: { authorization: 'Bearer hrms_ak_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG' },
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);

    expect(apiKeys.authenticate).toHaveBeenCalledWith(
      'hrms_ak_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG',
    );
    expect(tokens.verifyAccessToken).not.toHaveBeenCalled();
    expect(request.user).toMatchObject({ kind: 'apiKey', apiKeyId: 'key' });
  });

  it('sends anything else to the JWT verifier', async () => {
    const { guard, tokens, apiKeys } = buildGuard();
    const { context } = buildContext({
      headers: { authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.x.y' },
    });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);

    expect(tokens.verifyAccessToken).toHaveBeenCalled();
    expect(apiKeys.authenticate).not.toHaveBeenCalled();
  });

  it('surfaces the key service refusal unchanged', async () => {
    const { guard, apiKeys } = buildGuard();
    apiKeys.authenticate.mockImplementation(() =>
      Promise.reject(new UnauthorizedException({ code: 'INVALID_API_KEY' })),
    );
    const { context } = buildContext({ headers: { authorization: 'Bearer hrms_ak_revoked' } });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('still demands a credential', async () => {
    const { guard } = buildGuard();
    const { context } = buildContext({});

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe('JwtAuthGuard with sessions', () => {
  const user = {
    id: 'user-1',
    role: 'EMPLOYEE',
    status: 'ACTIVE',
    departmentId: 'dept-1',
    employmentType: 'FULL_TIME',
    isSystemAccount: false,
    mustChangePassword: false,
    passwordHash: 'hash',
  };

  function withSession(overrides: Record<string, unknown>) {
    const built = buildGuard();
    built.tokens.verifyAccessToken.mockResolvedValue({
      sub: 'user-1',
      sid: 'sess-1',
      fid: 'fam-1',
    });
    built.tokens.loadLiveSessionForFamily.mockResolvedValue({ user: { ...user, ...overrides } });
    return built;
  }

  it('builds the user principal from the row, including the department they lead', async () => {
    const { guard } = withSession({});
    const { context, request } = buildContext({ cookies: { hrms_access_token: 'jwt' } });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual({
      kind: 'user',
      id: 'user-1',
      role: 'EMPLOYEE',
      departmentId: 'dept-1',
      leadsDepartmentId: 'dept-1',
      employmentType: 'FULL_TIME',
      isSystemAccount: false,
      mustChangePassword: false,
      hasPassword: true,
      sessionId: 'sess-1',
    });
  });

  it('refuses a suspended account', async () => {
    const { guard } = withSession({ status: 'SUSPENDED' });
    const { context } = buildContext({ cookies: { hrms_access_token: 'jwt' } });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses a token whose session no longer exists', async () => {
    const { guard, tokens } = withSession({});
    tokens.loadLiveSessionForFamily.mockResolvedValue(null);
    const { context } = buildContext({ cookies: { hrms_access_token: 'jwt' } });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
