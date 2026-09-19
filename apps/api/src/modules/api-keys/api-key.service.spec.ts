import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { API_KEY_PERMISSIONS, Permission } from '@repo/types';
import { randomUUID } from 'node:crypto';
import type { Repository } from 'typeorm';

import type { RequestUser } from '../../common/types/request-user';
import type { ApiKeyEntity } from '../../database/entities';
import { Role, UserStatus } from '../../database/enums';
import { effectivePermissionsFor } from '../rbac/role-permissions';
import type { AuditService } from '../audit/audit.service';
import { ApiKeyService, toServicePrincipal } from './api-key.service';

type KeyRow = Omit<ApiKeyEntity, 'createdBy'> & { createdBy: ApiKeyEntity['createdBy'] };

/** What `create` supplies; the schema fills in the rest. */
type KeyCreateData = Pick<
  KeyRow,
  'name' | 'keyPrefix' | 'keyHash' | 'permissions' | 'createdById' | 'expiresAt'
>;

/** An in-memory table, with only the operations the service performs. */
class FakeKeyStore {
  readonly rows = new Map<string, KeyRow>();

  insert(data: KeyCreateData): KeyRow {
    const row: KeyRow = {
      ...data,
      id: randomUUID(),
      lastUsedAt: null,
      revokedAt: null,
      createdAt: new Date(),
      createdBy: null,
    };
    this.rows.set(row.id, row);

    return row;
  }

  find(where: Record<string, unknown>): KeyRow | null {
    return (
      [...this.rows.values()].find((row) =>
        Object.entries(where).every(
          ([key, expected]) => (row as unknown as Record<string, unknown>)[key] === expected,
        ),
      ) ?? null
    );
  }
}

function buildActor(role: Role, permissions?: Permission[]): RequestUser {
  return {
    permissions: permissions ?? effectivePermissionsFor({ role }),
    id: '11111111-1111-4111-8111-111111111111',
    sessionId: '22222222-2222-4222-8222-222222222222',
    hasPassword: true,
    employeeId: 'EMP-0001',
    employeeCode: 'BLT-0001',
    email: 'admin@example.com',
    googleSub: null,
    firstName: 'Ada',
    lastName: 'Admin',
    phone: null,
    avatarUrl: null,
    joinedOn: null,
    employeeTypeId: null,
    employeeType: null,
    employmentDurationMonths: null,
    employmentPeriodStartDate: null,
    employmentPeriodEndDate: null,
    annualLeaveEligibleFrom: null,
    telegramChatId: null,
    telegramUsername: null,
    telegramLinkedAt: null,
    role,
    status: UserStatus.ACTIVE,
    departmentId: null,
    department: null,
    designationId: null,
    designation: null,
    teamId: null,
    team: null,
    managerUserId: null,
    manager: null,
    attendancePolicyId: null,
    attendancePolicy: null,
    mustChangePassword: false,
    approvedById: null,
    approvedBy: null,
    approvedAt: null,
    failedLoginAttempts: 0,
    lockedUntil: null,
    lastLoginAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  };
}

function buildService(): {
  service: ApiKeyService;
  store: FakeKeyStore;
  audit: { record: ReturnType<typeof vi.fn> };
} {
  const store = new FakeKeyStore();
  const repository = {
    create: (data: KeyCreateData) => data,
    save: (data: KeyCreateData) => Promise.resolve(store.insert(data)),
    find: () => Promise.resolve([...store.rows.values()]),
    findOne: ({ where }: { where: Record<string, unknown> }) => Promise.resolve(store.find(where)),
    findOneOrFail: ({ where }: { where: Record<string, unknown> }) => {
      const row = store.find(where);

      return row ? Promise.resolve(row) : Promise.reject(new Error('not found'));
    },
    update: (where: Record<string, unknown>, data: Partial<KeyRow>) => {
      const row = store.find(where);

      if (row) {
        store.rows.set(row.id, { ...row, ...data });
      }

      return Promise.resolve({ affected: row ? 1 : 0 });
    },
  } as unknown as Repository<ApiKeyEntity>;
  const audit = { record: vi.fn(() => Promise.resolve()) };

  return {
    service: new ApiKeyService(repository, audit as unknown as AuditService),
    store,
    audit,
  };
}

const READ_SCORES = [Permission.ATTENDANCE_READ_ANY, Permission.LEAVE_READ_ANY];

