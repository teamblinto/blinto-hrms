import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type Actor, addDays, canSeeLeaveDetailsOnCalendar, daysBetween } from '@repo/domain';
import {
  type CalendarLeaveEntry,
  type CalendarMonth,
  type Holiday,
  type IsoDate,
  type MonthKey,
  type PersonRef,
  type UpcomingItem,
  UNPAID_LEAVE_NAME,
} from '@repo/types';
import { LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';

import { HolidayEntity, LeaveCategoryEntity, LeaveRequestEntity } from '../../database/entities';
import { HolidaysService } from '../core/holidays.service';
import { DirectoryService, personRef } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { EventsService } from './events.service';

const MAX_HOLIDAY_RANGE_DAYS = 731;
const UPCOMING_COUNT = 4;

export const lastDayOf = (month: MonthKey): IsoDate => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

/** HR-family and the owner of the leave see the type; everyone else sees "On leave" (§7.17). */
export function toLeaveEntry(
  actor: Actor,
  row: Pick<LeaveRequestEntity, 'id' | 'userId' | 'leaveType' | 'startDate' | 'endDate' | 'half'>,
  person: PersonRef,
  categories: ReadonlyMap<string, Pick<LeaveCategoryEntity, 'name' | 'count'>>,
): CalendarLeaveEntry {
  const full = canSeeLeaveDetailsOnCalendar(actor, row.userId);
  return {
    id: row.id,
    person,
    type: full ? row.leaveType : null,
    typeName: full ? (categories.get(row.leaveType)?.name ?? UNPAID_LEAVE_NAME) : null,
    // Shown on weekends only when the type is shown too: it would give maternity leave away.
    everyDay: full && categories.get(row.leaveType)?.count === 'ALL',
    from: row.startDate,
    to: row.endDate,
    half: full ? row.half : null,
  };
}

@Injectable()
export class CalendarService {
  constructor(
    @InjectRepository(LeaveRequestEntity) private readonly requests: Repository<LeaveRequestEntity>,
    @InjectRepository(HolidayEntity) private readonly holidayRows: Repository<HolidayEntity>,
    private readonly holidays: HolidaysService,
    private readonly directory: DirectoryService,
    private readonly events: EventsService,
    private readonly settings: OrganizationSettingsService,
  ) {}

  async month(actor: Actor, month?: MonthKey): Promise<CalendarMonth> {
    const key = month ?? (await this.settings.today()).slice(0, 7);
    const from = `${key}-01`;
    const to = lastDayOf(key);

    const [holidays, events, leave] = await Promise.all([
      this.holidays.holidaysBetween(from, to),
      this.events.overlapping(actor, from, to),
      this.approvedLeave(actor, from, to),
    ]);

    return { month: key, holidays, events, leave };
  }

  /** Approved leave of active staff overlapping [from, to]. */
  private async approvedLeave(
    actor: Actor,
    from: IsoDate,
    to: IsoDate,
  ): Promise<CalendarLeaveEntry[]> {
    const rows = await this.requests.find({
      where: { status: 'APPROVED', startDate: LessThanOrEqual(to), endDate: MoreThanOrEqual(from) },
    });
    const users = await this.directory.usersById(rows.map((row) => row.userId));
    const categories = new Map(
      (await this.requests.manager.getRepository(LeaveCategoryEntity).find()).map((c) => [
        c.code,
        c,
      ]),
    );

    return rows
      .flatMap((row) => {
        const user = users.get(row.userId);
        return user?.status === 'ACTIVE' && !user.isSystemAccount
          ? [toLeaveEntry(actor, row, personRef(user), categories)]
          : [];
      })
      .sort(
        (a, b) =>
          a.from.localeCompare(b.from) || a.person.fullName.localeCompare(b.person.fullName),
      );
  }

  /** "Coming up" (attendance.js:29-32): next 4 of events ending ≥ today and holidays ≥ today. */
  async upcoming(actor: Actor): Promise<UpcomingItem[]> {
    const today = await this.settings.today();
    const [events, holidays] = await Promise.all([
      this.events.overlapping(actor, today, '9999-12-31'),
      this.holidayRows.find({
        where: { isActive: true, holidayDate: MoreThanOrEqual(today) },
        order: { holidayDate: 'ASC' },
        take: UPCOMING_COUNT,
      }),
    ]);

    return [
      ...events.map((e) => ({
        date: e.startDate > today ? e.startDate : today,
        title: e.title,
        sub: e.timeText,
        eventId: e.id,
      })),
      ...holidays.map((h) => ({
        date: h.holidayDate,
        title: h.name,
        sub: 'Public holiday',
        eventId: null,
      })),
    ]
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, UPCOMING_COUNT);
  }

  /** Holidays for date pickers and day-count previews; the range is at most 731 days. */
  holidaysBetween(from: IsoDate, to: IsoDate): Promise<Holiday[]> {
    if (to < from || daysBetween(from, to) > MAX_HOLIDAY_RANGE_DAYS) {
      const message = `Choose a range of at most ${String(MAX_HOLIDAY_RANGE_DAYS)} days.`;
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message,
        details: { to: [message] },
      });
    }

    return this.holidays.holidaysBetween(from, to);
  }

  /** Visible events starting in [today, today + 4] (notification `ev:` items). */
  async eventsStartingSoon(actor: Actor, today: IsoDate) {
    const soon = addDays(today, 4);
    return (await this.events.overlapping(actor, today, soon)).filter(
      (e) => e.startDate >= today && e.startDate <= soon,
    );
  }
}
