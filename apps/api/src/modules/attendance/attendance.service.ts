import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import type {
  AttendanceDay,
  AttendanceScore,
  LateArrivalsToday,
  LateReport,
  PunctualityReport,
  LateReportRow,
  PresenceState,
  TodayAttendance,
  TodayMember,
  TodayOverview,
  WorkforceStatus,
} from '@repo/types';
import { SCORE_CRITERIA } from '@repo/types';
import { Between, DataSource, In, IsNull, Repository, type EntityManager } from 'typeorm';

import { countOfficeWorkingDays, policyVersionOn } from '../leave/working-calendar';
import { fillAttendanceSeries } from './attendance-series';
import type { SummaryEmployee } from './attendance-summary-csv';
import {
  attendanceCriteria,
  countableDays,
  countedFrom,
  countMonth,
  excessLateCount,
  FREE_LATE_ARRIVALS,
  MINIMUM_SCORE,
  monthOf,
  monthRange,
  STARTING_SCORE,
} from './attendance-score';
import { ScoreAdjustmentLookup } from '../score-adjustments/score-adjustment-lookup.service';
import {
  applyAdjustments,
  countOf,
  type DeductionOverrides,
  NO_OVERRIDES,
} from '../score-adjustments/score-breakdown';
import { buildPunctualityReport, type PunctualityInput } from './punctuality';
import { countToday, shiftHasStarted, todayStateOf } from './today-overview';

import {
  addDays,
  businessDate,
  businessTime,
  compareClockMinute,
  datesBetween,
  instantAt,
  isoWeekday,
} from '../../common/time/business-date';
import {
  AttendanceAbsenceEntity,
  AttendancePolicyEntity,
  AttendancePolicyVersionEntity,
  AttendanceRecordEntity,
  AttendanceSessionEntity,
  HolidayEntity,
  LeaveRequestDayEntity,
  UserEntity,
} from '../../database/entities';
import {
  AttendanceSource,
  AttendanceStatus,
  HalfDayPeriod,
  LeaveRequestStatus,
} from '../../database/enums';
import { mayManage } from '../users/leave-approver';
import { toPersonSummary } from '../users/user.mapper';
import { UsersService } from '../users/users.service';
import { AuditAction, AuditService } from '../audit/audit.service';
import { NotificationEvent } from '../notifications/notification-events';
import { OrganizationSettingsService } from '../settings/organization-settings.service';

/**
 * The working week assumed when no policy covers somebody.
 *
 * Monday to Friday, matching every other fallback in this file. It is a guess either way;
 * what matters is that the roster, the history table and the overview guess the same thing,
 * or one screen would call a Saturday a working day while the next did not.
 */
const DEFAULT_WORKING_DAYS = [1, 2, 3, 4, 5];

/** How many working days the dashboard's history table shows. */
const RECENT_DAY_COUNT = 5;

/** How far back to look when assembling those days, allowing for weekends and holidays. */
const RECENT_LOOKBACK_DAYS = 21;

/**
 * The longest range a history may cover in one request.
 *
 * A year, because the series is filled day by day and a range with no ceiling is a way to
 * ask the API for a decade of rows. A year is also more than the screen offers: its presets
 * stop at thirty days and its custom range is for a quarter or a month somebody is checking.
 */
const HISTORY_MAX_DAYS = 366;

/** Where one person stood on one date: the workforce row without the person attached. */
export interface PresenceToday {
  presence: PresenceState;
  firstClockInAt: string | null;
  /** Name of the leave type when `presence` is `ON_LEAVE`. */
  leaveTypeName: string | null;
}

/**
 * Expected, and nothing recorded: no clock-in, no leave.
 *
 * A constant rather than a value built per caller, because it is the answer for everybody
 * who is missing from the presence map and there are as many of those as there are
 * employees on a quiet morning.
 */
const ABSENT: PresenceToday = {
  presence: 'NOT_STARTED',
  firstClockInAt: null,
  leaveTypeName: null,
};

export interface ClockContext {
  /** Set when HR acts on someone else's behalf. */
  actorUserId: string;
  source: AttendanceSource;
}

/**
 * Clock-in, clock-out, and everything derived from them.
 *
 * Two rules shape this service. The first clock-in of a business date is authoritative:
 * it sets the day's start and its ON_TIME/BUFFER/LATE classification, and no later
 * clock-in revises either. And presence is never stored -- someone is working exactly
 * when they have a session with no `ended_at`, which is why closing a browser cannot
 * clock anyone out.
 */
@Injectable()
export class AttendanceService {
  private readonly logger = new Logger(AttendanceService.name);

  constructor(
    @InjectRepository(AttendanceRecordEntity)
    private readonly records: Repository<AttendanceRecordEntity>,
    @InjectRepository(AttendanceSessionEntity)
    private readonly sessions: Repository<AttendanceSessionEntity>,
    @InjectRepository(LeaveRequestDayEntity)
    private readonly leaveDays: Repository<LeaveRequestDayEntity>,
    @InjectRepository(AttendancePolicyVersionEntity)
    private readonly policyVersions: Repository<AttendancePolicyVersionEntity>,
    @InjectRepository(AttendancePolicyEntity)
    private readonly policies: Repository<AttendancePolicyEntity>,
    @InjectRepository(HolidayEntity)
    private readonly holidays: Repository<HolidayEntity>,
    @InjectRepository(AttendanceAbsenceEntity)
    private readonly absences: Repository<AttendanceAbsenceEntity>,
    private readonly users: UsersService,
    private readonly settings: OrganizationSettingsService,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
    private readonly dataSource: DataSource,
    private readonly adjustments: ScoreAdjustmentLookup,
  ) {}

  /**
   * Opens a work session for today.
   *
   * A day holds as many sessions as the employee starts -- lunch, an errand, a second shift --
   * and the record keeps the first arrival and the last departure, with the worked time summed
   * across all of them. So this sets `firstClockInAt` and the arrival classification only when
   * the day has none: coming back at two in the afternoon must not overwrite the morning's
   * arrival and turn a punctual day into a late one.
   *
   * Runs in one transaction so that the day's record, its classification, and the
   * session are either all written or none of them are. The database enforces at most
   * one open session per user through a partial unique index, so two simultaneous
   * requests cannot both succeed however the application behaves.
   */
  async clockIn(userId: string, context: ClockContext): Promise<TodayAttendance> {
    const timezone = await this.settings.timezone();
    const now = new Date();
    const today = businessDate(timezone, now);

    await this.dataSource.transaction(async (manager) => {
      // A session left open on an earlier date would otherwise trip the unique index and
      // leave the employee unable to start work at all.
      await this.closeStaleSessions(manager, userId, today, context.actorUserId);

      /*
       * Already working, said plainly.
       *
       * The partial unique index refuses the second open session either way, but it refuses
       * it as a constraint violation -- a 500 and a stack trace for what is really "you are
       * already clocked in". Two tabs, or a double press on a slow connection, is enough to
       * get here. The index stays as the actual guarantee; this is only the wording.
       */
      const openSession = await manager
        .getRepository(AttendanceSessionEntity)
        .findOne({ where: { userId, endedAt: IsNull() }, select: { id: true } });

      if (openSession) {
        throw new BadRequestException({
          code: 'ALREADY_CLOCKED_IN',
          message: 'You are already clocked in.',
        });
      }

      const record = await this.ensureRecord(manager, userId, today);

      if (!record.firstClockInAt) {
        const user = await manager
          .getRepository(UserEntity)
          .findOneOrFail({ where: { id: userId } });
        const policyVersion = await this.users.resolvePolicyVersion(user, today, manager);
        const morningOff = await this.hasApprovedFirstHalfLeave(manager, userId, today);

        await manager.getRepository(AttendanceRecordEntity).update(
          { id: record.id },
          {
            firstClockInAt: now,
            policyVersionId: policyVersion?.id ?? null,
            attendanceStatus: policyVersion
              ? excuseFirstHalfLeave(
                  classifyArrival(
                    businessTime(timezone, now),
                    policyVersion.onTimeUntil,
                    policyVersion.bufferUntil,
                  ),
                  morningOff,
                )
              : null,
          },
        );
      }

      const sessions = manager.getRepository(AttendanceSessionEntity);
      await sessions.save(
        sessions.create({
          attendanceRecordId: record.id,
          userId,
          startedAt: now,
          startedSource: context.source,
          startedById: context.actorUserId === userId ? null : context.actorUserId,
        }),
      );
    });

    const status = await this.today(userId);
    await this.emitClocked(userId, 'IN', now, status.attendanceStatus);

    return status;
  }

