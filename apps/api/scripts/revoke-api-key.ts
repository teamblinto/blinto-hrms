// Usage: pnpm --filter @repo/api exec tsx scripts/revoke-api-key.ts <prefix>
// <prefix> is the stored display prefix (e.g. hrms_ak_AbCdEfGh). Idempotent.
import 'dotenv/config';

import { API_KEY_PREFIX } from '@repo/types';
import { IsNull } from 'typeorm';

import { dataSource } from '../src/database/data-source';
import { ApiKeyEntity, AuditLogEntity } from '../src/database/entities';
import type { AuditAction } from '../src/modules/audit/audit.service';

async function main(): Promise<void> {
  const prefix = process.argv[2]?.trim();

  if (!prefix?.startsWith(API_KEY_PREFIX)) {
    console.error('Usage: revoke-api-key.ts <prefix>   (the key prefix, starting with hrms_ak_)');
    process.exitCode = 1;
    return;
  }

  await dataSource.initialize();

  try {
    const revoked = await dataSource.transaction(async (manager) => {
      const keys = await manager
        .getRepository(ApiKeyEntity)
        .find({ where: { keyPrefix: prefix, revokedAt: IsNull() } });

      for (const key of keys) {
        await manager.getRepository(ApiKeyEntity).update({ id: key.id }, { revokedAt: new Date() });
        await manager.getRepository(AuditLogEntity).insert({
          actorUserId: null,
          action: 'API_KEY_REVOKED_BY_SCRIPT' satisfies AuditAction,
          entityType: 'api_key',
          entityId: key.id,
          oldValues: { name: key.name, prefix: key.keyPrefix },
        });
      }

      return keys.length;
    });

    console.log(
      revoked > 0
        ? `Revoked ${String(revoked)} key(s) with prefix ${prefix}.`
        : 'No live key with that prefix.',
    );
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
