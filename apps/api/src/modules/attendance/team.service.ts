import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import {
  type Actor,
  canManage,
  canSeeTeamAttendance,
  isLate,
  isOff,
  monthDays,
  officeTimeOn,
  whereabouts,
} from '@repo/domain';
import type {
  AttendanceDay,
  ClockRow,
  IsoDate,
  LateCell,
  RosterResponse,
  WhereaboutsRow,
} from '@repo/types';

import { FORBIDDEN } from '../../common/actor';
import type { UserEntity } from '../../database/entities';
import {
  departmentIdsOf,
  DirectoryService,
  fullNameOf,
  personRef,
} from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { DayRecordsService } from './day-records.service';
import { LateService } from './late.service';
import { teamScope } from './team-scope';

const NO_LATE: LateCell = { lateThisMonth: 0, lateAction: null };

/** Clocked in (on time, grace time, late), then not in yet, then on leave. */
const rank = (d: AttendanceDay): number =>
  d.clockIn !== null
    ? isLate(d.status)
      ? 2
      : d.result === 'GRACE'
        ? 1
        : 0
    : d.status === 'leave'
      ? 4
      : 3;

/** Team attendance and the dashboard workforce cards (attendance.js:72-126, home.js:12-17). */
@Injectable()
export class TeamService {
  constructor(
    private readonly settings: OrganizationSettingsService,
    private readonly directory: DirectoryService,
    private readonly dayRecords: DayRecordsService,
    private readonly late: LateService,
  ) {}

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
    const pool = await teamScope(this.directory, actor, date);
    const load = await this.dayRecords.load(pool, date, date, actor, { includeTo: true });
    const dayOf = (u: UserEntity) => load.people.get(u.id)?.days.find((d) => d.date === date);
    const kpis = {
      clockedIn: 0,
      total: pool.length,
      onTime: 0,
      grace: 0,
      late: 0,
      onLeave: 0,
      notClockedIn: 0,
    };
    const late = await this.late.cells(actor, pool);

    for (const u of pool) {
      const day = dayOf(u);
      const s = day?.status;

      if (s === 'leave') kpis.onLeave += 1;
      else if (s === 'none') kpis.notClockedIn += 1;
      else if (s) {
        kpis.clockedIn += 1;
        if (isLate(s)) kpis.late += 1;
        else if (day?.result === 'GRACE') kpis.grace += 1;
        else kpis.onTime += 1;
      }
    }

    // Filters only for canManage; an employee outside the department filter is dropped (attendance.js:114).
    const inDept =
      manage && query.departmentId
        ? pool.filter((u) => departmentIdsOf(u).includes(query.departmentId ?? ''))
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
      lateLimit: officeTimeOn(load.versions, today).monthlyLateLimit,
      rows: working
        ? list
            .flatMap((u) => {
              const day = dayOf(u);

              return day ? [{ person: personRef(u), day, ...(late.get(u.id) ?? NO_LATE) }] : [];
            })
            .sort(
              (a, b) =>
                rank(a.day) - rank(b.day) || a.person.fullName.localeCompare(b.person.fullName),
            )
        : [],
      poolSize: pool.length,
    };
  }

  /** Workforce Status: me first, my department, then in office, then name. */
  async workforce(actor: Actor): Promise<WhereaboutsRow[]> {
    const today = await this.settings.today();
    const staff = await this.directory.activeStaff(today);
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
          Number(b.user.id === actor.id) - Number(a.user.id === actor.id) ||
          mine(b.user) - mine(a.user) ||
          Number(b.where === 'IN_OFFICE') - Number(a.where === 'IN_OFFICE') ||
          fullNameOf(a.user).localeCompare(fullNameOf(b.user)),
      )
      .map((r) => ({ person: personRef(r.user), where: r.where }));
  }

  /** Everyone's clock in today: on time, grace time, late, not in yet, on leave; then by time. */
  async workforceClock(actor: Actor): Promise<ClockRow[]> {
    if (!canManage(actor)) throw new ForbiddenException(FORBIDDEN);

    const today = await this.settings.today();
    const staff = await this.directory.activeStaff(today);
    const load = await this.dayRecords.load(staff, today, today, actor, { includeTo: true });
    const late = await this.late.cells(actor, staff);
    const rows = staff.flatMap((u) => {
      const day = load.people.get(u.id)?.days.find((d) => d.date === today);

      return day
        ? [
            {
              person: personRef(u),
              where: whereabouts(day),
              day,
              ...(late.get(u.id) ?? NO_LATE),
            },
          ]
        : [];
    });

    return rows.sort(
      (a, b) =>
        rank(a.day) - rank(b.day) ||
        (a.day.clockIn ?? 0) - (b.day.clockIn ?? 0) ||
        a.person.fullName.localeCompare(b.person.fullName),
    );
  }
}
