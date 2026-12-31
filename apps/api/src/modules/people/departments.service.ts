import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { type Actor, canAssignLeads, canManage } from '@repo/domain';
import type { CreateDepartmentRequest, DepartmentRow, IsoDate } from '@repo/types';
import { DataSource, type EntityManager } from 'typeorm';

import { FORBIDDEN, NOT_FOUND } from '../../common/actor';
import { lockPerson } from '../../common/locks';
import {
  DepartmentEntity,
  DepartmentLeadChangeEntity,
  LeaveRequestEntity,
  UserEntity,
} from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { fullNameOf, personRef } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { isLeadCandidate, worksIn } from './people.rules';

const INVALID_LEAD = 'Choose a full time member of this department.';

const invalidLead = (field: string, message: string): BadRequestException =>
  new BadRequestException({ code: 'INVALID_LEAD', message, details: { [field]: [message] } });

/** Department leads card and the lead change (SPEC §7.13, people.js:45-60). */
@Injectable()
export class DepartmentsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly settings: OrganizationSettingsService,
    private readonly audit: AuditService,
  ) {}

  /** Active departments in name order; candidates only for Admin and the Owner. */
  async list(actor: Actor): Promise<DepartmentRow[]> {
    return this.rows(this.dataSource.manager, actor, await this.settings.today());
  }

  /**
   * Sets the lead, logs the change and moves the new lead's own PENDING_MANAGER requests to
   * PENDING_FINAL (people.js:58); other waiting requests follow the new lead automatically.
   */
  async assignLead(actor: Actor, departmentId: string, userId: string): Promise<DepartmentRow> {
    if (!canAssignLeads(actor)) {
      throw new ForbiddenException(FORBIDDEN);
    }

    const today = await this.settings.today();

    return this.dataSource.transaction(async (manager) => {
      const department = await manager.getRepository(DepartmentEntity).findOne({
        where: { id: departmentId, isActive: true },
        lock: { mode: 'pessimistic_write' },
      });

      if (!department) {
        throw new NotFoundException(NOT_FOUND);
      }

      // Same per-person lock as leave submission, so a request routed against the old lead cannot
      // slip past the status move below.
      await lockPerson(manager, userId);

      const user = await this.candidate(manager, userId);

      if (!user || !isLeadCandidate(user, department, await this.leadIds(manager), today)) {
        throw invalidLead('userId', INVALID_LEAD);
      }

      await this.setLead(manager, actor, department, user);
      const rows = await this.rows(manager, actor, today);

      return rows.find((row) => row.id === department.id)!;
    });
  }

  /** Adds a department; an optional lead moves into it (`DIALOGS.dept`, people.js). */
  async create(actor: Actor, input: CreateDepartmentRequest): Promise<DepartmentRow> {
    if (!canAssignLeads(actor)) throw new ForbiddenException(FORBIDDEN);
    const today = await this.settings.today();

    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(DepartmentEntity);
      const taken = await repo
        .createQueryBuilder('d')
        .where('lower(d.name) = lower(:name)', { name: input.name })
        .getExists();
      if (taken)
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'There is already a department with this name.',
          details: { name: ['There is already a department with this name.'] },
        });
      const department = await repo.save(repo.create({ name: input.name, isActive: true }));
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'DEPARTMENT_ADDED',
          entityType: 'department',
          entityId: department.id,
          newValues: { name: department.name },
        },
        manager,
      );
      if (input.leadUserId) {
        await lockPerson(manager, input.leadUserId);
        const user = await this.candidate(manager, input.leadUserId);
        const free =
          user?.role !== 'OWNER' &&
          user?.employmentType === 'FULL_TIME' &&
          user.joinedOn <= today &&
          !(await this.leadIds(manager)).has(user.id);
        if (!user || !free)
          throw invalidLead('leadUserId', 'Choose a full time member who leads nothing else.');
        await manager
          .getRepository(UserEntity)
          .update({ id: user.id }, { departmentId: department.id });
        await this.setLead(manager, actor, department, user);
      }
      const rows = await this.rows(manager, actor, today);

      return rows.find((row) => row.id === department.id)!;
    });
  }

  /** Who else works in a department (`dmem`, people.js); main members always stay. */
  async setMembers(actor: Actor, departmentId: string, userIds: string[]): Promise<number> {
    if (!canManage(actor)) throw new ForbiddenException(FORBIDDEN);

    return this.dataSource.transaction(async (manager) => {
      const department = await manager
        .getRepository(DepartmentEntity)
        .findOneBy({ id: departmentId, isActive: true });
      if (!department) throw new NotFoundException(NOT_FOUND);
      const people = await manager.getRepository(UserEntity).find({
        where: { status: 'ACTIVE', isSystemAccount: false },
        relations: { otherDepartments: true },
      });
      const want = new Set(userIds);
      const changed: string[] = [];
      for (const u of people) {
        if (u.role === 'OWNER' || u.departmentId === departmentId || u.id === department.leadUserId)
          continue;
        const had = worksIn(u, departmentId);
        if (had === want.has(u.id)) continue;
        await manager.query(
          had
            ? 'DELETE FROM user_departments WHERE user_id = $1 AND department_id = $2'
            : 'INSERT INTO user_departments (user_id, department_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [u.id, departmentId],
        );
        changed.push(u.id);
      }
      if (changed.length)
        await this.audit.record(
          {
            actorUserId: actor.id,
            action: 'DEPARTMENT_MEMBERS_CHANGED',
            entityType: 'department',
            entityId: departmentId,
            newValues: { changed },
          },
          manager,
        );

      return changed.length;
    });
  }

  private async candidate(manager: EntityManager, userId: string): Promise<UserEntity | null> {
    const user = await manager.getRepository(UserEntity).findOne({
      where: { id: userId, status: 'ACTIVE', isSystemAccount: false },
      lock: { mode: 'pessimistic_write' },
    });
    if (!user) return null;
    // Loaded apart: a row lock does not combine with the join.
    const other = await manager.query<{ id: string }[]>(
      'SELECT department_id AS id FROM user_departments WHERE user_id = $1',
      [userId],
    );
    user.otherDepartments = other as DepartmentEntity[];

    return user;
  }

  private async setLead(
    manager: EntityManager,
    actor: Actor,
    department: DepartmentEntity,
    user: UserEntity,
  ): Promise<void> {
    const previousLeadId = department.leadUserId;

    await manager
      .getRepository(DepartmentEntity)
      .update({ id: department.id }, { leadUserId: user.id });
    await manager.getRepository(DepartmentLeadChangeEntity).insert({
      departmentId: department.id,
      previousLeadId,
      newLeadId: user.id,
      changedById: actor.id,
    });

    const moved = await manager
      .createQueryBuilder()
      .update(LeaveRequestEntity)
      .set({ status: 'PENDING_FINAL' })
      .where('user_id = :userId AND status = :status', {
        userId: user.id,
        status: 'PENDING_MANAGER',
      })
      .returning('id')
      .execute();

    await this.audit.record(
      {
        actorUserId: actor.id,
        action: 'DEPARTMENT_LEAD_CHANGED',
        entityType: 'department',
        entityId: department.id,
        oldValues: { leadUserId: previousLeadId },
        newValues: {
          leadUserId: user.id,
          leadName: fullNameOf(user),
          movedToFinal: (moved.raw as { id: string }[]).map((r) => r.id),
        },
      },
      manager,
    );
  }

  private async rows(
    manager: EntityManager,
    actor: Actor,
    today: IsoDate,
  ): Promise<DepartmentRow[]> {
    // Sequential: inside a transaction every query shares one connection.
    const departments = await manager
      .getRepository(DepartmentEntity)
      .find({ where: { isActive: true }, order: { name: 'ASC' } });
    const members = await manager.getRepository(UserEntity).find({
      where: { status: 'ACTIVE', isSystemAccount: false },
      relations: { department: true, otherDepartments: true },
    });
    const pending = await manager.query<{ department_id: string; n: number }[]>(
      `SELECT u.department_id, count(*)::int AS n
         FROM leave_requests r JOIN users u ON u.id = r.user_id
        WHERE r.status = 'PENDING_MANAGER' AND u.status = 'ACTIVE' AND NOT u.is_system_account
        GROUP BY u.department_id`,
    );
    const leadIds = await this.leadIds(manager);
    const byId = new Map(members.map((u) => [u.id, u]));
    const staff = members
      .filter((u) => u.joinedOn <= today)
      .sort((a, b) => fullNameOf(a).localeCompare(fullNameOf(b)));
    const pendingBy = new Map(pending.map((p) => [p.department_id, p.n]));
    const assigner = canAssignLeads(actor);

    return departments.map((d) => {
      const lead = d.leadUserId ? byId.get(d.leadUserId) : undefined;

      return {
        id: d.id,
        name: d.name,
        lead: lead ? personRef(lead) : null,
        memberCount: staff.filter((u) => worksIn(u, d.id) && u.id !== d.leadUserId).length,
        leadCandidates: assigner
          ? staff.filter((u) => isLeadCandidate(u, d, leadIds, today)).map(personRef)
          : [],
        pendingManagerCount: pendingBy.get(d.id) ?? 0,
      };
    });
  }

  /** Leads of every department, inactive ones too: `uq_departments_lead` covers them all. */
  private async leadIds(manager: EntityManager): Promise<Set<string>> {
    const rows = await manager
      .getRepository(DepartmentEntity)
      .createQueryBuilder('d')
      .select('d.lead_user_id', 'id')
      .where('d.lead_user_id IS NOT NULL')
      .getRawMany<{ id: string }>();

    return new Set(rows.map((r) => r.id));
  }
}
