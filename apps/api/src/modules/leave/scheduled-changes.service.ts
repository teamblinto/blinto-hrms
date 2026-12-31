import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { type Actor, canEditLeaveRules, RULE_FIELDS } from '@repo/domain';
import type { IsoDate, ScheduledLeaveChange } from '@repo/types';
import { DataSource, type EntityManager, In, IsNull, LessThanOrEqual } from 'typeorm';

import { FORBIDDEN, NOT_FOUND } from '../../common/actor';
import { lockPerson } from '../../common/locks';
import { businessDate } from '../../common/time/business-date';
import { LeaveScheduledChangeEntity, UserEntity } from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { fullNameOf } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { CategoriesService } from './categories.service';
import { publishRules } from './publish-rules';
import { currentVersion } from './world.service';

const WAITING = { appliedAt: IsNull(), removedAt: IsNull() };

/** Rule and category changes waiting for their date (`PLAN`, entitle.js). */
@Injectable()
export class ScheduledChangesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: OrganizationSettingsService,
    private readonly categories: CategoriesService,
    private readonly audit: AuditService,
  ) {}

  waiting(manager: EntityManager = this.dataSource.manager): Promise<LeaveScheduledChangeEntity[]> {
    return manager
      .getRepository(LeaveScheduledChangeEntity)
      .find({ where: WAITING, order: { startsOn: 'ASC', setAt: 'ASC' } });
  }

  async list(manager: EntityManager): Promise<ScheduledLeaveChange[]> {
    const rows = await this.waiting(manager);
    const ids = [...new Set(rows.map((r) => r.setById).filter((x): x is string => !!x))];
    const users = new Map(
      (ids.length ? await manager.getRepository(UserEntity).findBy({ id: In(ids) }) : []).map(
        (u) => [u.id, fullNameOf(u)],
      ),
    );
    const tz = await this.settings.timezone();

    return rows.map((r) => ({
      id: r.id,
      text: r.text,
      startsOn: r.startsOn,
      setByName: users.get(r.setById ?? '') ?? 'System',
      setOn: businessDate(tz, r.setAt),
    }));
  }

  async remove(actor: Actor, id: string): Promise<void> {
    if (!canEditLeaveRules(actor)) throw new ForbiddenException(FORBIDDEN);
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(LeaveScheduledChangeEntity);
      const row = await repo.findOne({ where: { id, ...WAITING } });
      if (!row) throw new NotFoundException(NOT_FOUND);
      await repo.update({ id }, { removedAt: new Date() });
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'LEAVE_SCHEDULED_CHANGE_REMOVED',
          entityType: 'leave_scheduled_change',
          entityId: id,
          oldValues: { text: row.text, startsOn: row.startsOn },
        },
        manager,
      );
    });
  }

  /** Applies every change due by `today`, oldest first, once. */
  async applyDue(manager: EntityManager, today: IsoDate): Promise<number> {
    await lockPerson(manager, 'leave-rules');
    const repo = manager.getRepository(LeaveScheduledChangeEntity);
    const due = await repo.find({
      where: { ...WAITING, startsOn: LessThanOrEqual(today) },
      order: { startsOn: 'ASC', setAt: 'ASC' },
    });

    for (const row of due) {
      if ('fields' in row.payload) {
        const current = await currentVersion(manager);
        const rules = structuredClone(current.rules);
        for (const f of RULE_FIELDS) {
          const v = row.payload.fields[f.key];
          if (v !== undefined) f.set(rules, v);
        }
        await publishRules(
          manager,
          current,
          rules,
          row.payload.notes ?? current.notes,
          row.setById,
        );
      } else {
        await this.categories.apply(manager, row.setById, row.payload.code, row.payload.values);
      }
      await repo.update({ id: row.id }, { appliedAt: new Date() });
      await this.audit.record(
        {
          actorUserId: null,
          action: 'LEAVE_SCHEDULED_CHANGE_APPLIED',
          entityType: 'leave_scheduled_change',
          entityId: row.id,
          newValues: { text: row.text, startsOn: row.startsOn },
        },
        manager,
      );
    }
    return due.length;
  }
}