  /** Closes the open session. Refuses when there is nothing open, rather than silently succeeding. */
  async clockOut(userId: string, context: ClockContext): Promise<TodayAttendance> {
    const timezone = await this.settings.timezone();
    const now = new Date();

    await this.dataSource.transaction(async (manager) => {
      const sessions = manager.getRepository(AttendanceSessionEntity);
      const open = await sessions.findOne({ where: { userId, endedAt: IsNull() } });

      if (!open) {
        throw new BadRequestException({
          code: 'NOT_CLOCKED_IN',
          message: 'You are not currently clocked in.',
        });
      }

      await sessions.update(
        { id: open.id },
        {
          endedAt: now,
          endedSource: context.source,
          endedById: context.actorUserId === userId ? null : context.actorUserId,
        },
      );

      await this.recalculate(manager, open.attendanceRecordId);
    });

    const status = await this.today(userId, businessDate(timezone, now));
    await this.emitClocked(userId, 'OUT', now, null);

    return status;
  }

  /**
   * Announces a clock event once the session has actually been written.
   *
   * Two things come of it: a presence update pushed to every open board, which is never
   * stored because it describes current state, and a notification that is. The arrival
   * classification travels with it so the entry can read "on time" or "late" without the
   * client having to work it out.
   */
  private async emitClocked(
    userId: string,
    direction: 'IN' | 'OUT',
    at: Date,
    status: string | null,
  ): Promise<void> {
    const user = await this.users.getById(userId);

    this.events.emit(NotificationEvent.ATTENDANCE_CLOCKED, {
      userId,
      employeeName: `${user.firstName} ${user.lastName}`.trim(),
      direction,
      at: at.toISOString(),
      ...(status ? { status } : {}),
    });
  }

  /** The dashboard's "Today's Status" card. */
  async today(userId: string, date?: string): Promise<TodayAttendance> {
    const timezone = await this.settings.timezone();
    const attendanceDate = date ?? businessDate(timezone, new Date());
    const record = await this.records.findOne({
      where: { userId, attendanceDate },
      relations: { sessions: true },
    });
    const user = await this.users.getById(userId);
    const policyVersion = await this.users.resolvePolicyVersion(user, attendanceDate);
    const onLeave = await this.leaveTypeNameOn(userId, attendanceDate);

    const sessions = [...(record?.sessions ?? [])].sort(
      (a, b) => a.startedAt.getTime() - b.startedAt.getTime(),
    );
    const open = sessions.find((session) => session.endedAt === null);

    return {
      date: attendanceDate,
      presence: open ? 'CLOCKED_IN' : onLeave ? 'ON_LEAVE' : record ? 'CLOCKED_OUT' : 'NOT_STARTED',
      attendanceStatus: record?.attendanceStatus ?? (onLeave ? AttendanceStatus.ON_LEAVE : null),
      firstClockInAt: record?.firstClockInAt?.toISOString() ?? null,
      lastClockOutAt: record?.lastClockOutAt?.toISOString() ?? null,
      // Includes the open session up to this instant, so the card can show a running total.
      workedSeconds: sessions.reduce(
        (total, session) => total + elapsedSeconds(session.startedAt, session.endedAt),
        0,
      ),
      /*
       * How late they were, on their own card.
       *
       * The same calculation the Late Today panel uses, so somebody who is told "18m late"
       * by HR reads 18m on their own dashboard. Null for every arrival that was not late:
       * the helper measures from the moment lateness begins, so an on-time or in-grace
       * clock-in produces nothing rather than a negative number to be hidden later.
       */
      minutesLate: record ? await this.minutesLate(record) : null,
      shiftStartTime: policyVersion?.workStartTime ?? null,
      sessions: sessions.map((session) => ({
        id: session.id,
        startedAt: session.startedAt.toISOString(),
        endedAt: session.endedAt?.toISOString() ?? null,
        autoClosed: session.endedSource === AttendanceSource.SYSTEM,
      })),
    };
  }

  /**
   * One person's attendance over a date range, newest first, with every day accounted for.
   *
   * Not only the recorded days. A stored row exists for a day somebody clocked in on, so the
   * raw table cannot say which days they did not -- and that is the question a history is
   * opened to answer. The series is completed by {@link fillAttendanceSeries}: absences on
   * working days, holidays and approved leave by name, weekends left out. It is done here so
   * the history screen and the CSV export read from one answer.
   *
   * Which days count as working days comes from the policy version in force on *each* date,
   * not on today's, for the same reason lateness does: moving the working week in July must
   * not turn every June Saturday into an absence.
   */
  async history(userId: string, from: string, to: string): Promise<AttendanceDay[]> {
    if (to < from) {
      throw new BadRequestException({
        code: 'INVALID_RANGE',
        message: 'The end of the range cannot fall before its start.',
      });
    }

    if (datesBetween(from, to).length > HISTORY_MAX_DAYS) {
      throw new BadRequestException({
        code: 'RANGE_TOO_LONG',
        message: `A history covers at most ${String(HISTORY_MAX_DAYS)} days at a time.`,
      });
    }

    const timezone = await this.settings.timezone();
    const user = await this.users.getById(userId);

    const [records, holidays, leaveDays, versions, marks] = await Promise.all([
      this.records.find({ where: { userId, attendanceDate: Between(from, to) } }),
      this.holidays.find({ where: { holidayDate: Between(from, to), isActive: true } }),
      /*
       * Approved leave, to excuse a day; leave still waiting or refused, to show the day was
       * at least asked for. Both come from the same rows and the same query, and the status
       * on the request says which. A cancelled or draft request asked for nothing.
       */
      this.leaveDays.find({
        where: {
          leaveDate: Between(from, to),
          leaveRequest: {
            userId,
            status: In([
              LeaveRequestStatus.APPROVED,
              LeaveRequestStatus.PENDING,
              LeaveRequestStatus.REJECTED,
            ]),
          },
        },
        relations: { leaveRequest: { leaveType: true } },
      }),
      this.policyVersionsFor(user),
      this.absences.find({
        where: { userId, absenceDate: Between(from, to) },
        relations: { markedBy: { department: true, designation: true } },
      }),
    ]);

    // A weekend inside a leave span is stored with a zero fraction and is not leave.
    const chargeable = leaveDays.filter((day) => Number(day.dayFraction) > 0);

    return fillAttendanceSeries({
      from,
      to,
      today: businessDate(timezone),
      records: records.map(toAttendanceDay),
      holidays: new Map(holidays.map((holiday) => [holiday.holidayDate, holiday.name])),
      leave: new Map(
        chargeable
          .filter((day) => day.leaveRequest.status === LeaveRequestStatus.APPROVED)
          .map((day) => [day.leaveDate, day.leaveRequest.leaveType.name]),
      ),
      requestedLeaveDates: new Set(
        chargeable
          .filter((day) => day.leaveRequest.status !== LeaveRequestStatus.APPROVED)
          .map((day) => day.leaveDate),
      ),
      markedAbsences: new Map(
        marks.map((mark) => [
          mark.absenceDate,
          {
            source: 'MANAGER' as const,
            markedBy: mark.markedBy ? toPersonSummary(mark.markedBy) : null,
            note: mark.note,
          },
        ]),
      ),
      isWorkingDay: (date) =>
        (policyVersionOn(versions, date)?.workingDays ?? [1, 2, 3, 4, 5]).includes(
          isoWeekday(date),
        ),
    });
  }

