import { PASSWORD_RULE, type Role, ROLES } from '@repo/types';
import argon2 from 'argon2';
import { randomInt } from 'node:crypto';
import { type EntityManager, IsNull } from 'typeorm';

import {
  AuditLogEntity,
  DepartmentEntity,
  SessionEntity,
  UserEntity,
} from '../../database/entities';
import type { AuditAction } from '../audit/audit.service';

/**
 * The no-UI people operations behind `scripts/{set-password,set-role,suspend-member,add-department}.ts`
 * (SPEC §5.6). Each runs inside the caller's transaction, audits with a null actor ("System") and
 * throws `AdminError` with an operator-facing message on refusal.
 */
export class AdminError extends Error {}

const audit = (
  manager: EntityManager,
  action: AuditAction,
  entityType: string,
  entityId: string,
  oldValues: Record<string, unknown> | null,
  newValues: Record<string, unknown> | null,
) => {
  const logs = manager.getRepository(AuditLogEntity);

  return logs.save(
    logs.create({ actorUserId: null, action, entityType, entityId, oldValues, newValues }),
  );
};

const revokeSessions = (manager: EntityManager, userId: string) =>
  manager
    .getRepository(SessionEntity)
    .update({ userId, revokedAt: IsNull() }, { revokedAt: new Date() });

async function userByCode(manager: EntityManager, employeeCode: string): Promise<UserEntity> {
  const user = await manager.getRepository(UserEntity).findOne({
    where: { employeeCode: employeeCode.trim().toUpperCase() },
    lock: { mode: 'pessimistic_write' },
  });

  if (!user) {
    throw new AdminError(`No member with employee code ${employeeCode}.`);
  }

  return user;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** 16 random characters that satisfy `PASSWORD_RULE` (D6). */
export function randomPassword(): string {
  for (;;) {
    const value = Array.from({ length: 16 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

    if (PASSWORD_RULE.test(value)) {
      return value;
    }
  }
}

/** Returns the new password; the caller prints it once. */
export async function setPassword(manager: EntityManager, email: string): Promise<string> {
  const user = await manager
    .getRepository(UserEntity)
    .createQueryBuilder('u')
    .where('lower(u.email) = lower(:email)', { email: email.trim() })
    .setLock('pessimistic_write')
    .getOne();

  if (!user) {
    throw new AdminError(`No member with email ${email}.`);
  }

  const password = randomPassword();

  await manager.getRepository(UserEntity).update(
    { id: user.id },
    {
      passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
      mustChangePassword: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
    },
  );
  await revokeSessions(manager, user.id);
  await audit(manager, 'PASSWORD_RESET_BY_SCRIPT', 'user', user.id, null, {
    mustChangePassword: true,
  });

  return password;
}

/** One OWNER only: refuses a second one and refuses to demote the only one. */
export async function setRole(
  manager: EntityManager,
  employeeCode: string,
  role: string,
): Promise<UserEntity> {
  if (!(ROLES as readonly string[]).includes(role)) {
    throw new AdminError(`Role must be one of ${ROLES.join(', ')}.`);
  }

  const user = await userByCode(manager, employeeCode);
  const next = role as Role;

  if (user.role === next) {
    return user;
  }

  if (user.role === 'OWNER') {
    // There is exactly one Owner (`uq_users_single_owner`), so demoting them leaves none.
    throw new AdminError('Refusing to demote the only Owner.');
  }

  if (
    next === 'OWNER' &&
    (await manager.getRepository(UserEntity).exists({ where: { role: 'OWNER' } }))
  ) {
    throw new AdminError('There is already an Owner. Only one Owner is allowed.');
  }

  if (user.status !== 'ACTIVE' || user.isSystemAccount) {
    throw new AdminError('Only active, non-system members can be given a role.');
  }

  await manager.getRepository(UserEntity).update({ id: user.id }, { role: next });
  await audit(
    manager,
    'ROLE_CHANGED_BY_SCRIPT',
    'user',
    user.id,
    { role: user.role },
    { role: next },
  );

  return { ...user, role: next };
}

/** Former members (Round 3 §3): non-destructive, sessions revoked; leads must be replaced first. */
export async function suspendMember(
  manager: EntityManager,
  employeeCode: string,
  undo: boolean,
): Promise<UserEntity> {
  const user = await userByCode(manager, employeeCode);
  const status = undo ? 'ACTIVE' : 'SUSPENDED';

  if (user.status === status) {
    return user;
  }

  if (!undo) {
    if (user.role === 'OWNER') {
      throw new AdminError('The Owner cannot be offboarded.');
    }

    if (await manager.getRepository(DepartmentEntity).exists({ where: { leadUserId: user.id } })) {
      throw new AdminError('Department leads must be replaced before they can be offboarded.');
    }
  }

  await manager.getRepository(UserEntity).update({ id: user.id }, { status });
  await revokeSessions(manager, user.id);
  await audit(
    manager,
    undo ? 'MEMBER_RESTORED_BY_SCRIPT' : 'MEMBER_SUSPENDED_BY_SCRIPT',
    'user',
    user.id,
    { status: user.status },
    { status },
  );

  return { ...user, status };
}

/** An active department without a lead (Design-style: requests go straight to HR). */
export async function addDepartment(
  manager: EntityManager,
  name: string,
): Promise<DepartmentEntity> {
  const trimmed = name.trim();

  if (!trimmed || trimmed.length > 100) {
    throw new AdminError('Give a department name of 1 to 100 characters.');
  }

  const repository = manager.getRepository(DepartmentEntity);

  if (
    await repository
      .createQueryBuilder('d')
      .where('lower(d.name) = lower(:trimmed)', { trimmed })
      .getExists()
  ) {
    throw new AdminError(`A department named ${trimmed} already exists.`);
  }

  const department = await repository.save(repository.create({ name: trimmed, isActive: true }));
  await audit(manager, 'DEPARTMENT_ADDED_BY_SCRIPT', 'department', department.id, null, {
    name: trimmed,
    isActive: true,
  });

  return department;
}
