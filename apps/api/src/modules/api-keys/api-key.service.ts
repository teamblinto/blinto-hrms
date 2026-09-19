import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { ApiKey, CreatedApiKey, Permission } from '@repo/types';
import { API_KEY_PERMISSIONS } from '@repo/types';
import { Repository } from 'typeorm';

import type { RequestUser } from '../../common/types/request-user';
import { ApiKeyEntity } from '../../database/entities';
import { Role, UserStatus } from '../../database/enums';
import { AuthErrorCode } from '../auth/auth.constants';
import { AuditAction, AuditService } from '../audit/audit.service';
import { hasPermission } from '../rbac/permission';
import { toPersonSummary } from '../users/user.mapper';
import { hashApiKey, mintApiKey } from './api-key-format';

/**
 * How often `last_used_at` is written.
 *
 * A key used by a polling integration would otherwise turn every read into a write. The
 * column answers "is this key still in use", and a minute's precision answers it as well as
 * a millisecond's would.
 */
const LAST_USED_WRITE_INTERVAL_MS = 60_000;

/** Who minted it, and what the screen shows beside the name. */
const KEY_RELATIONS = { createdBy: { department: true, designation: true } } as const;

export interface CreateApiKeyCommand {
  name: string;
  permissions: Permission[];
  expiresAt: Date | null;
}

/**
 * Keys for other systems: minting, listing, revoking, and turning a presented key into a
 * principal the guards can evaluate.
 *
 * The secret exists in memory for the length of the creation request and is never stored;
 * what the table keeps is its SHA-256, and what the screen ever shows again is a prefix. A
 * lost key is therefore replaced rather than recovered, which is the property that makes a
 * copy of the table useless to an attacker.
 */
@Injectable()
export class ApiKeyService {
  private readonly logger = new Logger(ApiKeyService.name);

