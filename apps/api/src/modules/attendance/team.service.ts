import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import {
  type Actor,
  canManage,
  canSeeTeamAttendance,
  isLate,
  isOff,
  lateFollowUp,
  monthDays,
  officeTimeOn,
  whereabouts,
} from '@repo/domain';
import type { ClockRow, IsoDate, LateFollowUp, RosterResponse, WhereaboutsRow } from '@repo/types';

import { FORBIDDEN } from '../../common/actor';
import type { UserEntity } from '../../database/entities';
import { DirectoryService, fullNameOf, personRef } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { DayRecordsService } from './day-records.service';

/** Team attendance and the dashboard workforce cards (attendance.js:72-126, home.js:12-17). */
@Injectable()
export class TeamService {
  constructor(
    private readonly settings: OrganizationSettingsService,
    private readonly directory: DirectoryService,
    private readonly dayRecords: DayRecordsService,
  ) {}

  /** canManage → all active staff on `date`; a lead → their department, without themselves. */
  async scope(actor: Actor, date: IsoDate): Promise<UserEntity[]> {
    const staff = await this.directory.activeStaff(date);

    return canManage(actor)
      ? staff
      : staff.filter((u) => u.departmentId === actor.leadsDepartmentId && u.id !== actor.id);
  }

  async roster(
    actor: Actor,
    query: { date?: IsoDate; departmentId?: string; userId?: string },
  ): Promise<RosterResponse> {
    if (!canSeeTeamAttendance(actor)) throw new ForbiddenException(FORBIDDEN);

    const today = await this.settings.today();
    const date = query.date ?? today;

    if (date > today) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Choose today or an earlier date.',
        details: { date: ['Choose today or an earlier date.'] },
      });
    }

    const manage = canManage(actor);
    const pool = await this.scope(actor, date);
    const load = await this.dayRecords.load(pool, date, date, actor, { includeTo: true });
    const dayOf = (u: UserEntity) => load.people.get(u.id)?.days.find((d) => d.date === date);
    const kpis = { clockedIn: 0, total: pool.length, late: 0, onLeave: 0, notClockedIn: 0 };

    for (const u of pool) {
      const s = dayOf(u)?.status;

      if (s === 'leave') kpis.onLeave += 1;
      else if (s === 'none') kpis.notClockedIn += 1;
      else if (s) {
        kpis.clockedIn += 1;
        if (isLate(s)) kpis.late += 1;
      }
    }

    // Filters only for canManage; an employee outside the department filter is dropped (attendance.js:114).
    const inDept =
      manage && query.departmentId
        ? pool.filter((u) => u.departmentId === query.departmentId)
        : pool;
    const userId =
      manage && query.userId && inDept.some((u) => u.id === query.userId) ? query.userId : null;
    const list = manage ? inDept.filter((u) => !userId || u.id === userId) : pool;
    const days = monthDays(today, load.holidays);
    const working = !isOff(date, load.holidays);

    return {
      date,
      previousWorkingDay: days.filter((d) => d < date).at(-1) ?? null,
      nextWorkingDay: days.find((d) => d > date) ?? null,
      isWorkingDay: working,
      kpis,
      rows: working
        ? list.flatMap((u) => {
            const day = dayOf(u);

            return day ? [{ person: personRef(u), day }] : [];
          })
        : [],
      poolSize: pool.length,
    };
  }

  /** Workforce Status: staff except me, my department first, then in office, then name. */
  async workforce(actor: Actor): Promise<WhereaboutsRow[]> {
    const today = await this.settings.today();
    const staff = (await this.directory.activeStaff(today)).filter((u) => u.id !== actor.id);
    const load = await this.dayRecords.load(staff, today, today, null, { includeTo: true });
    const rows = staff.map((u) => {
      const day = load.people.get(u.id)?.days.find((d) => d.date === today);

      return { user: u, where: day ? whereabouts(day) : ('NOT_IN_YET' as const) };
    });
    const mine = (u: UserEntity): number =>
      u.departmentId !== null && u.departmentId === actor.departmentId ? 1 : 0;

    return rows
      .sort(
        (a, b) =>
          mine(b.user) - mine(a.user) ||
          Number(b.where === 'IN_OFFICE') - Number(a.where === 'IN_OFFICE') ||
          fullNameOf(a.user).localeCompare(fullNameOf(b.user)),
      )
      .map((r) => ({ person: personRef(r.user), where: r.where }));
  }

  /** Workforce clock in today: by clock-in minute, not in = 2000, leave = 3000, then name. */
  async workforceClock(actor: Actor): Promise<ClockRow[]> {
    if (!canManage(actor)) throw new ForbiddenException(FORBIDDEN);

    const today = await this.settings.today();
    const staff = await this.directory.activeStaff(today);
    const load = await this.dayRecords.load(staff, today, today, actor, { includeTo: true });
    const rows = staff.flatMap((u) => {
      const day = load.people.get(u.id)?.days.find((d) => d.date === today);

      return day ? [{ person: personRef(u), where: whereabouts(day), day }] : [];
    });
    const key = (r: ClockRow): number => r.day.clockIn ?? (r.day.status === 'leave' ? 3000 : 2000);

    return rows.sort(
      (a, b) => key(a) - key(b) || a.person.fullName.localeCompare(b.person.fullName),
    );
  }

  /** People past this month's late allowance (attendance.js:72-75). */
  async lateFollowUps(actor: Actor): Promise<LateFollowUp[]> {
    if (!canSeeTeamAttendance(actor)) throw new ForbiddenException(FORBIDDEN);

    const today = await this.settings.today();
    const people = await this.scope(actor, today);
    const load = await this.dayRecords.load(people, today, today, null);
    const limit = officeTimeOn(load.versions, today).monthlyLateLimit;
    const rows: LateFollowUp[] = [];

    for (const u of people) {
      const lates = (load.people.get(u.id)?.records ?? []).filter(
        (r) => r.working && isLate(r.status),
      );
      const row = lateFollowUp(lates, limit);

      if (row) rows.push({ person: personRef(u), ...row });
    }

    return rows.sort(
      (a, b) => b.lateCount - a.lateCount || a.person.fullName.localeCompare(b.person.fullName),
    );
  }
}
