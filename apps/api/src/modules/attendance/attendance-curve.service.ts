import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  addCurveCounts,
  type AttendanceCurve,
  type AttendanceReport,
  type AttendanceReportFilters,
  type CurveDay,
  type CurvePeriod,
  type DepartmentAttendance,
  EMPTY_CURVE_COUNTS,
  onTimeRate,
} from '@repo/types';
import { Between, In, MoreThan, type Repository } from 'typeorm';

import { businessDate, businessTime, compareClockMinute } from '../../common/time/business-date';
import { LeaveRequestDayEntity, type User } from '../../database/entities';
import { LeaveRequestStatus } from '../../database/enums';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { toPersonSummary } from '../users/user.mapper';
import { UsersService } from '../users/users.service';
import {
  bucketCurveDays,
  countCurveDays,
  curveBuckets,
  curveDays,
  curveRange,
} from './attendance-curve';
import { countableDays } from './attendance-score';
import { AttendanceService } from './attendance.service';

/** What the curve needs for one person: the days, once classified. */
interface PersonCurve {
  user: User;
  days: CurveDay[];
}

/**
 * The attendance curve, for one employee and for everybody.
 *
 * Built on {@link AttendanceService.history}, the series the attendance score reads, so the
 * two cannot come to disagree about a day. Derived on every request, like the score: a
 * correction to a past day shows on the curve at once.
 */
@Injectable()
export class AttendanceCurveService {
  constructor(
    private readonly attendance: AttendanceService,
    private readonly users: UsersService,
    private readonly settings: OrganizationSettingsService,
    @InjectRepository(LeaveRequestDayEntity)
    private readonly leaveDays: Repository<LeaveRequestDayEntity>,
  ) {}

  /** One employee's curve for a period ending today. */
  async curveFor(userId: string, period: CurvePeriod): Promise<AttendanceCurve> {
    const timezone = await this.settings.timezone();
    const today = businessDate(timezone);
    const { from, to, step } = curveRange(period, today);
    const user = await this.users.getById(userId);
    const pending = await this.pendingLeaveDates([userId], from, to);
    const { days } = await this.personCurve(user, from, to, today, timezone, pending);

    return {
      employee: toPersonSummary(user),
      period,
      from,
      to,
      step,
      days,
      buckets: bucketCurveDays(days, from, to, step),
      totals: countCurveDays(days),
    };
  }

  /**
   * The Attendance Reports page: everybody in the filters, totalled for the company, by
   * department, and by person.
   *
   * The same workforce the scores list -- active, administrators excluded -- so the people
   * on this page are the people on the score lists. Every count is person-days.
   */
  async report(filters: AttendanceReportFilters): Promise<AttendanceReport> {
    const timezone = await this.settings.timezone();
    const today = businessDate(timezone);
    const { from, to, step } = curveRange(filters.period, today);

    const employees = (await this.users.findWorkforce()).filter(
      (user) =>
        (!filters.departmentId || user.departmentId === filters.departmentId) &&
        (!filters.teamId || user.teamId === filters.teamId) &&
        (!filters.managerId || user.managerUserId === filters.managerId) &&
        (!filters.userId || user.id === filters.userId),
    );
    const pending = await this.pendingLeaveDates(
      employees.map((user) => user.id),
      from,
      to,
    );
    const people = await Promise.all(
      employees.map((user) => this.personCurve(user, from, to, today, timezone, pending)),
    );

    const rows = people.map(({ days, user }) => {
      const counts = countCurveDays(days);

      return { employee: toPersonSummary(user), counts, onTimeRate: onTimeRate(counts) };
    });

    const buckets = curveBuckets(from, to, step).map((bucket) => ({
      ...bucket,
      counts: people
        .map(({ days }) =>
          countCurveDays(days.filter((day) => day.date >= bucket.from && day.date <= bucket.to)),
        )
        .reduce(addCurveCounts, EMPTY_CURVE_COUNTS),
    }));

    return {
      period: filters.period,
      from,
      to,
      step,
      employeeCount: rows.length,
      totals: rows.map((row) => row.counts).reduce(addCurveCounts, EMPTY_CURVE_COUNTS),
      buckets,
      departments: byDepartment(people, rows),
      employees: rows,
    };
  }

  private async personCurve(
    user: User,
    from: string,
    to: string,
    today: string,
    timezone: string,
    pending: ReadonlyMap<string, ReadonlySet<string>>,
  ): Promise<PersonCurve> {
    const todayCounts = await this.shiftHasEnded(user, today, timezone);
    const series = await this.attendance.history(user.id, from, to, {
      throughToday: todayCounts,
    });
    // The score's own rule for where somebody's record starts: the joining date, or the
    // first day with evidence of work. The curve counts from the same day the score does.
    const countable = countableDays(series, user.joinedOn);
    const countableFrom =
      user.joinedOn ?? countable.map((day) => day.attendanceDate).sort()[0] ?? null;

    return {
      user,
      days: curveDays({
        from,
        to,
        today,
        todayCounts,
        series,
        pendingLeaveDates: pending.get(user.id) ?? new Set(),
        countableFrom,
      }),
    };
  }

  /**
   * Whether today's shift is over by the office's clock, which is when today counts.
   *
   * By the end time of the policy version in force today, so somebody on a later shift is
   * not marked absent at another shift's end. Without a policy, today never counts: there is
   * no end to wait for, and an absence nobody can be sure of is not drawn.
   */
  private async shiftHasEnded(user: User, today: string, timezone: string): Promise<boolean> {
    const version = await this.users.resolvePolicyVersion(user, today);

    return version !== null && compareClockMinute(businessTime(timezone), version.workEndTime) >= 0;
  }

  /** Each person's days under leave still waiting for a decision. */
  private async pendingLeaveDates(
    userIds: readonly string[],
    from: string,
    to: string,
  ): Promise<Map<string, Set<string>>> {
    const byUser = new Map<string, Set<string>>();

    if (userIds.length === 0) {
      return byUser;
    }

    const rows = await this.leaveDays.find({
      where: {
        leaveDate: Between(from, to),
        // A weekend inside a span is stored at zero and is not leave.
        dayFraction: MoreThan('0'),
        leaveRequest: { userId: In([...userIds]), status: LeaveRequestStatus.PENDING },
      },
      relations: { leaveRequest: true },
    });

    for (const row of rows) {
      const dates = byUser.get(row.leaveRequest.userId) ?? new Set<string>();
      dates.add(row.leaveDate);
      byUser.set(row.leaveRequest.userId, dates);
    }

    return byUser;
  }
}

/** People grouped by department, alphabetically; the page sorts them however it is asked. */
function byDepartment(
  people: readonly PersonCurve[],
  rows: readonly { counts: AttendanceReport['totals'] }[],
): DepartmentAttendance[] {
  const groups = new Map<string, DepartmentAttendance>();

  people.forEach(({ user }, index) => {
    const key = user.departmentId ?? '';
    const group = groups.get(key) ?? {
      departmentId: user.departmentId,
      name: user.department?.name ?? 'No department',
      employeeCount: 0,
      counts: EMPTY_CURVE_COUNTS,
    };

    group.employeeCount += 1;
    group.counts = addCurveCounts(group.counts, rows[index]?.counts ?? EMPTY_CURVE_COUNTS);
    groups.set(key, group);
  });

  return [...groups.values()].sort((left, right) => left.name.localeCompare(right.name));
}
