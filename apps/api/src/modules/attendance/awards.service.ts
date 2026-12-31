import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { addDays, awardState, officeTimeOn, onTimeBy, workingDays } from '@repo/domain';
import type { AwardName, AwardState, IsoDate, MonthKey } from '@repo/types';
import { Between, type EntityManager, In, Repository } from 'typeorm';

import {
  AttendanceCorrectionEntity,
  MonthlyAwardEntity,
  UserEntity,
} from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { HolidaysService } from '../core/holidays.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { DayRecordsService, type PersonDays } from './day-records.service';

/** First and last calendar day of a month. */
export function monthBounds(month: MonthKey): { first: IsoDate; last: IsoDate } {
  const [y = 1970, m = 1] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);

  return { first: `${month}-01`, last };
}

export const previousMonth = (month: MonthKey): MonthKey => addDays(`${month}-01`, -1).slice(0, 7);

/** Live and stored monthly awards (SPEC §7.6.4) and the month-close job body (§5.5). */
@Injectable()
export class AwardsService {
  constructor(
    @InjectRepository(MonthlyAwardEntity)
    private readonly awards: Repository<MonthlyAwardEntity>,
    @InjectRepository(AttendanceCorrectionEntity)
    private readonly corrections: Repository<AttendanceCorrectionEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    private readonly settings: OrganizationSettingsService,
    private readonly holidays: HolidaysService,
    private readonly dayRecords: DayRecordsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * The award card state for `month`, from a load that covers every working day of it
   * (`person.records`).
   */
  async state(
    person: PersonDays,
    month: MonthKey,
    versions: Parameters<typeof officeTimeOn>[0],
  ): Promise<AwardState> {
    const today = await this.settings.today();
    const { last } = monthBounds(month);
    const current = month === today.slice(0, 7);
    const limit = officeTimeOn(versions, current ? today : last).monthlyLateLimit;
    const core = awardState({
      days: person.records,
      today,
      limit,
      canCorrect: (d) => person.canCorrect(d),
    });
    const [stored, lastMonth] = await Promise.all([
      this.stored(person.user.id, month),
      this.awardOf(person.user, previousMonth(month)),
    ]);
    const now = officeTimeOn(versions, today);

    return {
      ...core,
      award: stored?.award ?? core.award,
      limit,
      closed: stored !== null,
      lastMonth,
      onTimeBy: onTimeBy(now),
      latestBy: now.latestArrival,
    };
  }

  /** Stored result of a month, else computed live over all its working days. */
  async awardOf(user: UserEntity, month: MonthKey): Promise<AwardName> {
    const stored = await this.stored(user.id, month);

    if (stored) return stored.award;

    const { first, last } = monthBounds(month);
    const { person, versions, today } = await this.dayRecords.loadOne(user, first, last, null);

    return awardState({
      days: person.records,
      today,
      limit: officeTimeOn(versions, last).monthlyLateLimit,
    }).award;
  }

  stored(userId: string, month: MonthKey): Promise<MonthlyAwardEntity | null> {
    return this.awards.findOne({ where: { userId, month } });
  }

  /**
   * Recomputes the stored awards of a closed month from today's data, e.g. after a public holiday
   * in it was added or removed. Rows that already match are left alone, so it is idempotent.
   * Reads through the default connection: call it after the change has committed.
   */
  async recomputeClosed(manager: EntityManager, month: MonthKey): Promise<number> {
    const repo = manager.getRepository(MonthlyAwardEntity);
    const stored = await repo.find({ where: { month } });
    if (stored.length === 0) return 0;

    const { first, last } = monthBounds(month);
    const people = await manager.getRepository(UserEntity).find({
      where: { id: In(stored.map((row) => row.userId)) },
      relations: { department: true },
    });
    const load = await this.dayRecords.load(people, first, last, null);
    const changes: { userId: string; award: [AwardName, AwardName] }[] = [];

    for (const row of stored) {
      const p = load.people.get(row.userId);
      if (!p) continue;
      const s = awardState({ days: p.records, today: load.today, limit: row.lateLimit });
      const next = {
        award: s.award,
        lateCount: s.late,
        workingDays: p.records.filter((r) => r.result !== 'NOT_EMPLOYED').length,
        daysAttended: s.done,
      };
      if (
        next.award === row.award &&
        next.lateCount === row.lateCount &&
        next.workingDays === row.workingDays &&
        next.daysAttended === row.daysAttended
      )
        continue;
      await repo.update({ id: row.id }, next);
      changes.push({ userId: row.userId, award: [row.award, next.award] });
    }

    if (changes.length > 0) {
      await this.audit.record(
        {
          actorUserId: null,
          action: 'AWARDS_RECOMPUTED',
          entityType: 'monthly_awards',
          newValues: { month, changes },
        },
        manager,
      );
    }
    return changes.length;
  }

  /**
   * Closes the previous month when it is due: from the 3rd working day of this month if no
   * correction dated in it is pending, otherwise from the 10th. Idempotent (ON CONFLICT DO
   * NOTHING). Returns the month closed and rows inserted, or null when not due.
   */
  async closePreviousMonth(
    manager: EntityManager,
  ): Promise<{ month: MonthKey; inserted: number } | null> {
    const today = await this.settings.today();
    const month = previousMonth(today.slice(0, 7));
    const { first, last } = monthBounds(month);
    const thisMonth = monthBounds(today.slice(0, 7));
    const third = (await this.holidays.workingDays(thisMonth.first, thisMonth.last))[2];
    const pending = await manager.getRepository(AttendanceCorrectionEntity).count({
      where: { status: 'PENDING', attendanceDate: Between(first, last) },
    });
    const due =
      Number(today.slice(8)) >= 10 || (third !== undefined && today >= third && pending === 0);

    if (!due) return null;

    // SPEC §5.5 "active staff at any day of M": also members offboarded since M began (L10).
    const people = await this.users
      .createQueryBuilder('u')
      .leftJoinAndSelect('u.department', 'department')
      .where("u.isSystemAccount = false AND u.role <> 'OWNER' AND u.joinedOn <= :last", { last })
      .andWhere(
        `(u.status = 'ACTIVE' OR (u.status = 'SUSPENDED' AND EXISTS (
           SELECT 1 FROM audit_logs a
            WHERE a.entity_type = 'user' AND a.entity_id = u.id
              AND a.action IN ('MEMBER_SUSPENDED_BY_SCRIPT', 'MEMBER_OFFBOARDED')
              AND a.created_at >= (CAST(:first AS date)::timestamp AT TIME ZONE :tz))))`,
        { first, tz: await this.settings.timezone() },
      )
      .getMany();
    const load = await this.dayRecords.load(people, first, last, null);
    const limit = officeTimeOn(load.versions, last).monthlyLateLimit;
    const closedAt = new Date();
    const rows = [...load.people.values()].map((p) => {
      const s = awardState({ days: p.records, today, limit });

      return {
        userId: p.user.id,
        month,
        award: s.award,
        lateCount: s.late,
        lateLimit: limit,
        workingDays: p.records.filter((r) => r.result !== 'NOT_EMPLOYED').length,
        daysAttended: s.done,
        closedAt,
      };
    });

    if (rows.length === 0) return { month, inserted: 0 };

    const result = await manager
      .createQueryBuilder()
      .insert()
      .into(MonthlyAwardEntity)
      .values(rows)
      .orIgnore()
      .returning(['id'])
      .execute();
    const inserted = (result.raw as unknown[]).length;

    if (inserted > 0) {
      await this.audit.record(
        {
          actorUserId: null,
          action: 'AWARDS_CLOSED',
          entityType: 'monthly_awards',
          newValues: {
            month,
            inserted,
            workingDays: workingDays(first, last, load.holidays).length,
          },
        },
        manager,
      );
    }

    return { month, inserted };
  }
}
