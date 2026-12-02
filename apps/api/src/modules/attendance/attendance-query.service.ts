import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Actor } from '@repo/domain';
import type {
  AttendanceDay,
  CorrectionRow,
  IsoDate,
  Minutes,
  OfficeTime,
  PersonRef,
} from '@repo/types';
import { In, MoreThanOrEqual, Repository } from 'typeorm';

import { NOT_FOUND } from '../../common/actor';
import { businessDate } from '../../common/time/business-date';
import { AttendanceCorrectionEntity, AttendanceRecordEntity } from '../../database/entities';
import { DirectoryService, personRef } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { ClockService } from './clock.service';
import { CorrectionsService } from './corrections.service';
import { OfficeTimeService } from './office-time.service';

const DAY_MS = 86_400_000;

/**
 * Attendance reads for other modules (SPEC §5.2): notifications, nav counts, dashboards and the
 * leave request profile chip. Nav count `teamattendance` = `correctionsReviewableBy(actor).length`
 * for canManage actors (§7.14).
 */
@Injectable()
export class AttendanceQueryService {
  constructor(
    @InjectRepository(AttendanceRecordEntity)
    private readonly records: Repository<AttendanceRecordEntity>,
    @InjectRepository(AttendanceCorrectionEntity)
    private readonly corrections: Repository<AttendanceCorrectionEntity>,
    private readonly settings: OrganizationSettingsService,
    private readonly directory: DirectoryService,
    private readonly clock: ClockService,
    private readonly correctionsService: CorrectionsService,
    private readonly officeTime: OfficeTimeService,
  ) {}

  /** Today's day record of an active person, without permission flags. */
  async todayFor(userId: string): Promise<AttendanceDay> {
    const user = await this.directory.findActive(userId);

    if (!user) throw new NotFoundException(NOT_FOUND);

    return (await this.clock.todayOf(user, null)).day;
  }

  /** Clock-in/out minutes today for every active staff member (no times reach the wire here). */
  async clockEventsToday(): Promise<
    { person: PersonRef; inAt: Minutes | null; outAt: Minutes | null }[]
  > {
    const today = await this.settings.today();
    const staff = await this.directory.activeStaff(today);
    const rows = staff.length
      ? await this.records.find({
          where: { userId: In(staff.map((u) => u.id)), attendanceDate: today },
        })
      : [];
    const byUser = new Map(rows.map((r) => [r.userId, r]));

    return Promise.all(
      staff.map(async (u) => {
        const r = byUser.get(u.id);

        return {
          person: personRef(u),
          inAt: r?.clockInAt ? await this.settings.minutesOf(r.clockInAt) : null,
          outAt: r?.clockOutAt ? await this.settings.minutesOf(r.clockOutAt) : null,
        };
      }),
    );
  }

  /** PENDING corrections of active staff that `actor` can decide. */
  correctionsReviewableBy(actor: Actor): Promise<CorrectionRow[]> {
    return this.correctionsService.reviewableBy(actor);
  }

  /** The person's corrections decided within `sinceDays`. */
  async myDecidedCorrections(
    userId: string,
    sinceDays: number,
  ): Promise<{ id: string; date: IsoDate; status: 'APPROVED' | 'REJECTED'; appliedOn: IsoDate }[]> {
    const tz = await this.settings.timezone();
    const rows = await this.corrections.find({
      where: {
        userId,
        status: In(['APPROVED', 'REJECTED']),
        decidedAt: MoreThanOrEqual(new Date(Date.now() - sinceDays * DAY_MS)),
      },
      order: { decidedAt: 'DESC' },
    });

    return rows.map((c) => ({
      id: c.id,
      date: c.attendanceDate,
      status: c.status as 'APPROVED' | 'REJECTED',
      appliedOn: businessDate(tz, c.createdAt),
    }));
  }

  latestOfficeTimeChange(
    sinceDays: number,
  ): Promise<{ changeId: string; version: OfficeTime; startsOn: IsoDate; on: IsoDate } | null> {
    return this.officeTime.latestChange(sinceDays);
  }

  officeTimeOn(date: IsoDate): Promise<OfficeTime> {
    return this.officeTime.officeTimeOn(date);
  }
}
