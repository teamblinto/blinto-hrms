import { type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import type { ApiKeyService } from '../../modules/api-keys/api-key.service';
import type { TokenService } from '../../modules/auth/token.service';
import type { RequestUser } from '../types/request-user';
import { JwtAuthGuard } from './jwt-auth.guard';

/**
 * Only the branch that tells a key from a session is covered here. Session verification
 * itself is `TokenService`'s and has its own tests; what this guard adds is the decision of
 * which verifier a credential goes to, and that it never goes to both.
 */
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
  tokens: { verifyAccessToken: ReturnType<typeof vi.fn> };
  apiKeys: { authenticate: ReturnType<typeof vi.fn> };
} {
  const reflector = new Reflector();
  vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);

  const tokens = {
    verifyAccessToken: vi.fn(() => Promise.reject(new UnauthorizedException('bad jwt'))),
    loadLiveSessionForFamily: vi.fn(),
  };
  const principal = { id: 'key', apiKeyId: 'key', permissions: [] } as unknown as RequestUser;
  const apiKeys = { authenticate: vi.fn(() => Promise.resolve(principal)) };

  return {
    guard: new JwtAuthGuard(
      reflector,
      tokens as unknown as TokenService,
      apiKeys as unknown as ApiKeyService,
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
    expect(request.user?.apiKeyId).toBe('key');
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