  /**
   * Records that a day was an unauthorised absence, in the manager's judgement.
   *
   * Only the employee's named manager, for the same reason the handover is theirs: they are
   * the one person who knows whether the day was worked from home, covered by a swap, or
   * simply not worked. HR and the administrators can see the mark and cannot make it. A
   * second mark on the same day replaces the first, so correcting a note is not a delete
   * and a re-mark.
   *
   * Any past working day may be marked, including one with a clock-in on it: somebody who
   * badged in for five minutes and left was not at work, and their manager may say so.
   */
  async markAbsence(
    userId: string,
    date: string,
    actor: { id: string },
    note?: string,
  ): Promise<AttendanceDay> {
    await this.assertManages(actor, userId);

    const timezone = await this.settings.timezone();

    if (date >= businessDate(timezone)) {
      throw new BadRequestException({
        code: 'ABSENCE_NOT_YET',
        message: 'A day can only be marked as an absence once it has passed.',
      });
    }

    const existing = await this.absences.findOne({ where: { userId, absenceDate: date } });

    await this.absences.save(
      this.absences.create({
        ...(existing ? { id: existing.id } : {}),
        userId,
        absenceDate: date,
        markedById: actor.id,
        note: note?.trim() ? note.trim() : null,
      }),
    );

    await this.audit.record({
      actorUserId: actor.id,
      action: AuditAction.ATTENDANCE_ABSENCE_MARKED,
      entityType: 'attendance_absence',
      entityId: userId,
      newValues: { date, note: note?.trim() ?? null },
    });

    return this.dayFor(userId, date);
  }

  /** Withdraws the mark. The day goes back to unconfirmed and costs nothing. */
  async unmarkAbsence(userId: string, date: string, actor: { id: string }): Promise<AttendanceDay> {
    await this.assertManages(actor, userId);

    const removed = await this.absences.delete({ userId, absenceDate: date });

    if (removed.affected) {
      await this.audit.record({
        actorUserId: actor.id,
        action: AuditAction.ATTENDANCE_ABSENCE_UNMARKED,
        entityType: 'attendance_absence',
        entityId: userId,
        oldValues: { date },
      });
    }

    return this.dayFor(userId, date);
  }

  /** Whether this actor is the named manager of this employee, for a read the guard cannot judge. */
  async manages(actor: { id: string }, employeeId: string): Promise<boolean> {
    return mayManage(actor.id, employeeId, await this.users.managerIdOf(employeeId));
  }

  private async assertManages(actor: { id: string }, employeeId: string): Promise<void> {
    if (!(await this.manages(actor, employeeId))) {
      throw new ForbiddenException('Only this employee’s manager can mark their absences.');
    }
  }

  /** One day of the series, after a mark changed it. */
  private async dayFor(userId: string, date: string): Promise<AttendanceDay> {
    const [day] = await this.history(userId, date, date);

    return (
      day ?? {
        id: `absent-${date}`,
        attendanceDate: date,
        firstClockInAt: null,
        lastClockOutAt: null,
        attendanceStatus: null,
        totalWorkSeconds: 0,
        requiresReview: false,
        note: null,
        unauthorizedAbsence: null,
      }
    );
  }

  /**
   * Every version of the policy that applies to a person, newest first.
   *
   * All of them rather than the one in force today, because a history spans dates and each
   * date is judged by the version that covered it. Newest first is what `policyVersionOn`
   * expects: the first match is the one in force.
   */
  private async policyVersionsFor(
    user: Pick<UserEntity, 'attendancePolicyId'>,
  ): Promise<AttendancePolicyVersionEntity[]> {
    const policyId =
      user.attendancePolicyId ??
      (await this.policies.findOne({ where: { isDefault: true, isActive: true } }))?.id;

    if (!policyId) {
      return [];
    }

    return this.policyVersions.find({
      where: { policyId },
      order: { effectiveFrom: 'DESC', version: 'DESC' },
    });
  }

  /**
   * The day-by-day summary sheet: one row per person per day, and the totals underneath.
   *
   * A different file from {@link historyForAll}, which lists the raw records. This one fills
   * the range -- a day nobody clocked in on is a row saying so, because the whole point is to
   * see the gaps -- and answers the three questions people open it for: how many days late,
   * how many on time, how many on leave.
   *
   * The score is the month's, fetched once per person per month rather than per row: it is a
   * monthly figure and recomputing it for every day of a thirty-day range would be the same
   * arithmetic thirty times.
   */
  async summarySheet(
    from: string,
    to: string,
    userIds: readonly string[],
  ): Promise<SummaryEmployee[]> {
    const timezone = await this.settings.timezone();

    return Promise.all(
      userIds.map(async (userId) => {
        const [user, days, score] = await Promise.all([
          this.users.getById(userId),
          this.history(userId, from, to),
          /*
           * One score per person, for the month the range ends in.
           *
           * A score is a monthly figure, so it is reported once at the foot rather than
           * repeated against every day of that month -- which said the same thing twenty
           * times over and invited a reader to total a column that must not be totalled.
           * The closing month rather than the opening one: asked for a range, people mean
           * "and where do they stand now".
           */
          this.scoreFor(userId, monthOf(to)),
        ]);

        // Oldest first: a sheet is read down the page, and the series answers newest first.
        const ordered = [...days].sort((left, right) =>
          left.attendanceDate.localeCompare(right.attendanceDate),
        );

        return {
          employeeName: `${user.firstName} ${user.lastName}`.trim(),
          score: score.score,
          days: ordered.map((day) => ({
            date: day.attendanceDate,
            // `HH:MM` in the office's timezone, not the instant. See `SummaryDay`.
            firstClockIn: clockLabel(timezone, day.firstClockInAt),
            lastClockOut: clockLabel(timezone, day.lastClockOutAt),
            status: day.attendanceStatus,
          })),
        };
      }),
    );
  }

  /**
   * Every employee's attendance over a range, for the organisation-wide export.
   *
   * Returns the row alongside the person, because a file covering thirty people is
   * meaningless without a name against each line -- and joining here is one query rather
   * than one per employee.
   */
  async historyForAll(
    from: string,
    to: string,
    limit: number,
  ): Promise<{ day: AttendanceDay; employeeId: string | null; employeeName: string }[]> {
    const records = await this.records.find({
      where: { attendanceDate: Between(from, to) },
      relations: { user: true },
      // Grouped by person, then by date: a reader scans one employee's month at a time.
      order: { user: { firstName: 'ASC' }, attendanceDate: 'ASC' },
      take: limit,
    });

    return records.map((record) => ({
      day: toAttendanceDay(record),
      employeeId: record.user?.employeeId ?? null,
      employeeName: record.user
        ? `${record.user.firstName} ${record.user.lastName}`.trim()
        : 'Unknown',
    }));
  }