describe('ApiKeyService', () => {
  describe('create', () => {
    it('mints a key, stores only its hash, and shows the secret once', async () => {
      const { service, store, audit } = buildService();

      const created = await service.create(
        { name: 'Performance System', permissions: READ_SCORES, expiresAt: null },
        buildActor(Role.ADMIN),
      );

      expect(created.secret.startsWith('hrms_ak_')).toBe(true);
      expect(created.prefix).toBe(created.secret.slice(0, created.prefix.length));
      expect(created.permissions).toEqual(READ_SCORES);

      const [row] = [...store.rows.values()];
      expect(row?.keyHash).not.toContain(created.secret);
      expect(JSON.stringify(row)).not.toContain(created.secret);

      // The audit line names the key and never the secret.
      expect(audit.record).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(audit.record.mock.calls[0])).not.toContain(created.secret);
    });

    it('refuses a capability outside the read-only allowlist', async () => {
      const { service } = buildService();

      await expect(
        service.create(
          { name: 'x', permissions: [Permission.LEAVE_APPROVE], expiresAt: null },
          buildActor(Role.ADMIN),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('refuses a capability the minting person does not hold', async () => {
      const { service } = buildService();
      // Somebody handed the "manage API keys" switch and nothing else.
      const actor = buildActor(Role.EMPLOYEE, [Permission.API_KEY_MANAGE]);

      await expect(
        service.create({ name: 'x', permissions: READ_SCORES, expiresAt: null }, actor),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('refuses an expiry in the past and an empty capability list', async () => {
      const { service } = buildService();
      const actor = buildActor(Role.ADMIN);

      await expect(
        service.create(
          { name: 'x', permissions: READ_SCORES, expiresAt: new Date(Date.now() - 1_000) },
          actor,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.create({ name: 'x', permissions: [], expiresAt: null }, actor),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('never lets a key mint keys, whatever it presents', async () => {
      const { service } = buildService();
      const keyPrincipal = { ...buildActor(Role.ADMIN), apiKeyId: randomUUID() };

      await expect(
        service.create({ name: 'x', permissions: READ_SCORES, expiresAt: null }, keyPrincipal),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('keeps the manage capability out of the allowlist, so the rule above cannot be reached', () => {
      expect(API_KEY_PERMISSIONS).not.toContain(Permission.API_KEY_MANAGE);
      expect(API_KEY_PERMISSIONS).not.toContain(Permission.PERMISSION_MANAGE);
    });
  });

  describe('authenticate', () => {
    it('resolves a live key to a principal carrying exactly its capabilities', async () => {
      const { service } = buildService();
      const created = await service.create(
        { name: 'Performance System', permissions: READ_SCORES, expiresAt: null },
        buildActor(Role.ADMIN),
      );

      const principal = await service.authenticate(created.secret);

      expect(principal.apiKeyId).toBe(created.id);
      expect(principal.id).toBe(created.id);
      expect(principal.permissions).toEqual(READ_SCORES);
      expect(principal.mustChangePassword).toBe(false);
      expect(principal.status).toBe(UserStatus.ACTIVE);
    });

    it('refuses an unknown, a revoked, and an expired key alike', async () => {
      const { service, store } = buildService();
      const actor = buildActor(Role.ADMIN);

      await expect(service.authenticate('hrms_ak_nonsense')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      const revoked = await service.create(
        { name: 'revoked', permissions: READ_SCORES, expiresAt: null },
        actor,
      );
      await service.revoke(revoked.id, actor);
      await expect(service.authenticate(revoked.secret)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      const expiring = await service.create(
        { name: 'expiring', permissions: READ_SCORES, expiresAt: new Date(Date.now() + 50) },
        actor,
      );
      const row = store.find({ id: expiring.id });
      if (row) {
        store.rows.set(row.id, { ...row, expiresAt: new Date(Date.now() - 1) });
      }
      await expect(service.authenticate(expiring.secret)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('records the last use without blocking the request', async () => {
      const { service, store } = buildService();
      const created = await service.create(
        { name: 'x', permissions: READ_SCORES, expiresAt: null },
        buildActor(Role.ADMIN),
      );

      await service.authenticate(created.secret);
      // The write is fire-and-forget; let the microtask settle before reading.
      await Promise.resolve();

      expect(store.find({ id: created.id })?.lastUsedAt).toBeInstanceOf(Date);
    });
  });

  describe('revoke', () => {
    it('marks the row and is idempotent', async () => {
      const { service, audit } = buildService();
      const actor = buildActor(Role.ADMIN);
      const created = await service.create(
        { name: 'x', permissions: READ_SCORES, expiresAt: null },
        actor,
      );

      const first = await service.revoke(created.id, actor);
      const second = await service.revoke(created.id, actor);

      expect(first.revokedAt).not.toBeNull();
      expect(second.revokedAt).toBe(first.revokedAt);
      // One create, one revoke: the second revoke changed nothing and logged nothing.
      expect(audit.record).toHaveBeenCalledTimes(2);
    });

    it('reports a missing key', async () => {
      const { service } = buildService();

      await expect(service.revoke(randomUUID(), buildActor(Role.ADMIN))).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('list', () => {
    it('puts live keys before revoked ones and never includes a secret', async () => {
      const { service } = buildService();
      const actor = buildActor(Role.ADMIN);
      const older = await service.create(
        { name: 'older', permissions: READ_SCORES, expiresAt: null },
        actor,
      );
      const newer = await service.create(
        { name: 'newer', permissions: READ_SCORES, expiresAt: null },
        actor,
      );
      await service.revoke(newer.id, actor);

      const listed = await service.list();

      expect(listed.map((key) => key.name)).toEqual(['older', 'newer']);
      expect(JSON.stringify(listed)).not.toContain(older.secret);
      expect(JSON.stringify(listed)).not.toContain(newer.secret);
    });
  });

  it('builds a principal with no person behind it', () => {
    const principal = toServicePrincipal({
      id: randomUUID(),
      name: 'Performance System',
      keyPrefix: 'hrms_ak_abcdefgh',
      keyHash: 'x',
      permissions: READ_SCORES,
      createdById: null,
      createdBy: null,
      lastUsedAt: null,
      expiresAt: null,
      revokedAt: null,
      createdAt: new Date(),
    });

    expect(principal.hasPassword).toBe(false);
    expect(principal.role).toBe(Role.EMPLOYEE);
    expect(principal.email.endsWith('.invalid')).toBe(true);
  });
});
