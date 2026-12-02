import { UnauthorizedException } from '@nestjs/common';
import type { Repository } from 'typeorm';

import type { ApiKeyEntity } from '../../database/entities';
import { hashApiKey, mintApiKey } from './api-key-format';
import { ApiKeyService } from './api-key.service';

function serviceWith(row: Partial<ApiKeyEntity> | null): {
  service: ApiKeyService;
  update: ReturnType<typeof vi.fn>;
} {
  const update = vi.fn().mockResolvedValue({ affected: 1 });
  const keys = {
    findOne: vi.fn().mockResolvedValue(
      row && {
        id: 'key-1',
        name: 'Integration',
        keyPrefix: 'hrms_ak_abcdefgh',
        scopes: ['attendance:read:any', 'leave:read:any', 'api-key:manage'],
        revokedAt: null,
        expiresAt: null,
        lastUsedAt: null,
        ...row,
      },
    ),
    update,
  } as unknown as Repository<ApiKeyEntity>;

  return { service: new ApiKeyService(keys), update };
}

describe('ApiKeyService.authenticate', () => {
  const { secret } = mintApiKey();

  it('turns a live key into an apiKey principal with only known scopes', async () => {
    const { service, update } = serviceWith({ keyHash: hashApiKey(secret) });

    await expect(service.authenticate(secret)).resolves.toEqual({
      kind: 'apiKey',
      id: 'key-1',
      apiKeyId: 'key-1',
      scopes: ['attendance:read:any', 'leave:read:any'],
    });
    expect(update).toHaveBeenCalledOnce();
  });

  it.each([
    ['unknown', null],
    ['revoked', { revokedAt: new Date() }],
    ['expired', { expiresAt: new Date(Date.now() - 1000) }],
  ])('refuses an %s key with the same 401', async (_label, row) => {
    const { service } = serviceWith(row);

    await expect(service.authenticate(secret)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
