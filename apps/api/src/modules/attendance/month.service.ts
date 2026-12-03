import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type Actor,
  canViewPersonRecords,
  hasAward,
  hasCorrections,
  leaveDaysIn,
  monthKpis,
  officeTimeOn,
} from '@repo/domain';
import type { AttendanceMonth, MonthKey } from '@repo/types';
import { Repository } from 'typeorm';

import { NOT_FOUND } from '../../common/actor';
import { AttendanceCorrectionEntity } from '../../database/entities';
import { DirectoryService, personRef, subjectOf } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { AwardsService, monthBounds } from './awards.service';
import { DayRecordsService } from './day-records.service';

/** One person's month: days, KPIs and award (attendance.js:33-61, SPEC §7.6). */
@Injectable()
export class MonthService {
  constructor(
    @InjectRepository(AttendanceCorrectionEntity)
    private readonly corrections: Repository<AttendanceCorrectionEntity>,
    private readonly settings: OrganizationSettingsService,
    private readonly directory: DirectoryService,
    private readonly dayRecords: DayRecordsService,
    private readonly awards: AwardsService,
  ) {}

  async month(actor: Actor, userId: string, requested?: MonthKey): Promise<AttendanceMonth> {
    const id = userId === 'me' ? actor.id : userId;
    const user =
      id === actor.id
        ? (await this.directory.usersById([id])).get(id)
        : await this.directory.findActive(id);

    if (!user || !canViewPersonRecords(actor, subjectOf(user))) {
      throw new NotFoundException(NOT_FOUND);
    }

    const today = await this.settings.today();
    // Picker range: the joining month to this month (attendance.js:39-45).
    const firstMonth = (user.joinedOn < today ? user.joinedOn : today).slice(0, 7);
    const lastMonth = today.slice(0, 7);
    const wanted = requested ?? lastMonth;
    const month = wanted > lastMonth ? lastMonth : wanted < firstMonth ? firstMonth : wanted;
    const { first, last } = monthBounds(month);
    const start = month === firstMonth && user.joinedOn > first ? user.joinedOn : first;
    const end = month === lastMonth ? today : last;
    const { person, versions, holidays } = await this.dayRecords.loadOne(user, first, last, actor);
    const inRange = person.records.filter((r) => r.date >= start && r.date <= end);
    const waiting = hasCorrections(user)
      ? await this.corrections.count({ where: { userId: user.id, status: 'PENDING' } })
      : null;

    return {
      person: personRef(user),
      month,
      firstMonth,
      lastMonth,
      start,
      end,
      days: person.days.filter((d) => d.date >= start && d.date <= end),
      kpis: {
        ...monthKpis(inRange, today),
        limit: officeTimeOn(versions, end < today ? end : today).monthlyLateLimit,
        correctionsWaiting: waiting,
        leaveDays: leaveDaysIn(person.leaves, start, end, holidays),
      },
      award: hasAward(user) ? await this.awards.state(person, month, versions) : null,
    };
  }
}