  /**
   * The dashboard's "Last 5 Working Days".
   *
   * Working days are decided by the policy in force, so a weekend never occupies a row,
   * and a day with no record at all is reported as absent rather than omitted -- the
   * absence is the information.
   */
  async recentWorkingDays(userId: string): Promise<AttendanceDay[]> {
    const timezone = await this.settings.timezone();
    const today = businessDate(timezone, new Date());
    const user = await this.users.getById(userId);
    const policyVersion = await this.users.resolvePolicyVersion(user, today);
    const workingDays = policyVersion?.workingDays ?? [1, 2, 3, 4, 5];

    const candidates: string[] = [];
    for (
      let offset = 0;
      offset < RECENT_LOOKBACK_DAYS && candidates.length < RECENT_DAY_COUNT;
      offset += 1
    ) {
      const date = addDays(today, -offset);

      if (workingDays.includes(isoWeekday(date))) {
        candidates.push(date);
      }
    }

    const records = await this.records.find({
      where: { userId, attendanceDate: In(candidates) },
    });
    const byDate = new Map(records.map((record) => [record.attendanceDate, record]));

    return candidates.map((date) => {
      const record = byDate.get(date);

      return record
        ? toAttendanceDay(record)
        : {
            id: `absent-${date}`,
            attendanceDate: date,
            firstClockInAt: null,
            lastClockOutAt: null,
            attendanceStatus: AttendanceStatus.ABSENT,
            totalWorkSeconds: 0,
            requiresReview: false,
            note: null,
            unauthorizedAbsence: null,
          };
    });
  }

  /**
   * The Workforce Status panel: the workforce, with where each of them is right now.
   *
   * Administrators are not on it. `findWorkforce` decides that, and the counts below are
   * derived from the same list, so the legend can never describe a different population
   * from the rows beneath it.
   *
   * Three queries regardless of head count -- the roster, today's open sessions, and
   * today's approved leave -- rather than one per person.
   */
  async workforceStatus(): Promise<WorkforceStatus> {
    const timezone = await this.settings.timezone();
    const today = businessDate(timezone, new Date());
    const employees = await this.users.findWorkforce();

    const presence = await this.presenceOn(today);

    const members = employees.map((employee) => ({
      employee: toPersonSummary(employee),
      ...(presence.get(employee.id) ?? ABSENT),
    }));

    return {
      presentCount: members.filter((member) => member.presence === 'CLOCKED_IN').length,
      onLeaveCount: members.filter((member) => member.presence === 'ON_LEAVE').length,
      totalCount: members.length,
      members,
    };
  }

  /**
   * One person's attendance score for a month.
   *
   * Counted from the filled series rather than from the stored records, which is the only way
   * an absence can be counted at all: a day nobody came in has no row, so counting rows would
   * report a perfect month for somebody who never appeared. The series synthesises exactly
   * the unexcused days -- a past working day, no holiday, no approved leave -- and applies
   * each date's own policy version, so moving the working week in July cannot turn every June
   * Saturday into an absence.
   *
   * Derived on each request rather than stored. An HR correction to a past day changes the
   * score immediately, and nothing has to run at the turn of the month: the score is a
   * question about a month, so asking about the next one is the whole of the reset.
   */
  async scoreFor(userId: string, month?: string): Promise<AttendanceScore> {
    const timezone = await this.settings.timezone();
    const target = month ?? monthOf(businessDate(timezone));
    const { from, to } = monthRange(target);
    const [user, days, overrides] = await Promise.all([
      this.users.getById(userId),
      this.history(userId, from, to),
      this.adjustments.overridesForOne('ATTENDANCE', target, userId),
    ]);

    return toScore(
      toPersonSummary(user),
      target,
      countableDays(days, user.joinedOn),
      countedFrom(target, user.joinedOn),
      overrides,
    );
  }

  /**
   * Everybody's score for a month, for HR and administrators.
   *
   * One pass per person over their own series, because the rule is the same rule: a second
   * implementation that counted absences in bulk would be a second definition of "unexcused",
   * and the day the two disagreed nobody would know which figure was on the screen.
   *
   * Ordered worst first. A list of scores is read to find the people who need a conversation,
   * and alphabetical order buries them among everybody who is fine.
   */
  async scoresFor(month?: string): Promise<AttendanceScore[]> {
    const timezone = await this.settings.timezone();
    const target = month ?? monthOf(businessDate(timezone));
    const { from, to } = monthRange(target);
    const employees = await this.users.findWorkforce();
    // One query for the month's overrides across everybody, not one per person.
    const overrides = await this.adjustments.overridesFor(
      'ATTENDANCE',
      target,
      employees.map((employee) => employee.id),
    );

    const scores = await Promise.all(
      employees.map(async (employee) =>
        toScore(
          toPersonSummary(employee),
          target,
          countableDays(await this.history(employee.id, from, to), employee.joinedOn),
          countedFrom(target, employee.joinedOn),
          overrides.get(employee.id) ?? NO_OVERRIDES,
        ),
      ),
    );

    return scores.sort(
      (left, right) =>
        left.score - right.score || left.employee.fullName.localeCompare(right.employee.fullName),
    );
  }

  /**
   * Everybody's punctuality for a month, in four bands, for a system outside this one.
   *
   * Counted in four queries rather than one per employee. The organisation-wide score walks
   * each person's day series because it needs the days themselves; this needs only how many
   * fell into each class, which the database can group in one pass -- and a report an
   * external system polls should not cost thirty round trips to answer.
   *
   * "Late" is not re-derived here. Every record was classified against the policy version in
   * force on its own date when it was written, so this reads `attendance_status` and inherits
   * that judgement: change the cut-off next month and this month still reports what the rules
   * were at the time, which is the only thing a report about the past can honestly say.
   */
  async punctuality(month?: string): Promise<PunctualityReport> {
    const timezone = await this.settings.timezone();
    const today = businessDate(timezone);
    const target = month ?? monthOf(today);
    const { from, to } = monthRange(target);

    /*
     * The month so far, not the whole month.
     *
     * On the third of September nobody has worked twenty-two days, and a denominator that
     * says they have reports the entire workforce as two-thirds absent. A month already
     * finished is unaffected, since `to` is then the earlier of the two anyway.
     */
    const until = to < today ? to : today;

    if (until < from) {
      // A month that has not started. Nothing to count, and counting it backwards would
      // report every employee as absent for a negative number of days.
      return buildPunctualityReport(target, []);
    }

    const [employees, versions, holidays, counts] = await Promise.all([
      this.users.findWorkforce(),
      this.policyVersions.find({ order: { effectiveFrom: 'DESC', version: 'DESC' } }),
      this.holidays.find({ where: { holidayDate: Between(from, until), isActive: true } }),
      this.records
        .createQueryBuilder('record')
        .select('record.user_id', 'userId')
        .addSelect('record.attendance_status', 'status')
        .addSelect('COUNT(*)', 'days')
        .where('record.attendance_date BETWEEN :from AND :until', { from, until })
        .groupBy('record.user_id')
        .addGroupBy('record.attendance_status')
        .getRawMany<{ userId: string; status: AttendanceStatus; days: string }>(),
    ]);

    const holidayDates = new Set(holidays.map((holiday) => holiday.holidayDate));
    const byUser = new Map<string, { late: number; onTime: number }>();

    for (const row of counts) {
      const tally = byUser.get(row.userId) ?? { late: 0, onTime: 0 };

      /*
       * Two classes, not three. `BUFFER` is the band between the on-time cut-off and the one
       * lateness is counted from -- an arrival at 08:40 against a policy that grants until
       * 08:45 -- so for a report about who was late it belongs with the punctual, which is
       * also how the leave score and the late report already treat it.
       */
      if (row.status === AttendanceStatus.LATE) {
        tally.late += Number(row.days);
      } else if (
        row.status === AttendanceStatus.ON_TIME ||
        row.status === AttendanceStatus.BUFFER
      ) {
        tally.onTime += Number(row.days);
      }

      byUser.set(row.userId, tally);
    }

    const rows: PunctualityInput[] = employees.map((employee) => {
      const tally = byUser.get(employee.id) ?? { late: 0, onTime: 0 };
      // Somebody who joined on the tenth was not absent for the first nine days.
      const start = employee.joinedOn && employee.joinedOn > from ? employee.joinedOn : from;

      return {
        fullName: `${employee.firstName} ${employee.lastName}`.trim(),
        workingDays:
          start > until ? 0 : countOfficeWorkingDays(start, until, versions, holidayDates),
        lateDays: tally.late,
        onTimeDays: tally.onTime,
      };
    });

    return buildPunctualityReport(target, rows);
  }

