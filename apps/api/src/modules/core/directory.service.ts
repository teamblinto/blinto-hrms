import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type Actor, canManage, type Subject } from '@repo/domain';
import type { IsoDate, PersonRef } from '@repo/types';
import { In, LessThanOrEqual, Repository } from 'typeorm';

import { DepartmentEntity, UserEntity } from '../../database/entities';

/** `trim(first_name || ' ' || last_name)` (SPEC §1.1): exports, the API for other systems. */
export const legalNameOf = (user: Pick<UserEntity, 'firstName' | 'lastName'>): string =>
  `${user.firstName} ${user.lastName}`.trim();

/** The name shown in the app: the nickname, else the full name (`p.name`, people.js). */
export const fullNameOf = (
  user: Pick<UserEntity, 'firstName' | 'lastName'> & { nickname?: string | null },
): string => user.nickname ?? legalNameOf(user);

/** The wire `PersonRef`. Needs `user.department` loaded (every loader here loads it). */
export function personRef(user: UserEntity): PersonRef {
  return {
    id: user.id,
    employeeCode: user.employeeCode,
    fullName: fullNameOf(user),
    jobTitle: user.jobTitle,
    role: user.role,
    employmentType: user.employmentType,
    trialEndsOn: user.trialEndsOn,
    departmentId: user.departmentId,
    departmentName: user.department?.name ?? null,
    avatarFileId: user.avatarFileId,
    joinedOn: user.joinedOn,
    ...(user.otherDepartments?.length
      ? {
          otherDepartments: user.otherDepartments
            .filter((d) => d.isActive)
            .map((d) => ({ id: d.id, name: d.name }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        }
      : {}),
  };
}

/** Main and other departments of a person; needs both loaded. */
export const departmentIdsOf = (user: UserEntity): string[] => [
  ...(user.departmentId ? [user.departmentId] : []),
  ...(user.otherDepartments ?? []).map((d) => d.id),
];

/** The `@repo/domain` policy subject. */
export const subjectOf = (user: Pick<UserEntity, 'id' | 'role' | 'departmentId'>): Subject => ({
  id: user.id,
  role: user.role,
  departmentId: user.departmentId,
});

const byName = (a: UserEntity, b: UserEntity): number => fullNameOf(a).localeCompare(fullNameOf(b));

/**
 * Shared people reads (SPEC §5.1). "Active staff on d" = ACTIVE, not a system account, joined
 * on or before d (§1.1). Suspended and system accounts never appear in lists.
 */
@Injectable()
export class DirectoryService {
  constructor(
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(DepartmentEntity) private readonly departments: Repository<DepartmentEntity>,
  ) {}

  /** Active staff on `onDate`, name order, with departments loaded. */
  async activeStaff(onDate: IsoDate): Promise<UserEntity[]> {
    const rows = await this.users.find({
      where: { status: 'ACTIVE', isSystemAccount: false, joinedOn: LessThanOrEqual(onDate) },
      relations: { department: true, otherDepartments: true },
    });

    return rows.sort(byName);
  }

  /** An ACTIVE, non-system user by id (any joining date), or null. */
  findActive(id: string): Promise<UserEntity | null> {
    return this.users.findOne({
      where: { id, status: 'ACTIVE', isSystemAccount: false },
      relations: { department: true, otherDepartments: true },
    });
  }

  /**
   * Someone whose records the actor may open: an active person, or for HR, Admin and the Owner
   * also a former one. Offboarding keeps the attendance and leave history.
   */
  async findForRecords(actor: Actor, id: string): Promise<UserEntity | null> {
    const user = await this.users.findOne({
      where: { id, isSystemAccount: false },
      relations: { department: true, otherDepartments: true },
    });

    return user && (user.status === 'ACTIVE' || canManage(actor)) ? user : null;
  }

  /** Users by id regardless of status, for rendering historical rows. */
  async usersById(ids: readonly string[]): Promise<Map<string, UserEntity>> {
    if (ids.length === 0) {
      return new Map();
    }

    const rows = await this.users.find({
      where: { id: In([...new Set(ids)]) },
      relations: { department: true, otherDepartments: true },
    });

    return new Map(rows.map((row) => [row.id, row]));
  }

  /** The ACTIVE lead of an active department, or null. */
  async leadOfDepartment(departmentId: string | null): Promise<UserEntity | null> {
    if (!departmentId) {
      return null;
    }

    const department = await this.departments.findOne({
      where: { id: departmentId, isActive: true },
    });

    if (!department?.leadUserId) {
      return null;
    }

    return this.users.findOne({
      where: { id: department.leadUserId, status: 'ACTIVE' },
      relations: { department: true, otherDepartments: true },
    });
  }

  /** The line manager of a person: the lead of their department, unless that is themselves. */
  async leadOfUser(user: Pick<UserEntity, 'id' | 'departmentId'>): Promise<UserEntity | null> {
    const lead = await this.leadOfDepartment(user.departmentId);

    return lead && lead.id !== user.id ? lead : null;
  }

  /** The active department a person leads, or null. */
  departmentLedBy(userId: string): Promise<DepartmentEntity | null> {
    return this.departments.findOne({ where: { leadUserId: userId, isActive: true } });
  }

  /** Active departments by id. */
  async departmentsById(): Promise<Map<string, DepartmentEntity>> {
    const rows = await this.departments.find({ where: { isActive: true }, order: { name: 'ASC' } });

    return new Map(rows.map((row) => [row.id, row]));
  }
}
