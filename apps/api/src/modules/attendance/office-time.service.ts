import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type Actor,
  canEditOfficeTime,
  canManage,
  officeTimeBase,
  officeTimeDiff,
  officeTimeOn,
  officeTimeUnchanged,
  upcomingOfficeTime,
  validateOfficeTime,
} from '@repo/domain';
import type { IsoDate, OfficeTime, OfficeTimeView, SaveOfficeTimeRequest } from '@repo/types';
import { DataSource, In, IsNull, MoreThan, MoreThanOrEqual, Not, Repository } from 'typeorm';

import { FORBIDDEN } from '../../common/actor';
import { JOB_LOCK } from '../../common/jobs';
import { businessDate } from '../../common/time/business-date';
import { OfficeTimeChangeEntity, OfficeTimeVersionEntity } from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { DirectoryService, fullNameOf } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';

export const toOfficeTime = (v: OfficeTimeVersionEntity): OfficeTime => ({
  effectiveFrom: v.effectiveFrom,
  start: v.startMinute,
  end: v.endMinute,
  breakStart: v.breakStartMinute,
  breakEnd: v.breakEndMinute,
  graceMinutes: v.graceMinutes,
  latestArrival: v.latestArrivalMinute,
  monthlyLateLimit: v.monthlyLateLimit,
});

const DAY_MS = 86_400_000;

/** Effective-dated office time, the one pending change and the change log (SPEC §7.2). */
@Injectable()
export class OfficeTimeService {
  constructor(
    @InjectRepository(OfficeTimeVersionEntity)
    private readonly versionsRepo: Repository<OfficeTimeVersionEntity>,
    @InjectRepository(OfficeTimeChangeEntity)
    private readonly changesRepo: Repository<OfficeTimeChangeEntity>,
    private readonly dataSource: DataSource,
    private readonly settings: OrganizationSettingsService,
    private readonly directory: DirectoryService,
    private readonly audit: AuditService,
  ) {}

  /** Every version (a handful of rows), oldest first. */
  async versions(): Promise<OfficeTime[]> {
    const rows = await this.versionsRepo.find({ order: { effectiveFrom: 'ASC' } });

    return rows.map(toOfficeTime);
  }

  async officeTimeOn(date: IsoDate): Promise<OfficeTime> {
    return officeTimeOn(await this.versions(), date);
  }

  async view(actor: Actor): Promise<OfficeTimeView> {
    const [versions, today] = await Promise.all([this.versions(), this.settings.today()]);
    const current = officeTimeOn(versions, today);
    const upcoming = upcomingOfficeTime(versions, today);

    if (!canManage(actor)) {
      return { current, upcoming, changes: [] };
    }

    const rows = await this.changesRepo.find({ order: { changedAt: 'DESC' } });
    const names = await this.directory.usersById(
      rows.flatMap((row) => (row.changedById ? [row.changedById] : [])),
    );

    return {
      current,
      upcoming,
      changes: rows.map((row) => {
        const by = row.changedById ? names.get(row.changedById) : undefined;

        return {
          id: row.id,
          setting: row.setting,
          before: row.beforeText,
          after: row.afterText,
          startsOn: row.startsOn,
          changedByName: by ? fullNameOf(by) : 'System',
        };
      }),
    };
  }

