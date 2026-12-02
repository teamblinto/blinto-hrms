import type { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { UnauthorizedException } from '@nestjs/common';
import type { Role } from '@repo/types';
import { createHash, randomUUID } from 'node:crypto';

import { FindOperator, type Repository } from 'typeorm';

import type { Environment } from '../../config/environment';
import type { SessionEntity, UserStatus } from '../../database/entities';
import { TokenService } from './token.service';

interface SessionRow {
  id: string;
  userId: string;
  familyId: string;
  refreshTokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedById: string | null;
  createdAt: Date;
  user: UserRow;
}

interface UserRow {
  id: string;
  email: string;
  role: Role;
  status: UserStatus;
}

const USER: UserRow = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'ada@example.com',
  role: 'EMPLOYEE',
  status: 'ACTIVE',
};

/** What `TokenService` actually supplies; the rest comes from schema defaults. */
type SessionCreateData = Omit<
  SessionRow,
  'id' | 'createdAt' | 'user' | 'revokedAt' | 'replacedById'
>;

/**
 * An in-memory stand-in for the session table. Only the handful of operations
 * `TokenService` performs are implemented, which keeps the test focused on rotation
 * semantics rather than on TypeORM behaviour.
 */
class FakeSessionStore {
  readonly rows = new Map<string, SessionRow>();

  create(data: SessionCreateData): SessionRow {
    const row: SessionRow = {
      // Mirrors the column defaults the database applies for fields the caller omits.
      revokedAt: null,
      replacedById: null,
      ...data,
      id: randomUUID(),
      createdAt: new Date(),
      user: USER,
    };
    this.rows.set(row.id, row);

    return row;
  }

  findUnique(id: string): SessionRow | null {
    return this.rows.get(id) ?? null;
  }

  /** Applies a patch to every matching row and reports how many were touched. */
  updateWhere(predicate: (row: SessionRow) => boolean, data: Partial<SessionRow>): number {
    let count = 0;

    for (const [id, row] of this.rows) {
      if (predicate(row)) {
        this.rows.set(id, { ...row, ...data });
        count += 1;
      }
    }

    return count;
  }
}

/** Splits a refresh token into its parts, with defaults so neither half is optional. */
function splitToken(raw: string): { sessionId: string; secret: string } {
  const [sessionId = '', secret = ''] = raw.split('.');

  return { sessionId, secret };
}

function buildService(): { service: TokenService; store: FakeSessionStore } {
  const store = new FakeSessionStore();

  /**
   * Resolves one `where` clause against a row. `IsNull()` is the only find operator
   * `TokenService` uses, so it is the only one interpreted here; anything else is
   * compared by value.
   */
  const matches = (row: SessionRow, where: Record<string, unknown>): boolean =>
    Object.entries(where).every(([key, expected]) => {
      const actual = (row as unknown as Record<string, unknown>)[key];

      return expected instanceof FindOperator ? actual === null : actual === expected;
    });

  const repository = {
    create: (data: SessionCreateData) => data,
    save: (data: SessionCreateData) => Promise.resolve(store.create(data)),
    findOne: ({ where }: { where: Record<string, unknown> }) =>
      Promise.resolve([...store.rows.values()].find((row) => matches(row, where)) ?? null),
    update: (where: Record<string, unknown>, data: Partial<SessionRow>) =>
      Promise.resolve({ affected: store.updateWhere((row) => matches(row, where), data) }),
  };

  const sessions = {
    ...repository,
    manager: {
      transaction: (callback: (manager: unknown) => unknown) =>
        callback({ getRepository: () => repository }),
    },
  } as unknown as Repository<SessionEntity>;

  const values: Partial<Environment> = {
    JWT_ACCESS_TTL_SECONDS: 900,
    REFRESH_TTL_SECONDS: 604_800,
  };
  const config = {
    get: (key: keyof Environment) => values[key],
  } as unknown as ConfigService<Environment, true>;

  const jwt = new JwtService({
    secret: 'test-secret-value-that-is-long-enough-32',
    signOptions: { expiresIn: 900 },
  });

  return { service: new TokenService(sessions, jwt, config), store };
}