  constructor(
    @InjectRepository(ApiKeyEntity)
    private readonly keys: Repository<ApiKeyEntity>,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<ApiKey[]> {
    const rows = await this.keys.find({
      relations: KEY_RELATIONS,
      order: { createdAt: 'DESC' },
    });

    // Live keys first: the list is read to find the key to revoke, or to check what is
    // still out there, and the revoked ones are the record rather than the work.
    return rows
      .sort((left, right) => Number(left.revokedAt !== null) - Number(right.revokedAt !== null))
      .map(toApiKey);
  }

  /**
   * Mints a key.
   *
   * The capabilities are bounded twice. They must be in the read-only allowlist, because a key
   * has no person behind it to be named on anything it writes. And they must be held by the
   * person minting it: somebody delegated the "manage API keys" switch and nothing else must
   * not be able to mint themselves a key that reads the audit log.
   */
  async create(command: CreateApiKeyCommand, actor: RequestUser): Promise<CreatedApiKey> {
    if (actor.apiKeyId) {
      // Unreachable through the guard, since `api-key:manage` is not in the allowlist; stated
      // anyway, because a key that can mint keys is the one thing this design must not allow.
      throw new ForbiddenException('An API key cannot create API keys.');
    }

    const permissions = [...new Set(command.permissions)];

    if (permissions.length === 0) {
      throw new BadRequestException('A key needs at least one capability.');
    }

    const disallowed = permissions.filter(
      (permission) => !API_KEY_PERMISSIONS.includes(permission),
    );

    if (disallowed.length > 0) {
      throw new BadRequestException(
        `API keys are read-only and cannot carry: ${disallowed.join(', ')}.`,
      );
    }

    const beyondActor = permissions.filter((permission) => !hasPermission(actor, permission));

    if (beyondActor.length > 0) {
      throw new ForbiddenException({
        code: AuthErrorCode.INSUFFICIENT_PERMISSIONS,
        message: `You cannot grant a key what you do not hold yourself: ${beyondActor.join(', ')}.`,
      });
    }

    if (command.expiresAt && command.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException('The expiry must be in the future.');
    }

    const minted = mintApiKey();
    const saved = await this.keys.save(
      this.keys.create({
        name: command.name,
        keyPrefix: minted.prefix,
        keyHash: minted.hash,
        // In catalogue order, so two keys with the same access list it the same way.
        permissions: API_KEY_PERMISSIONS.filter((permission) => permissions.includes(permission)),
        createdById: actor.id,
        expiresAt: command.expiresAt,
      }),
    );

    await this.audit.record({
      actorUserId: actor.id,
      action: AuditAction.API_KEY_CREATED,
      entityType: 'api_key',
      entityId: saved.id,
      newValues: {
        name: saved.name,
        prefix: saved.keyPrefix,
        permissions: saved.permissions,
        expiresAt: saved.expiresAt?.toISOString() ?? null,
      },
    });

    const row = await this.keys.findOneOrFail({
      where: { id: saved.id },
      relations: KEY_RELATIONS,
    });

    return { ...toApiKey(row), secret: minted.secret };
  }

  /** Revokes a key. Idempotent: revoking a revoked key changes nothing and reports the row. */
  async revoke(id: string, actor: RequestUser): Promise<ApiKey> {
    const row = await this.keys.findOne({ where: { id }, relations: KEY_RELATIONS });

    if (!row) {
      throw new NotFoundException('API key not found.');
    }

    if (row.revokedAt) {
      return toApiKey(row);
    }

    row.revokedAt = new Date();
    await this.keys.update({ id }, { revokedAt: row.revokedAt });

    await this.audit.record({
      actorUserId: actor.id,
      action: AuditAction.API_KEY_REVOKED,
      entityType: 'api_key',
      entityId: id,
      oldValues: { name: row.name, prefix: row.keyPrefix },
    });

    return toApiKey(row);
  }

  /**
   * Turns a presented key into a principal, or refuses it.
   *
   * Every refusal is the same 401 with the same code. Whether a key is unknown, revoked, or
   * expired is not something the holder of a wrong key needs telling apart, and the
   * administrator who wants to know can read the list.
   */
  async authenticate(secret: string): Promise<RequestUser> {
    const row = await this.keys.findOne({ where: { keyHash: hashApiKey(secret) } });
    const now = Date.now();

    const usable = row !== null && row.revokedAt === null && !hasExpired(row, now);

    if (!usable) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_API_KEY,
        message: 'API key is invalid, revoked, or expired.',
      });
    }

    this.touch(row, now);

    return toServicePrincipal(row);
  }

  /** Records use, no more than once a minute, and never in the request's critical path. */
  private touch(row: ApiKeyEntity, now: number): void {
    if (row.lastUsedAt && now - row.lastUsedAt.getTime() < LAST_USED_WRITE_INTERVAL_MS) {
      return;
    }

    void this.keys.update({ id: row.id }, { lastUsedAt: new Date(now) }).catch((error: unknown) => {
      this.logger.warn(`Could not record use of API key ${row.id}: ${String(error)}`);
    });
  }
}

/** A key with no expiry never expires; one with an expiry is past it at the instant itself. */
function hasExpired(row: Pick<ApiKeyEntity, 'expiresAt'>, now: number): boolean {
  return row.expiresAt !== null && row.expiresAt.getTime() <= now;
}

export function toApiKey(row: ApiKeyEntity): ApiKey {
  return {
    id: row.id,
    name: row.name,
    prefix: row.keyPrefix,
    permissions: [...row.permissions],
    createdBy: row.createdBy ? toPersonSummary(row.createdBy) : null,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
  };
}

/**
 * The principal a key acts as.
 *
 * Shaped like a user because every guard and handler reads `request.user`, and a second
 * principal type would mean a second branch in each of them. The values are placeholders
 * that read as what they are in a log line -- the key's name, an address under `.invalid`
 * -- and `apiKeyId` is what distinguishes it for the one guard that needs to.
 *
 * `id` is the key's id. It is a UUID and it is unique, which is what the handlers that use
 * it for scoping need; it does not exist in `users`, which is why keys never hold a
 * capability that writes.
 */
export function toServicePrincipal(row: ApiKeyEntity): RequestUser {
  return {
    id: row.id,
    apiKeyId: row.id,
    sessionId: row.id,
    permissions: [...row.permissions],
    hasPassword: false,
    employeeId: null,
    employeeCode: null,
    email: `${row.keyPrefix}@api-key.invalid`,
    googleSub: null,
    firstName: row.name,
    lastName: '(API key)',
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
    role: Role.EMPLOYEE,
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
    createdAt: row.createdAt,
    updatedAt: row.createdAt,
    deletedAt: null,
  };
}
