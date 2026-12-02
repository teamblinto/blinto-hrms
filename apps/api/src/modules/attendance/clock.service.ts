import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { type Actor, isLate, officeTimeOn } from '@repo/domain';
import type { TodayStatus } from '@repo/types';
import { DataSource } from 'typeorm';

import { FORBIDDEN, NOT_FOUND } from '../../common/actor';
import { lockPerson } from '../../common/locks';
import { AttendanceRecordEntity, type UserEntity } from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { ApprovedLeaveReader } from '../core/approved-leave.reader';
import { DirectoryService } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { DayRecordsService, toSummary } from './day-records.service';

/** Clock in / out on server time, one pair per business day (SPEC §7.3). */
@Injectable()
export class ClockService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: OrganizationSettingsService,
    private readonly directory: DirectoryService,
    private readonly approvedLeave: ApprovedLeaveReader,
    private readonly dayRecords: DayRecordsService,
    private readonly audit: AuditService,
  ) {}

  async today(actor: Actor): Promise<TodayStatus> {
    return this.todayOf(await this.self(actor), actor);
  }

  async clockIn(actor: Actor): Promise<TodayStatus> {
    // L4: a system account is a login, not a person; it has no attendance (as canApplyLeave).
    if (actor.isSystemAccount) throw new ForbiddenException(FORBIDDEN);
    const user = await this.self(actor);
    const today = await this.settings.today();

    // L11: the leave check, the insert and the audit row commit together, under the person lock
    // that leave decisions take, so a full-day approval cannot slip in between.
    await this.dataSource.transaction(async (manager) => {
      await lockPerson(manager, user.id);
      const leave = await this.approvedLeave.approvedLeaveBetween(today, today, manager);

      if (leave.some((l) => l.userId === user.id && l.half === null)) {
        throw new ConflictException({ code: 'ON_LEAVE_TODAY', message: 'You are on leave today.' });
      }

      const now = new Date();
      // Inserts the day, or fills a row that has no clock-in yet; never overwrites one.
      const rows = await manager.query<{ id: string }[]>(
        `INSERT INTO attendance_records (user_id, attendance_date, first_clock_in_at, clock_in_source)
         VALUES ($1, $2, $3, 'WEB')
         ON CONFLICT (user_id, attendance_date) DO UPDATE
           SET first_clock_in_at = EXCLUDED.first_clock_in_at, clock_in_source = 'WEB', updated_at = now()
           WHERE attendance_records.first_clock_in_at IS NULL
         RETURNING id`,
        [user.id, today, now],
      );

      if (rows.length === 0) {
        throw new ConflictException({
          code: 'ALREADY_CLOCKED_IN',
          message: 'You have already clocked in today.',
        });
      }

      await this.audit.record(
        {
          actorUserId: user.id,
          action: 'CLOCKED_IN',
          entityType: 'attendance_record',
          entityId: rows[0]?.id ?? null,
          newValues: { date: today, clockInAt: now.toISOString() },
        },
        manager,
      );
    });

    return this.todayOf(user, actor);
  }

  async clockOut(actor: Actor): Promise<TodayStatus> {
    const user = await this.self(actor);
    const today = await this.settings.today();
    const now = new Date();
    const result = await this.dataSource
      .createQueryBuilder()
      .update(AttendanceRecordEntity)
      .set({ clockOutAt: now, clockOutSource: 'WEB' })
      .where(
        'user_id = :userId AND attendance_date = :today AND first_clock_in_at IS NOT NULL AND last_clock_out_at IS NULL',
        { userId: user.id, today },
      )
      .returning(['id'])
      .execute();
    const id = (result.raw as { id: string }[])[0]?.id;

    if (!id) {
      const row = await this.dataSource
        .getRepository(AttendanceRecordEntity)
        .findOne({ where: { userId: user.id, attendanceDate: today } });

      throw row?.clockInAt
        ? new ConflictException({
            code: 'ALREADY_CLOCKED_OUT',
            message: 'You have already clocked out today.',
          })
        : new ConflictException({
            code: 'NOT_CLOCKED_IN',
            message: 'You have not clocked in today.',
          });
    }

    await this.audit.record({
      actorUserId: user.id,
      action: 'CLOCKED_OUT',
      entityType: 'attendance_record',
      entityId: id,
      newValues: { date: today, clockOutAt: now.toISOString() },
    });

    return this.todayOf(user, actor);
  }

  /** TodayStatus for a person; flags are for `actor` (null = no flags). */
  async todayOf(user: UserEntity, actor: Actor | null): Promise<TodayStatus> {
    const today = await this.settings.today();
    const { person, versions } = await this.dayRecords.loadOne(user, today, today, actor, {
      includeTo: true,
    });
    const day = person.days.find((d) => d.date === today);

    if (!day) throw new Error('Today was not loaded.');

    const raw = person.raw.get(today);
    const correction = person.corrections.get(today);

    return {
      day,
      officeTime: officeTimeOn(versions, today),
      lateCountThisMonth: person.records.filter((r) => r.working && isLate(r.status)).length,
      canClockIn: !raw?.clockInAt && day.status !== 'leave' && !user.isSystemAccount,
      canClockOut: Boolean(raw?.clockInAt) && !raw?.clockOutAt,
      correctionToday: correction ? toSummary(correction) : null,
    };
  }

  private async self(actor: Actor): Promise<UserEntity> {
    const user = (await this.directory.usersById([actor.id])).get(actor.id);

    if (!user) throw new NotFoundException(NOT_FOUND);

    return user;
  }
}