  /** Save in one transaction under `JOB_LOCK.OFFICE_TIME` (time.js:44-66). */
  async save(actor: Actor, input: SaveOfficeTimeRequest): Promise<OfficeTimeView> {
    if (!canEditOfficeTime(actor)) throw new ForbiddenException(FORBIDDEN);

    const today = await this.settings.today();
    const draft = {
      start: input.start,
      end: input.end,
      graceMinutes: input.graceMinutes,
      latestArrival: input.latestArrival,
      monthlyLateLimit: input.monthlyLateLimit,
    };
    const error = validateOfficeTime({ ...draft, startsOn: input.startsOn }, today);

    if (error) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: error.message,
        details: { [error.field]: [error.message] },
      });
    }

    await this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock($1)', [JOB_LOCK.OFFICE_TIME]);
      const rows = await manager.find(OfficeTimeVersionEntity, { order: { effectiveFrom: 'ASC' } });
      const all = rows.map(toOfficeTime);
      const current = officeTimeOn(all, today);
      const upcoming = upcomingOfficeTime(all, today);
      const base = officeTimeBase(current, upcoming, input.startsOn, today);
      const diff = officeTimeDiff(base, draft);

      if (officeTimeUnchanged(diff, input.startsOn, upcoming, today)) {
        throw new BadRequestException({ code: 'NOTHING_CHANGED', message: 'Nothing has changed' });
      }

      const replaced = rows
        .filter((r) => r.effectiveFrom > today || r.effectiveFrom === input.startsOn)
        .map((r) => r.id);
      // Their log lines stay in "Changes"; only "Remove change" drops them (time.js:62-64).
      const kept = replaced.length
        ? await manager.find(OfficeTimeChangeEntity, { where: { versionId: In(replaced) } })
        : [];
      if (replaced.length) await manager.delete(OfficeTimeVersionEntity, replaced);

      const version = await manager.save(
        manager.create(OfficeTimeVersionEntity, {
          effectiveFrom: input.startsOn,
          startMinute: draft.start,
          endMinute: draft.end,
          breakStartMinute: current.breakStart,
          breakEndMinute: current.breakEnd,
          graceMinutes: draft.graceMinutes,
          latestArrivalMinute: draft.latestArrival,
          monthlyLateLimit: draft.monthlyLateLimit,
          createdById: actor.id,
        }),
      );

      if (kept.length) {
        await manager.insert(
          OfficeTimeChangeEntity,
          kept.map((line) => ({ ...line, versionId: version.id })),
        );
      }

      await manager.save(
        diff.map((line) =>
          manager.create(OfficeTimeChangeEntity, {
            versionId: version.id,
            setting: line.setting,
            beforeText: line.before,
            afterText: line.after,
            startsOn: input.startsOn,
            changedById: actor.id,
          }),
        ),
      );

      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'OFFICE_TIME_SAVED',
          entityType: 'office_time_version',
          entityId: version.id,
          oldValues: { ...base },
          newValues: { ...draft, startsOn: input.startsOn, changes: diff },
        },
        manager,
      );
    });

    return this.view(actor);
  }

  /** "Remove change": deletes the pending version; its log lines cascade (app.js:92). */
  async removeUpcoming(actor: Actor): Promise<OfficeTimeView> {
    if (!canEditOfficeTime(actor)) throw new ForbiddenException(FORBIDDEN);

    const today = await this.settings.today();

    await this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock($1)', [JOB_LOCK.OFFICE_TIME]);
      const pending = await manager.find(OfficeTimeVersionEntity, {
        where: { effectiveFrom: MoreThan(today) },
      });

      if (pending.length === 0) return;

      await manager.delete(
        OfficeTimeVersionEntity,
        pending.map((v) => v.id),
      );
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'OFFICE_TIME_CHANGE_REMOVED',
          entityType: 'office_time_version',
          entityId: pending[0]?.id ?? null,
          oldValues: { removed: pending.map(toOfficeTime) },
        },
        manager,
      );
    });

    return this.view(actor);
  }

  /** The newest version someone saved within `sinceDays` (SPEC §5.2; migrated rows excluded). */
  async latestChange(
    sinceDays: number,
  ): Promise<{ changeId: string; version: OfficeTime; startsOn: IsoDate; on: IsoDate } | null> {
    const row = await this.versionsRepo.findOne({
      where: {
        createdById: Not(IsNull()),
        createdAt: MoreThanOrEqual(new Date(Date.now() - sinceDays * DAY_MS)),
      },
      order: { createdAt: 'DESC' },
    });

    if (!row) return null;

    return {
      changeId: row.id,
      version: toOfficeTime(row),
      startsOn: row.effectiveFrom,
      on: businessDate(await this.settings.timezone(), row.createdAt),
    };
  }
}