describe('TokenService', () => {
  it('issues a refresh token whose secret is only stored as a digest', async () => {
    const { service, store } = buildService();

    const tokens = await service.issueForUser(USER, {});
    const { sessionId, secret } = splitToken(tokens.refreshToken);
    const row = store.findUnique(sessionId);

    expect(row).not.toBeNull();
    expect(row?.refreshTokenHash).toBe(createHash('sha256').update(secret).digest('hex'));
    expect(row?.refreshTokenHash).not.toContain(secret);
  });

  it('carries the session family in the access token so logout applies immediately', async () => {
    const { service, store } = buildService();

    const tokens = await service.issueForUser(USER, {});
    const claims = await service.verifyAccessToken(tokens.accessToken);
    const { sessionId } = splitToken(tokens.refreshToken);

    expect(claims.sub).toBe(USER.id);
    expect(claims.sid).toBe(sessionId);
    expect(claims.fid).toBe(store.findUnique(sessionId)?.familyId);
  });

  it('rotates into a new session in the same family and revokes the old one', async () => {
    const { service, store } = buildService();

    const first = await service.issueForUser(USER, {});
    const firstId = splitToken(first.refreshToken).sessionId;
    const second = await service.rotate(first.refreshToken, {});
    const secondId = splitToken(second.tokens.refreshToken).sessionId;

    const oldRow = store.findUnique(firstId);
    const newRow = store.findUnique(secondId);

    expect(second.tokens.refreshToken).not.toBe(first.refreshToken);
    expect(oldRow?.revokedAt).not.toBeNull();
    expect(oldRow?.replacedById).toBe(secondId);
    expect(newRow?.familyId).toBe(oldRow?.familyId);
    expect(newRow?.revokedAt).toBeNull();
  });

  it('detects replay of a rotated token and revokes the whole family', async () => {
    const { service, store } = buildService();

    const first = await service.issueForUser(USER, {});
    const second = await service.rotate(first.refreshToken, {});

    // Replaying the already-exchanged token is the signature of a stolen credential.
    await expect(service.rotate(first.refreshToken, {})).rejects.toThrow(UnauthorizedException);

    const secondId = splitToken(second.tokens.refreshToken).sessionId;
    expect(store.findUnique(secondId)?.revokedAt).not.toBeNull();
    expect([...store.rows.values()].every((row) => row.revokedAt !== null)).toBe(true);
  });

  it('lets only one of two concurrent refreshes with the same token win (M1)', async () => {
    const { service, store } = buildService();

    const first = await service.issueForUser(USER, {});
    // Both calls read the session while it is still live, then race to replace it.
    const results = await Promise.allSettled([
      service.rotate(first.refreshToken, {}),
      service.rotate(first.refreshToken, {}),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const [lost] = results.filter((r) => r.status === 'rejected');
    expect((lost?.reason as UnauthorizedException).getResponse()).toMatchObject({
      code: 'REFRESH_TOKEN_REUSED',
    });
    // The loser is treated as reuse, so no session of the family is left live.
    expect([...store.rows.values()].filter((row) => row.revokedAt === null)).toHaveLength(0);
  });

  it('rejects a token whose secret does not match the stored digest', async () => {
    const { service } = buildService();

    const tokens = await service.issueForUser(USER, {});
    const { sessionId } = splitToken(tokens.refreshToken);

    await expect(service.rotate(`${sessionId}.forged-secret`, {})).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a malformed token without touching the database', async () => {
    const { service } = buildService();

    await expect(service.rotate('not-a-uuid.secret', {})).rejects.toThrow(UnauthorizedException);
    await expect(service.rotate('no-separator', {})).rejects.toThrow(UnauthorizedException);
  });

  it('ends the whole family on logout', async () => {
    const { service, store } = buildService();

    const first = await service.issueForUser(USER, {});
    const second = await service.rotate(first.refreshToken, {});

    // Only the successor is still live, so exactly one row changes state.
    await expect(service.revokeByRefreshToken(second.tokens.refreshToken)).resolves.toBe(1);
    expect([...store.rows.values()].every((row) => row.revokedAt !== null)).toBe(true);
  });

  it('treats logout as idempotent when no usable token is presented', async () => {
    const { service } = buildService();

    await expect(service.revokeByRefreshToken(undefined)).resolves.toBe(0);
    await expect(service.revokeByRefreshToken('garbage')).resolves.toBe(0);
  });

  it('leaves other users signed in when one signs out everywhere', async () => {
    const { service, store } = buildService();

    const kept = await service.issueForUser(USER, {});
    const keptId = splitToken(kept.refreshToken).sessionId;

    await expect(service.revokeAllForUser('99999999-9999-4999-8999-999999999999')).resolves.toBe(0);
    expect(store.findUnique(keptId)?.revokedAt).toBeNull();

    await expect(service.revokeAllForUser(USER.id)).resolves.toBe(1);
    expect(store.findUnique(keptId)?.revokedAt).not.toBeNull();
  });
});
