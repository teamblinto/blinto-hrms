import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { API_KEY_SCOPES, type ApiKeyScope } from '@repo/types';
import { Repository } from 'typeorm';

import type { ApiKeyPrincipal } from '../../common/types/request-user';
import { ApiKeyEntity } from '../../database/entities';
import { AuthErrorCode } from '../auth/auth.constants';
import { hashApiKey } from './api-key-format';

/** `last_used_at` is written at most once a minute so a polling client does not write per read. */
const LAST_USED_WRITE_INTERVAL_MS = 60_000;

/**
 * Turns a presented API key into a principal. Keys are minted and revoked by script; the
 * secret is never stored, only its SHA-256.
 */
@Injectable()
export class ApiKeyService {
  private readonly logger = new Logger(ApiKeyService.name);

  constructor(
    @InjectRepository(ApiKeyEntity)
    private readonly keys: Repository<ApiKeyEntity>,
  ) {}

  /** Unknown, revoked and expired keys get the same 401. */
  async authenticate(secret: string): Promise<ApiKeyPrincipal> {
    const row = await this.keys.findOne({ where: { keyHash: hashApiKey(secret) } });
    const now = Date.now();
    const usable =
      row !== null &&
      row.revokedAt === null &&
      (row.expiresAt === null || row.expiresAt.getTime() > now);

    if (!usable) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_API_KEY,
        message: 'API key is invalid, revoked, or expired.',
      });
    }

    this.touch(row, now);

    return {
      kind: 'apiKey',
      id: row.id,
      apiKeyId: row.id,
      scopes: row.scopes.filter((scope): scope is ApiKeyScope =>
        (API_KEY_SCOPES as readonly string[]).includes(scope),
      ),
    };
  }

  private touch(row: ApiKeyEntity, now: number): void {
    if (row.lastUsedAt && now - row.lastUsedAt.getTime() < LAST_USED_WRITE_INTERVAL_MS) {
      return;
    }

    void this.keys.update({ id: row.id }, { lastUsedAt: new Date(now) }).catch((error: unknown) => {
      this.logger.warn(`Could not record use of API key ${row.id}: ${String(error)}`);
    });
  }
}
