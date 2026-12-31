import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { type Actor, canManageHolidays, leaveDays, yearOf } from '@repo/domain';
import type { Holiday, IsoDate, SaveHolidaysResponse } from '@repo/types';
import { DataSource, type EntityManager, In } from 'typeorm';

import { FORBIDDEN, NOT_FOUND } from '../../common/actor';
import { JOB_LOCK } from '../../common/jobs';
import { HolidayEntity, LeaveRequestEntity } from '../../database/entities';
import { AwardsService } from '../attendance/awards.service';
import { AuditService } from '../audit/audit.service';
import { invalid } from '../leave/leave-tx';
import { RolloverService } from '../leave/rollover.service';
import { WorldService } from '../leave/world.service';

const TAKEN = 'There is already a holiday on this date.';

/**
 * HR's holiday editor (screens.js:141-150, app.js:184-204) and what a change must redo.
 * Leave balances, leave scores and attendance are computed from the active holidays on every
 * read, so they follow by themselves. Only stored snapshots are redone here, by recomputing them
 * from scratch, which makes every run (and a retry) idempotent:
 *  - `leave_requests.requested_days` of submitted requests covering a changed date;
 *  - the ROLLOVER carry of a past year that had such a request (`RolloverService.recompute`);
 *  - the stored awards of a closed month containing a changed date.
 */
@Injectable()
export class HolidaysAdminService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly worlds: WorldService,
    private readonly rollover: RolloverService,
    private readonly awards: AwardsService,
    private readonly audit: AuditService,
  ) {}

  /** Adds the dates that have no holiday yet; dates that already have one are skipped. */
  async add(actor: Actor, input: Holiday[]): Promise<SaveHolidaysResponse> {
    this.assertHr(actor);
    // A date listed twice keeps its last name (app.js:196).
    const lines = [...new Map(input.map((l) => [l.date, l])).values()];
    const added = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(HolidayEntity);
      await this.lockHolidays(manager);
      const taken = new Set(
        (
          await repo.find({
            where: { isActive: true, holidayDate: In(lines.map((l) => l.date)) },
          })
        ).map((h) => h.holidayDate),
      );
      const fresh = lines.filter((l) => !taken.has(l.date));
      for (const l of fresh) {
        const row = await repo.save(
          repo.create({ holidayDate: l.date, name: l.name, createdById: actor.id }),
        );
        await this.audit.record(
          {
            actorUserId: actor.id,
            action: 'HOLIDAY_ADDED',
            entityType: 'holiday',
            entityId: row.id,
            newValues: { date: l.date, name: l.name },
          },
          manager,
        );
      }
      // All submitted dates, not only the new ones: resubmitting after a failure repairs.
      await this.redoLeave(
        manager,
        lines.map((l) => l.date),
      );
      return fresh.length;
    });
    await this.redoAwards(lines.map((l) => l.date));
    return { added, existing: lines.length - added };
  }

  /** Renames a holiday and/or moves it to another date. */
  async update(actor: Actor, date: IsoDate, next: Holiday): Promise<Holiday> {
    this.assertHr(actor);
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(HolidayEntity);
      await this.lockHolidays(manager);
      const row = await this.find(manager, date);
      if (
        next.date !== date &&
        (await repo.exists({ where: { isActive: true, holidayDate: next.date } }))
      )
        throw invalid({ date: TAKEN });
      await repo.update({ id: row.id }, { holidayDate: next.date, name: next.name });
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'HOLIDAY_UPDATED',
          entityType: 'holiday',
          entityId: row.id,
          oldValues: { date: row.holidayDate, name: row.name },
          newValues: { date: next.date, name: next.name },
        },
        manager,
      );
      await this.redoLeave(manager, [date, next.date]);
    });
    await this.redoAwards([date, next.date]);
    return next;
  }

  /** Deactivates the holiday; the row stays for history. */
  async remove(actor: Actor, date: IsoDate): Promise<void> {
    this.assertHr(actor);
    await this.dataSource.transaction(async (manager) => {
      await this.lockHolidays(manager);
      const row = await this.find(manager, date);
      await manager.getRepository(HolidayEntity).update({ id: row.id }, { isActive: false });
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'HOLIDAY_REMOVED',
          entityType: 'holiday',
          entityId: row.id,
          oldValues: { date: row.holidayDate, name: row.name },
        },
        manager,
      );
      await this.redoLeave(manager, [date]);
    });
    await this.redoAwards([date]);
  }

  private assertHr(actor: Actor): void {
    if (!canManageHolidays(actor)) throw new ForbiddenException(FORBIDDEN);
  }

  /** Serialises holiday edits, so two HR users cannot both add the same date. */
  private async lockHolidays(manager: EntityManager): Promise<void> {
    await manager.query('SELECT pg_advisory_xact_lock($1)', [JOB_LOCK.HOLIDAYS]);
  }

  private async find(manager: EntityManager, date: IsoDate): Promise<HolidayEntity> {
    const row = await manager
      .getRepository(HolidayEntity)
      .findOne({ where: { isActive: true, holidayDate: date } });
    if (!row) throw new NotFoundException(NOT_FOUND);
    return row;
  }

  /** Stored day counts and past-year carries of submitted requests covering `dates`. */
  private async redoLeave(manager: EntityManager, dates: IsoDate[]): Promise<void> {
    const sorted = [...dates].sort();
    const rows = await manager
      .getRepository(LeaveRequestEntity)
      .createQueryBuilder('r')
      .where('r.start_date <= :max AND r.end_date >= :min', {
        min: sorted[0],
        max: sorted[sorted.length - 1],
      })
      .andWhere("r.status <> 'DRAFT'")
      .getMany();
    const hit = rows.filter((r) => dates.some((d) => r.startDate <= d && r.endDate >= d));
    if (hit.length === 0) return;

    const world = await this.worlds.load(manager);
    const repo = manager.getRepository(LeaveRequestEntity);
    for (const r of hit) {
      const days = leaveDays(world, {
        type: r.leaveType,
        from: r.startDate,
        to: r.endDate,
        half: r.half,
      });
      if (days !== r.requestedDays) await repo.update({ id: r.id }, { requestedDays: days });
    }
    const thisYear = yearOf(world.today);
    const past = new Set(
      hit.filter((r) => r.leaveYear < thisYear).map((r) => `${r.userId}|${String(r.leaveYear)}`),
    );
    for (const key of past) {
      const [userId = '', year = ''] = key.split('|');
      await this.rollover.recompute(manager, userId, Number(year));
    }
  }

  /**
   * Stored awards of closed months containing `dates`. Runs after the holiday change commits,
   * because the day records read through the default connection.
   */
  private async redoAwards(dates: IsoDate[]): Promise<void> {
    for (const month of new Set(dates.map((d) => d.slice(0, 7)))) {
      await this.dataSource.transaction(async (manager) => {
        await manager.query('SELECT pg_advisory_xact_lock($1)', [JOB_LOCK.AWARD_CLOSE]);
        await this.awards.recomputeClosed(manager, month);
      });
    }
  }
}
