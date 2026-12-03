// Usage: pnpm --filter @repo/api exec tsx scripts/create-api-key.ts "<name>" <scope…>
// Prints the secret once; only its SHA-256 is stored.
import 'dotenv/config';

import { API_KEY_SCOPES, type ApiKeyScope } from '@repo/types';

import { dataSource } from '../src/database/data-source';
import { ApiKeyEntity, AuditLogEntity } from '../src/database/entities';
import type { AuditAction } from '../src/modules/audit/audit.service';
import { mintApiKey } from '../src/modules/api-keys/api-key-format';

const isScope = (value: string): value is ApiKeyScope =>
  (API_KEY_SCOPES as readonly string[]).includes(value);

async function main(): Promise<void> {
  const [name, ...requested] = process.argv.slice(2);
  const unknown = requested.filter((scope) => !isScope(scope));

  if (!name?.trim() || name.trim().length > 100 || requested.length === 0 || unknown.length > 0) {
    console.error('Usage: create-api-key.ts "<name>" <scope…>');
    console.error(`Scopes: ${API_KEY_SCOPES.join(', ')}`);
    if (unknown.length > 0) console.error(`Unknown scope(s): ${unknown.join(', ')}`);
    process.exitCode = 1;
    return;
  }

  const scopes = API_KEY_SCOPES.filter((scope) => requested.includes(scope));
  const minted = mintApiKey();

  await dataSource.initialize();

  try {
    const saved = await dataSource.transaction(async (manager) => {
      const key = await manager.getRepository(ApiKeyEntity).save(
        manager.getRepository(ApiKeyEntity).create({
          name: name.trim(),
          keyPrefix: minted.prefix,
          keyHash: minted.hash,
          scopes,
          createdById: null,
          expiresAt: null,
        }),
      );
      await manager.getRepository(AuditLogEntity).insert({
        actorUserId: null,
        action: 'API_KEY_CREATED_BY_SCRIPT' satisfies AuditAction,
        entityType: 'api_key',
        entityId: key.id,
        newValues: { name: key.name, prefix: key.keyPrefix, scopes },
      });
      return key;
    });

    console.log(`Created API key "${saved.name}" (${saved.keyPrefix}) with: ${scopes.join(', ')}`);
    console.log('Secret (shown once, store it now):');
    console.log(minted.secret);
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