  /**
   * Today across the whole workforce: the four figures, the people behind them, and what
   * needs doing.
   *
   * One request rather than three, because the figures and the roster have to agree. The
   * cards are counted from the same list the panel below them renders, so "12 present" and a
   * list of eleven cannot happen -- and clicking a card filters that same list rather than
   * asking the server a second, separately-computed question.
   *
   * The population is {@link UsersService.findWorkforce}, which excludes administrators, so
   * these figures sit beside the existing board and the head count without any of the three
   * counting a different set of people.
   */
  async todayOverview(): Promise<TodayOverview> {
    const timezone = await this.settings.timezone();
    const now = new Date();
    const today = businessDate(timezone, now);
    const nowTime = businessTime(timezone, now);

    const [employees, records, onLeave, holiday, reviewCount, signupCount] = await Promise.all([
      this.users.findWorkforce(),
      this.records.find({ where: { attendanceDate: today }, relations: { sessions: true } }),
      this.leaveTypeNamesOn(today),
      this.holidays.findOne({ where: { holidayDate: today, isActive: true } }),
      this.records.countBy({ requiresReview: true }),
      this.users.countPendingSignups(),
    ]);

    const byUser = new Map(records.map((record) => [record.userId, record]));
    const versions = await this.rosteringVersions(employees, records, today);

    const members: TodayMember[] = employees.map((employee) => {
      const record = byUser.get(employee.id);
      const rostering = versions.byPolicy.get(policyIdOf(employee, versions.defaultPolicyId));
      /*
       * A public holiday rosters nobody, whatever the policies say.
       *
       * Checked here rather than folded into the policy, because a holiday is a fact about
       * the date and the working days are a fact about the person -- and somebody who comes
       * in on a holiday is still recorded as present by the state rules.
       */
      const rostered =
        !holiday && (rostering?.workingDays ?? DEFAULT_WORKING_DAYS).includes(isoWeekday(today));
      const leaveTypeName = onLeave.get(employee.id) ?? null;

      const state = todayStateOf({
        rostered,
        onLeave: leaveTypeName !== null,
        arrived: record?.firstClockInAt != null,
        working: record?.sessions.some((session) => session.endedAt === null) ?? false,
      });

      // Judged against the version the day was actually recorded against, not today's: a
      // policy edited this afternoon must not restate this morning's arrival.
      const judged = record?.policyVersionId
        ? (versions.byId.get(record.policyVersionId) ?? null)
        : null;

      return {
        employee: toPersonSummary(employee),
        state,
        firstClockInAt: record?.firstClockInAt?.toISOString() ?? null,
        lastClockOutAt: record?.lastClockOutAt?.toISOString() ?? null,
        leaveTypeName,
        late: record?.attendanceStatus === AttendanceStatus.LATE,
        minutesLate: minutesPastThreshold(record ?? null, judged, timezone),
        shiftStartTime: rostering?.workStartTime ?? null,
      };
    });

    return {
      date: today,
      holidayName: holiday?.name ?? null,
      counts: countToday(members),
      members,
      attention: {
        missing: members.filter(
          (member) =>
            member.state === 'NOT_CHECKED_IN' && shiftHasStarted(nowTime, member.shiftStartTime),
        ),
        reviewCount,
        signupCount,
      },
    };
  }

  /**
   * Every policy version the overview needs, in two queries rather than one per employee.
   *
   * Two sets, because two different questions are asked of them. Which version covers *today*
   * decides who is rostered and when their shift starts; the version a *record* was judged
   * against decides how late that arrival was. They are usually the same row and are not
   * always -- editing a policy at lunchtime changes the first and must not change the second.
   */
  private async rosteringVersions(
    employees: readonly UserEntity[],
    records: readonly AttendanceRecordEntity[],
    today: string,
  ): Promise<{
    defaultPolicyId: string | null;
    byPolicy: Map<string, AttendancePolicyVersionEntity>;
    byId: Map<string, AttendancePolicyVersionEntity>;
  }> {
    const defaultPolicy = await this.policies.findOne({
      where: { isDefault: true, isActive: true },
      select: { id: true },
    });
    const defaultPolicyId = defaultPolicy?.id ?? null;
    const policyIds = [
      ...new Set(
        employees
          .map((employee) => policyIdOf(employee, defaultPolicyId))
          .filter((id): id is string => id !== null),
      ),
    ];
    const versionIds = [
      ...new Set(
        records
          .map((record) => record.policyVersionId)
          .filter((id): id is string => id !== null && id !== undefined),
      ),
    ];

    const [covering, judged] = await Promise.all([
      policyIds.length > 0
        ? this.policyVersions.find({ where: { policyId: In(policyIds) } })
        : Promise.resolve([]),
      versionIds.length > 0
        ? this.policyVersions.find({ where: { id: In(versionIds) } })
        : Promise.resolve([]),
    ]);

    const byPolicy = new Map<string, AttendancePolicyVersionEntity>();

    for (const policyId of policyIds) {
      // The same resolution the rest of the application uses, applied to a list already in
      // memory rather than re-queried per person.
      const version = policyVersionOn(
        covering.filter((candidate) => candidate.policyId === policyId),
        today,
      );

      if (version) {
        byPolicy.set(policyId, version);
      }
    }

    return {
      defaultPolicyId,
      byPolicy,
      byId: new Map([...covering, ...judged].map((version) => [version.id, version])),
    };
  }

  /**
   * Where everybody stood on one date, in two queries rather than one per person.
   *
   * Only the people with something recorded against the date appear: a row in the map means
   * an attendance record, approved leave, or both. Everybody else was expected and did not
   * come in, which is {@link ABSENT} and needs no row -- so a caller reads
   * `presence.get(id) ?? ABSENT` and the query stays proportional to what happened rather
   * than to the size of the organisation.
   *
   * Shared by the workforce board and the reminder scheduler, which is the point. The two
   * ask the same question -- is this person in, out, on leave, or yet to arrive -- and while
   * each had its own version of the answer, "still clocked in" could mean one thing on the
   * dashboard and another to whatever decided to message somebody about it.
   */
  async presenceOn(date: string): Promise<Map<string, PresenceToday>> {
    const records = await this.records.find({
      where: { attendanceDate: date },
      relations: { sessions: true },
    });
    const onLeave = await this.leaveTypeNamesOn(date);
    const presence = new Map<string, PresenceToday>();

    for (const record of records) {
      const isOpen = record.sessions.some((session) => session.endedAt === null);
      const leaveTypeName = onLeave.get(record.userId) ?? null;

      presence.set(record.userId, {
        /*
         * An open session wins over approved leave, deliberately.
         *
         * Somebody who clocked in on a day they had booked off is at work, whatever the
         * leave record says, and both readers of this need that: the board should show them
         * present, and the scheduler should remind them to clock out rather than treat them
         * as away.
         */
        presence: isOpen ? 'CLOCKED_IN' : leaveTypeName ? 'ON_LEAVE' : 'CLOCKED_OUT',
        firstClockInAt: record.firstClockInAt?.toISOString() ?? null,
        leaveTypeName,
      });
    }

    for (const [userId, leaveTypeName] of onLeave) {
      // On leave and never clocked in, which is the ordinary case and has no record at all.
      if (!presence.has(userId)) {
        presence.set(userId, { presence: 'ON_LEAVE', firstClockInAt: null, leaveTypeName });
      }
    }

    return presence;
  }

