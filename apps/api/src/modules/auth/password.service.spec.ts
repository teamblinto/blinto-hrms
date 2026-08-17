import type { ConfigService } from '@nestjs/config';
import argon2 from 'argon2';

import type { Environment } from '../../config/environment';
import { PasswordService } from './password.service';

const MEMORY_COST = 8_192;

function buildService(): PasswordService {
  const values: Partial<Environment> = {
    ARGON2_MEMORY_COST: MEMORY_COST,
    ARGON2_TIME_COST: 2,
    ARGON2_PARALLELISM: 1,
  };
  const config = {
    get: (key: keyof Environment) => values[key],
  } as unknown as ConfigService<Environment, true>;

  return new PasswordService(config);
}

describe('PasswordService', () => {
  const service = buildService();

  it('produces an argon2id hash that verifies', async () => {
    const hash = await service.hash('Corr3ct-Horse-Battery');

    expect(hash.startsWith('$argon2id$')).toBe(true);
    await expect(service.verify(hash, 'Corr3ct-Horse-Battery')).resolves.toBe(true);
  });

  it('salts each hash independently', async () => {
    const first = await service.hash('same-password');
    const second = await service.hash('same-password');

    expect(first).not.toBe(second);
  });

  it('rejects a wrong password', async () => {
    const hash = await service.hash('Corr3ct-Horse-Battery');

    await expect(service.verify(hash, 'wrong-password')).resolves.toBe(false);
  });

  it('treats a malformed hash as a failed verification rather than throwing', async () => {
    await expect(service.verify('not-a-hash', 'anything')).resolves.toBe(false);
  });

  it('flags a hash made with weaker parameters for rehashing', async () => {
    const weaker = await argon2.hash('Corr3ct-Horse-Battery', {
      type: argon2.argon2id,
      memoryCost: MEMORY_COST / 2,
      timeCost: 2,
      parallelism: 1,
    });

    expect(service.needsRehash(weaker)).toBe(true);
  });

  it('leaves a current hash alone', async () => {
    const current = await service.hash('Corr3ct-Horse-Battery');

    expect(service.needsRehash(current)).toBe(false);
  });

  it('always resolves false for the decoy used on unknown accounts', async () => {
    await expect(service.verifyDecoy('anything')).resolves.toBe(false);
  });
});
