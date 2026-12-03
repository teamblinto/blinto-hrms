import { Injectable } from '@nestjs/common';
import { carryOf, yearOf } from '@repo/domain';
import type { EntityManager } from 'typeorm';

import { JOB_LOCK } from '../../common/jobs';
import { LeaveYearBalanceEntity } from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { isActiveUser, WorldService } from './world.service';

/** 2026 keeps the V1 opening figures (D5); the first carry-forward is 2026 → 2027. */
export const FIRST_ROLLOVER_YEAR = 2027;

/** Annual carry-forward (D4, SPEC §7.10): job body and the late-decision hook. */
@Injectable()
export class RolloverService {
  constructor(
    private readonly worlds: WorldService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Inserts the missing ANNUAL `ROLLOVER` rows for the current year. Eligible: active full-time
   * staff who were full time on Jan 1 and had joined by the end of last year. Idempotent.
   */
  async run(manager: EntityManager): Promise<number> {
    const world = await this.worlds.load(manager);
    const year = yearOf(world.today);
    if (year < FIRST_ROLLOVER_YEAR) return 0;

    const repo = manager.getRepository(LeaveYearBalanceEntity);
    const done = new Set(
      world.openings.filter((o) => o.year === year && o.type === 'ANNUAL').map((o) => o.userId),
    );
    const due = [...world.users.values()].filter(
      (u) =>
        isActiveUser(u) &&
        u.employmentType === 'FULL_TIME' &&
        u.employmentTypeSince <= `${String(year)}-01-01` &&
        u.joinedOn <= `${String(year - 1)}-12-31` &&
        !done.has(u.id),
    );
    if (!due.length) return 0;

    const rows = due.map((u) => ({
      userId: u.id,
      leaveYear: year,
      leaveType: 'ANNUAL' as const,
      entitledDays: null,
      openingUsedDays: 0,
      carriedDays: carryOf(world, u.id, year - 1),
      source: 'ROLLOVER' as const,
      computedAt: new Date(),
    }));
    const result = await repo.createQueryBuilder().insert().values(rows).orIgnore().execute();
    const inserted = (result.raw as unknown[]).length; // RETURNING rows: conflicts are skipped

    await this.audit.record(
      {
        actorUserId: null,
        action: 'LEAVE_ROLLOVER',
        entityType: 'leave_year_balance',
        newValues: {
          year,
          rows: rows.map((r) => ({ userId: r.userId, carriedDays: r.carriedDays })),
        },
      },
      manager,
    );
    return inserted;
  }

  /**
   * A request of an earlier year was decided after its year rolled over: recompute the next
   * year's carried days (SPEC §5.5 hook). Call inside the deciding transaction, after the update.
   */
  async recompute(manager: EntityManager, userId: string, leaveYear: number): Promise<void> {
    // The job's lock (ENGINEERING M2): wait for a running rollover to commit its rows, or keep
    // it out until this decision commits, so carried days never miss a late decision.
    await manager.query('SELECT pg_advisory_xact_lock($1)', [JOB_LOCK.LEAVE_ROLLOVER]);
    const repo = manager.getRepository(LeaveYearBalanceEntity);
    const row = await repo.findOne({
      where: { userId, leaveYear: leaveYear + 1, leaveType: 'ANNUAL', source: 'ROLLOVER' },
    });
    if (!row) return;

    const carried = carryOf(await this.worlds.load(manager), userId, leaveYear);
    if (carried === row.carriedDays) return;
    await repo.update({ id: row.id }, { carriedDays: carried, computedAt: new Date() });
    await this.audit.record(
      {
        actorUserId: null,
        action: 'LEAVE_ROLLOVER',
        entityType: 'leave_year_balance',
        entityId: row.id,
        oldValues: { carriedDays: row.carriedDays },
        newValues: { carriedDays: carried },
      },
      manager,
    );
  }
}