  /**
   * Who arrived late today, and how many times each of them has this month.
   *
   * Both numbers are counted from `attendance_records` on every request. There is no stored
   * counter anywhere, which is what makes the monthly tally reset on the first without a job
   * having to run: the query simply asks about a different month. It is also why an HR
   * correction to a past day is reflected at once, where a counter would hold the old value
   * until somebody noticed it was wrong.
   *
   * `LATE` only. `BUFFER` is the grace period, and counting it here would mean telling
   * somebody they were late on a day the policy said they were not.
   */
  async lateArrivalsToday(): Promise<LateArrivalsToday> {
    const timezone = await this.settings.timezone();
    const today = businessDate(timezone, new Date());
    // First of the month, derived from today's own string rather than from a new Date: the
    // month boundary has to be the organisation's, not the server's.
    const monthStart = `${today.slice(0, 7)}-01`;

    const [lateToday, monthlyTallies] = await Promise.all([
      this.records.find({
        where: { attendanceDate: today, attendanceStatus: AttendanceStatus.LATE },
        relations: { user: { department: true, designation: true } },
        order: { firstClockInAt: 'ASC' },
      }),
      this.lateDaysByUser(monthStart, today),
    ]);

    const items = await Promise.all(
      lateToday
        // A record whose user was hard-deleted, or which predates the join, has nothing to
        // show against it.
        .filter((record) => record.user !== null)
        .map(async (record) => ({
          employee: toPersonSummary(record.user),
          clockInAt: record.firstClockInAt?.toISOString() ?? null,
          minutesLate: await this.minutesLate(record),
          lateDaysThisMonth: monthlyTallies.get(record.userId) ?? 1,
        })),
    );

    return {
      date: today,
      monthLabel: new Date(`${monthStart}T12:00:00Z`).toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }),
      // `clockInAt` is nullable on the row but never null for a LATE day -- the status is
      // decided from the first clock-in -- so the narrowing is a formality the type needs.
      items: items.map((item) => ({ ...item, clockInAt: item.clockInAt ?? '' })),
    };
  }

  /**
   * Late days per user across a date range, as one grouped query.
   *
   * One query rather than one per late employee: with a handful of people late on a given
   * day that is the difference between one round trip and a dozen.
   */
  private async lateDaysByUser(from: string, to: string): Promise<Map<string, number>> {
    const rows = await this.records
      .createQueryBuilder('record')
      .select('record.user_id', 'userId')
      .addSelect('COUNT(*)', 'count')
      .where('record.attendance_date BETWEEN :from AND :to', { from, to })
      .andWhere('record.attendance_status = :status', { status: AttendanceStatus.LATE })
      .groupBy('record.user_id')
      .getRawMany<{ userId: string; count: string }>();

    return new Map(rows.map((row) => [row.userId, Number(row.count)]));
  }

  /**
   * How many minutes late somebody was, measured from the moment lateness begins.
   *
   * That moment is `bufferUntil` -- the policy's "Late after" -- and not `onTimeUntil`, its
   * "Last arrival". The two are different times and the gap between them is the grace period
   * the organisation deliberately grants: arriving inside it is classified BUFFER, which this
   * card does not even list.
   *
   * Measuring from "Last arrival" charged that grace as lateness. With a shift starting 08:30,
   * last arrival 08:45 and late after 09:00, somebody clocking in at 09:10 was reported as
   * twenty-five minutes late when they were ten -- the fifteen minutes the policy had just
   * given them were counted against them, and the figure contradicted the rule that produced
   * the LATE classification in the first place.
   *
   * Measured against the policy version frozen on the record rather than today's policy, so
   * a day judged under last quarter's shift times keeps reading the way it did then. Null
   * when the record predates versioning and there is nothing to measure against.
   */
  private async minutesLate(record: AttendanceRecordEntity): Promise<number | null> {
    if (!record.firstClockInAt) {
      return null;
    }

    const version = record.policyVersionId
      ? await this.policyVersions.findOne({ where: { id: record.policyVersionId } })
      : null;

    if (!version) {
      return null;
    }

    const timezone = await this.settings.timezone();
    const minutes = compareClockMinute(
      businessTime(timezone, record.firstClockInAt),
      version.bufferUntil,
    );

    // Already whole minutes past the threshold minute, so nothing to divide or round: with
    // late after 08:45, an arrival anywhere in 08:46 is one minute late and not two.
    return minutes > 0 ? minutes : null;
  }

  /**
   * Lateness across one month, for any month there are records for.
   *
   * Reads history and holds no state, so a month asked about years from now answers exactly
   * what it would have answered at the time. Attendance records are never deleted -- the only
   * thing swept on a schedule is the *notification* about a clock-in, not the clock-in -- so
   * "March last year" stays answerable indefinitely.
   *
   * Only employees with at least one late day are returned. A report where twenty-eight of
   * thirty rows read zero buries the two that matter.
   */
  async lateReport(month: string): Promise<LateReport> {
    // `month` is validated as `YYYY-MM` by the DTO, so the arithmetic below is safe.
    const monthStart = `${month}-01`;
    const monthEnd = lastDayOfMonth(month);

    const records = await this.records.find({
      where: {
        attendanceDate: Between(monthStart, monthEnd),
        attendanceStatus: AttendanceStatus.LATE,
      },
      relations: { user: { department: true, designation: true } },
      order: { attendanceDate: 'ASC' },
    });

    // Policy versions are fetched once for the whole month rather than per record: a month of
    // late arrivals references only a handful of versions, and one query beats fifty.
    const versionIds = [
      ...new Set(
        records.flatMap((record) => (record.policyVersionId ? [record.policyVersionId] : [])),
      ),
    ];
    const versions = versionIds.length
      ? await this.policyVersions.find({ where: { id: In(versionIds) } })
      : [];
    const versionById = new Map(versions.map((version) => [version.id, version]));
    const timezone = await this.settings.timezone();

    const byUser = new Map<string, LateReportRow>();

    for (const record of records) {
      if (!record.user) {
        continue;
      }

      const row = byUser.get(record.userId) ?? {
        employee: toPersonSummary(record.user),
        lateDays: 0,
        dates: [],
        totalMinutesLate: 0,
      };

      row.lateDays += 1;
      row.dates.push(record.attendanceDate);

      const version = record.policyVersionId ? versionById.get(record.policyVersionId) : undefined;

      if (version && record.firstClockInAt) {
        // From "Late after", not "Last arrival", and to the minute -- the same calculation as
        // the daily card, which it has to be, or a month's total would disagree with the days
        // that make it up.
        const minutes = compareClockMinute(
          businessTime(timezone, record.firstClockInAt),
          version.bufferUntil,
        );
        row.totalMinutesLate += minutes > 0 ? minutes : 0;
      }

      byUser.set(record.userId, row);
    }

    const items = [...byUser.values()].sort(
      // Worst first, and ties broken by name so the order is stable between requests.
      (a, b) => b.lateDays - a.lateDays || a.employee.fullName.localeCompare(b.employee.fullName),
    );

    return {
      month,
      monthLabel: new Date(`${monthStart}T12:00:00Z`).toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }),
      items,
      totalLateDays: items.reduce((total, row) => total + row.lateDays, 0),
    };
  }

  /** An HR correction. Recalculates worked time and clears the review flag. */
  async correct(
    recordId: string,
    changes: { firstClockInAt?: Date; lastClockOutAt?: Date; note?: string },
    actorUserId: string,
  ): Promise<AttendanceDay> {
    const record = await this.records.findOne({ where: { id: recordId } });

    if (!record) {
      throw new NotFoundException('Attendance record not found.');
    }

    await this.records.update(
      { id: recordId },
      {
        ...(changes.firstClockInAt ? { firstClockInAt: changes.firstClockInAt } : {}),
        ...(changes.lastClockOutAt ? { lastClockOutAt: changes.lastClockOutAt } : {}),
        ...(changes.note === undefined ? {} : { note: changes.note }),
        requiresReview: false,
      },
    );

    await this.audit.record({
      actorUserId,
      action: AuditAction.ATTENDANCE_CORRECTED,
      entityType: 'attendance_record',
      entityId: recordId,
      oldValues: {
        firstClockInAt: record.firstClockInAt?.toISOString() ?? null,
        lastClockOutAt: record.lastClockOutAt?.toISOString() ?? null,
      },
      newValues: {
        firstClockInAt: changes.firstClockInAt?.toISOString() ?? null,
        lastClockOutAt: changes.lastClockOutAt?.toISOString() ?? null,
      },
    });

    return toAttendanceDay(await this.records.findOneOrFail({ where: { id: recordId } }));
  }

  /**
   * Sets the time somebody clocked in on a day, on their behalf.
   *
   * For HR, or whoever holds the capability: a badge forgotten at the door, a phone that
   * would not connect. The day is judged again against the rules in force *that* day, so
   * moving 9:40 to 9:05 turns a late arrival into an on-time one exactly as if they had
   * clocked in then. The first work session moves with it, so the hours worked stay true;
   * a day with nothing recorded gets its clock-in and no hours, which the employee's own
   * clock-out -- or a later correction -- completes.
   *
   * No reason is asked for, by request. The audit log keeps the before and after, and who.
   */
  async adjustClockIn(
    userId: string,
    date: string,
    time: string,
    actorUserId: string,
  ): Promise<AttendanceDay> {
    const timezone = await this.settings.timezone();
    const today = businessDate(timezone);

    if (date > today) {
      throw new BadRequestException({
        code: 'CLOCK_IN_IN_FUTURE',
        message: 'A clock-in can be adjusted for today or an earlier day only.',
      });
    }

    const at = instantAt(date, time, timezone);

    if (at.getTime() > Date.now()) {
      throw new BadRequestException({
        code: 'CLOCK_IN_IN_FUTURE',
        message: 'That time has not come yet today.',
      });
    }

    // 404 for somebody who does not exist or has been removed, before anything is written.
    const user = await this.users.getById(userId);

    const recordId = await this.dataSource.transaction(async (manager) => {
      const record = await this.ensureRecord(manager, userId, date);
      // Taken now, before anything changes, so the audit entry says what the day was.
      const before = {
        date,
        firstClockInAt: record.firstClockInAt?.toISOString() ?? null,
        attendanceStatus: record.attendanceStatus,
      };
      const sessions = manager.getRepository(AttendanceSessionEntity);
      const first = await sessions.findOne({
        where: { attendanceRecordId: record.id },
        order: { startedAt: 'ASC' },
      });

      // Otherwise the first session would end before it began, and its hours go negative.
      if (first?.endedAt && at.getTime() >= first.endedAt.getTime()) {
        throw new BadRequestException({
          code: 'CLOCK_IN_AFTER_CLOCK_OUT',
          message: `The clock-in has to be before the first clock-out that day, ${businessTime(timezone, first.endedAt).slice(0, 5)}.`,
        });
      }

      const policyVersion = await this.users.resolvePolicyVersion(user, date, manager);
      const attendanceStatus = policyVersion
        ? excuseFirstHalfLeave(
            classifyArrival(`${time}:00`, policyVersion.onTimeUntil, policyVersion.bufferUntil),
            await this.hasApprovedFirstHalfLeave(manager, user.id, date),
          )
        : null;

      await manager.getRepository(AttendanceRecordEntity).update(
        { id: record.id },
        {
          firstClockInAt: at,
          policyVersionId: policyVersion?.id ?? null,
          attendanceStatus,
          requiresReview: false,
        },
      );

      if (first) {
        await sessions.update({ id: first.id }, { startedAt: at });
      }

      await this.recalculate(manager, record.id);

      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.ATTENDANCE_CORRECTED,
          entityType: 'attendance_record',
          entityId: record.id,
          oldValues: before,
          newValues: { date, firstClockInAt: at.toISOString(), attendanceStatus },
        },
        manager,
      );

      return record.id;
    });

    return toAttendanceDay(await this.records.findOneOrFail({ where: { id: recordId } }));
  }

  /** Days flagged for HR because the system had to close a session left open. */
  async needingReview(): Promise<AttendanceDay[]> {
    const records = await this.records.find({
      where: { requiresReview: true },
      order: { attendanceDate: 'DESC' },
    });

    return records.map(toAttendanceDay);
  }

  /**
   * Closes any session still open from an earlier business date.
   *
   * Someone who forgets to clock out must not be blocked from starting the next day, but
   * the guessed clock-out must not pass as fact either -- so the day is flagged for HR
   * and the closure is recorded as `SYSTEM` in both the session and the audit trail.
   */
  private async closeStaleSessions(
    manager: EntityManager,
    userId: string,
    today: string,
    actorUserId: string,
  ): Promise<void> {
    const sessions = manager.getRepository(AttendanceSessionEntity);
    const stale = await sessions.find({
      where: { userId, endedAt: IsNull() },
      relations: { attendanceRecord: true },
    });
    const expired = stale.filter((session) => session.attendanceRecord.attendanceDate < today);

    for (const session of expired) {
      await sessions.update(
        { id: session.id },
        { endedAt: new Date(), endedSource: AttendanceSource.SYSTEM },
      );
      await manager
        .getRepository(AttendanceRecordEntity)
        .update({ id: session.attendanceRecordId }, { requiresReview: true });
      await this.recalculate(manager, session.attendanceRecordId);
      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.ATTENDANCE_AUTO_CLOSED,
          entityType: 'attendance_session',
          entityId: session.id,
          newValues: { attendanceDate: session.attendanceRecord.attendanceDate },
        },
        manager,
      );

      this.logger.warn(
        `Auto-closed session ${session.id} left open on ${session.attendanceRecord.attendanceDate}`,
      );
    }
  }

  private async ensureRecord(
    manager: EntityManager,
    userId: string,
    attendanceDate: string,
  ): Promise<AttendanceRecordEntity> {
    const records = manager.getRepository(AttendanceRecordEntity);
    const existing = await records.findOne({ where: { userId, attendanceDate } });

    if (existing) {
      return existing;
    }

    return records.save(records.create({ userId, attendanceDate }));
  }

  /**
   * Recomputes the day from its sessions.
   *
   * Worked time is the sum of completed sessions, never `lastClockOut - firstClockIn`,
   * so a lunch break between two sessions is not counted as work.
   */
  private async recalculate(manager: EntityManager, recordId: string): Promise<void> {
    const sessions = await manager
      .getRepository(AttendanceSessionEntity)
      .find({ where: { attendanceRecordId: recordId } });

    const completed = sessions.filter((session) => session.endedAt !== null);
    const lastClockOutAt = completed.reduce<Date | null>(
      (latest, session) =>
        !latest || (session.endedAt && session.endedAt > latest) ? session.endedAt : latest,
      null,
    );

    await manager.getRepository(AttendanceRecordEntity).update(
      { id: recordId },
      {
        lastClockOutAt,
        totalWorkSeconds: completed.reduce(
          (total, session) => total + elapsedSeconds(session.startedAt, session.endedAt),
          0,
        ),
      },
    );
  }

  /**
   * Whether the employee has approved leave for the first half of this date.
   *
   * Read through the caller's transaction. Only approved leave counts: a pending or refused
   * half day does not excuse a late arrival.
   */
  private async hasApprovedFirstHalfLeave(
    manager: EntityManager,
    userId: string,
    date: string,
  ): Promise<boolean> {
    return manager.getRepository(LeaveRequestDayEntity).exists({
      where: {
        leaveDate: date,
        leaveRequest: {
          userId,
          status: LeaveRequestStatus.APPROVED,
          halfDayPeriod: HalfDayPeriod.FIRST_HALF,
        },
      },
    });
  }

  /** Leave type name for one user on one date, when they have approved leave that day. */
  private async leaveTypeNameOn(userId: string, date: string): Promise<string | null> {
    return (await this.leaveTypeNamesOn(date, userId)).get(userId) ?? null;
  }

  /** Leave type names by user id for everyone on approved leave on a date. */
  private async leaveTypeNamesOn(date: string, userId?: string): Promise<Map<string, string>> {
    const days = await this.leaveDays.find({
      where: {
        leaveDate: date,
        leaveRequest: {
          status: LeaveRequestStatus.APPROVED,
          ...(userId ? { userId } : {}),
        },
      },
      relations: { leaveRequest: { leaveType: true } },
    });

    return new Map(
      days
        // A weekend inside a leave span is not itself leave.
        .filter((day) => Number(day.dayFraction) > 0)
        .map((day) => [day.leaveRequest.userId, day.leaveRequest.leaveType.name]),
    );
  }
}

