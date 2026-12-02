import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { type Actor, canAssignLeads } from '@repo/domain';
import type { DepartmentRow, IsoDate } from '@repo/types';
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
import { isLeadCandidate } from './people.rules';

const INVALID_LEAD = 'Choose a full time member of this department.';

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

      const user = await manager.getRepository(UserEntity).findOne({
        where: { id: userId, status: 'ACTIVE', isSystemAccount: false },
        lock: { mode: 'pessimistic_write' },
      });

      if (!user || !isLeadCandidate(user, department, await this.leadIds(manager), today)) {
        throw new BadRequestException({
          code: 'INVALID_LEAD',
          message: INVALID_LEAD,
          details: { userId: [INVALID_LEAD] },
        });
      }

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

      const rows = await this.rows(manager, actor, today);

      return rows.find((row) => row.id === department.id)!;
    });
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
      relations: { department: true },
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
        memberCount: staff.filter((u) => u.departmentId === d.id && u.id !== d.leadUserId).length,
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