/**
 * ON_TIME through the last-arrival minute, BUFFER through the late-after minute, LATE from
 * the minute after that.
 *
 * Both thresholds include the minute they name, and both are read to the minute. With last
 * arrival 08:30 and late after 08:45: 08:30 is on time, the grace period begins at 08:31,
 * 08:45 is still inside it, and lateness starts at 08:46.
 *
 * That is what a threshold means to the person it is written for -- a clock reading 08:45
 * does not say how many seconds have passed, and nobody arriving on that minute thinks they
 * are late. Compared to the second, every arrival in the first minute of a band fell into the
 * next one: 08:30:20 lost its on-time status twenty seconds in, and 08:45:30 was recorded
 * LATE by half a minute against a policy whose own wording granted 08:45.
 */
export function classifyArrival(
  clockInTime: string,
  onTimeUntil: string,
  bufferUntil: string,
): AttendanceStatus {
  if (compareClockMinute(clockInTime, onTimeUntil) <= 0) {
    return AttendanceStatus.ON_TIME;
  }

  return compareClockMinute(clockInTime, bufferUntil) <= 0
    ? AttendanceStatus.BUFFER
    : AttendanceStatus.LATE;
}

/**
 * An arrival on a day the employee has approved leave for the first half.
 *
 * They were not expected in the morning, so arriving after the morning thresholds is not
 * lateness: the day is recorded as on time rather than BUFFER or LATE, and so costs nothing
 * on the attendance score. Any other day is classified exactly as before.
 */
export function excuseFirstHalfLeave(
  status: AttendanceStatus,
  approvedFirstHalfLeave: boolean,
): AttendanceStatus {
  if (
    approvedFirstHalfLeave &&
    (status === AttendanceStatus.BUFFER || status === AttendanceStatus.LATE)
  ) {
    return AttendanceStatus.ON_TIME;
  }

  return status;
}

/**
 * The last calendar day of a `YYYY-MM` month, as `YYYY-MM-DD`.
 *
 * Day 0 of the *next* month is the last day of this one, which is how February gets 28 or 29
 * without a leap-year rule written here. Built in UTC so a server's own timezone cannot shift
 * the boundary onto a neighbouring day.
 */
function lastDayOfMonth(month: string): string {
  const [year = '1970', index = '01'] = month.split('-');
  const end = new Date(Date.UTC(Number(year), Number(index), 0));

  return end.toISOString().slice(0, 10);
}

/** Seconds worked in a session, counting an open one up to now. */
function elapsedSeconds(startedAt: Date, endedAt: Date | null): number {
  return Math.max(0, Math.floor(((endedAt ?? new Date()).getTime() - startedAt.getTime()) / 1000));
}

function toAttendanceDay(record: AttendanceRecordEntity): AttendanceDay {
  return {
    id: record.id,
    attendanceDate: record.attendanceDate,
    firstClockInAt: record.firstClockInAt?.toISOString() ?? null,
    lastClockOutAt: record.lastClockOutAt?.toISOString() ?? null,
    attendanceStatus: record.attendanceStatus,
    totalWorkSeconds: record.totalWorkSeconds,
    requiresReview: record.requiresReview,
    note: record.note,
    // Attached by the series, which knows about marks and leave requests; a bare record does not.
    unauthorizedAbsence: null,
  };
}

/** Which attendance policy applies to somebody: their own, or the organisation's default. */
function policyIdOf(
  employee: Pick<UserEntity, 'attendancePolicyId'>,
  defaultPolicyId: string | null,
): string {
  // Empty string for "no policy at all", which matches nothing in the map and leaves the
  // caller on its own fallback. A nullable key would only move the check to every lookup.
  return employee.attendancePolicyId ?? defaultPolicyId ?? '';
}

/**
 * How many minutes past their own "late after" somebody arrived, or null.
 *
 * Measured from the threshold lateness begins at rather than from the shift start, so the
 * grace period the policy grants is not charged back -- the same figure the employee sees on
 * their own card and HR sees on the late panel. Three readers of one calculation.
 */
function minutesPastThreshold(
  record: AttendanceRecordEntity | null,
  version: AttendancePolicyVersionEntity | null,
  timezone: string,
): number | null {
  if (!record?.firstClockInAt || !version) {
    return null;
  }

  const minutes = compareClockMinute(
    businessTime(timezone, record.firstClockInAt),
    version.bufferUntil,
  );

  return minutes > 0 ? minutes : null;
}

/**
 * One person's month, scored. The counting and the arithmetic both live in one place.
 *
 * `score` is after any administrator override; `calculatedScore` is the calculation alone,
 * and the two are the same number whenever nothing was overridden.
 */
export function toScore(
  employee: ReturnType<typeof toPersonSummary>,
  month: string,
  days: AttendanceDay[],
  from: string,
  overrides: DeductionOverrides = NO_OVERRIDES,
): AttendanceScore {
  const counts = countMonth(days);
  const breakdown = applyAdjustments(
    SCORE_CRITERIA.ATTENDANCE,
    attendanceCriteria(counts),
    overrides,
    { starting: STARTING_SCORE, minimum: MINIMUM_SCORE },
  );
  const excess = countOf(breakdown, 'EXCESS_LATE');

  return {
    employee,
    month,
    ...breakdown,
    // The counts the score reports are after any correction, so a card never says "1
    // unauthorised absence" beside a score an administrator has cleared of it. A corrected
    // excess moves the late total by the same amount: the allowance is still spent first.
    lateCount: Math.max(0, counts.lateCount + excess - excessLateCount(counts.lateCount)),
    excessLateCount: excess,
    unauthorizedAbsenceCount: countOf(breakdown, 'UNAUTHORIZED_ABSENCE'),
    freeLateAllowance: FREE_LATE_ARRIVALS,
    countedFrom: from,
  };
}

/**
 * An instant as the office's own clock reads it, to the minute.
 *
 * Minutes, not seconds, and not the instant: a spreadsheet column showing
 * `2026-09-23T05:39:19.236Z` is a date-time Excel cannot fit at its default width, and what
 * it shows instead is `#####`. Five characters fit anywhere, and nobody reading an
 * attendance sheet wants the seconds.
 */
function clockLabel(timezone: string, at: string | null): string | null {
  return at ? businessTime(timezone, new Date(at)).slice(0, 5) : null;
}
