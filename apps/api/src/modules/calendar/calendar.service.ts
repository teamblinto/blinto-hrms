import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import type { CalendarEntry, CompanyEvent, LifecycleStatus, PaginatedResponse } from '@repo/types';
import { Repository } from 'typeorm';

import { businessDate, datesBetween, isoWeekday } from '../../common/time/business-date';
import { lifecycleCondition, lifecycleOf } from '../../common/time/lifecycle';
import {
  AttendancePolicyEntity,
  AttendancePolicyVersionEntity,
  CompanyEventEntity,
  DepartmentEntity,
  HolidayEntity,
  LeaveRequestEntity,
  UserEntity,
} from '../../database/entities';
import { AudienceScope, LeaveRequestStatus, UserStatus } from '../../database/enums';
import { AuditAction, AuditService } from '../audit/audit.service';
import { NotificationEvent } from '../notifications/notification-events';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { toPersonSummary } from '../users/user.mapper';

/** Colours for the kinds that have no configurable colour of their own. */
const HOLIDAY_COLOR = '#e8590c';
/*
 * Deliberately the quietest colour on the calendar.
 *
 * A weekend is the absence of work rather than an event, and it recurs every week -- so it
 * has to be legible without competing with the holiday, leave, and event entries that
 * somebody is actually looking for. The client renders it as a shaded cell rather than a
 * chip for the same reason.
 */
const WEEKEND_COLOR = '#94a3b8';
const COMPANY_EVENT_COLOR = '#1a1a1a';
const ANNIVERSARY_COLOR = '#7048e8';

export interface CalendarRange {
  from: string;
  to: string;
}

export interface CalendarReader {
  userId: string;
  /** Holds `event:manage`: sees every event whatever its audience, and may edit them. */
  managesEvents: boolean;
  /** Holds `leave:read:any`: sees which kind of leave a colleague is on, not only that they are. */
  readsAnyLeave: boolean;
  departmentId: string | null;
}

export interface ListCompanyEventsQuery {
  page: number;
  pageSize: number;
  /** Only events in these lifecycle states. Absent means all of them. */
  lifecycle?: readonly LifecycleStatus[];
}

export interface CompanyEventInput {
  title: string;
  description: string | null;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  location: string | null;
  visibilityScope: AudienceScope;
  departmentId: string | null;
}

/**
 * The shared calendar, assembled from the systems that already own each fact.
 *
 * Four kinds of entry appear on it and only one of them is stored here. Approved leave is
 * read from `leave_requests`, public holidays from `holidays`, and work anniversaries are
 * computed from each employee's joining date; only company events have a table. Nothing is
 * copied, so an approved leave shows up and a cancelled one disappears with no
 * synchronisation step that could fail or be forgotten.
 */
@Injectable()
export class CalendarService {
  constructor(
    @InjectRepository(CompanyEventEntity)
    private readonly events: Repository<CompanyEventEntity>,
    @InjectRepository(LeaveRequestEntity)
    private readonly leaveRequests: Repository<LeaveRequestEntity>,
    @InjectRepository(HolidayEntity)
    private readonly holidays: Repository<HolidayEntity>,
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    @InjectRepository(DepartmentEntity)
    private readonly departments: Repository<DepartmentEntity>,
    @InjectRepository(AttendancePolicyVersionEntity)
    private readonly policyVersions: Repository<AttendancePolicyVersionEntity>,
    @InjectRepository(AttendancePolicyEntity)
    private readonly policies: Repository<AttendancePolicyEntity>,
    private readonly settings: OrganizationSettingsService,
    private readonly audit: AuditService,
    private readonly bus: EventEmitter2,
  ) {}

  /** Everything visible to this reader that overlaps the range, ordered by date. */
  async entries(range: CalendarRange, reader: CalendarReader): Promise<CalendarEntry[]> {
    const [leave, holidays, events, anniversaries, weekends] = await Promise.all([
      this.leaveEntries(range, reader),
      this.holidayEntries(range),
      this.eventEntries(range, reader),
      this.anniversaryEntries(range),
      this.weekendEntries(range),
    ]);

    return [...leave, ...holidays, ...events, ...anniversaries, ...weekends].sort(byDateThenTitle);
  }

  /** The next few entries from today onwards, for the dashboard feed. */
  async upcoming(limit: number, reader: CalendarReader): Promise<CalendarEntry[]> {
    const today = businessDate(await this.settings.timezone());
    const horizon = addDays(today, 60);
    const entries = await this.entries({ from: today, to: horizon }, reader);

    return (
      entries
        // Weekends are excluded here and only here. Over a sixty-day horizon they are
        // roughly seventeen entries, all of them predictable, and they would push the
        // holidays and events this feed exists to surface off the end of a short list.
        .filter((entry) => entry.kind !== 'WEEKEND')
        .slice(0, limit)
    );
  }

  /* ---------------------------------------------------------------- *
   * Sources
   * ---------------------------------------------------------------- */

  /**
   * Approved leave, as one entry per request.
   *
   * The leave *type* is withheld from colleagues. The design's chip reads
   * "Imran (Sick Leave)", which would tell all thirty employees that a named individual
   * was ill; a calendar only has to answer who is away, so everyone except HR,
   * administrators, and the person themselves sees "Imran (Leave)". The colour still
   * distinguishes the type for managers without labelling it for anyone else.
   */
  private async leaveEntries(
    range: CalendarRange,
    reader: CalendarReader,
  ): Promise<CalendarEntry[]> {
    const rows = await this.leaveRequests
      .createQueryBuilder('request')
      .leftJoinAndSelect('request.user', 'user')
      .leftJoinAndSelect('user.department', 'userDepartment')
      .leftJoinAndSelect('user.designation', 'userDesignation')
      .leftJoinAndSelect('request.leaveType', 'leaveType')
      .where('request.status = :status', { status: LeaveRequestStatus.APPROVED })
      .andWhere('request.start_date <= :to AND request.end_date >= :from', range)
      .getMany();

    const seesTypes = reader.readsAnyLeave;

    return rows.map((row) => {
      const person = row.user ? toPersonSummary(row.user) : null;
      const ownRecord = row.userId === reader.userId;
      const label = seesTypes || ownRecord ? (row.leaveType?.name ?? 'Leave') : 'Leave';

      return {
        id: `leave:${row.id}`,
        kind: 'LEAVE' as const,
        title: `${person?.firstName ?? 'Employee'} (${label})`,
        startDate: row.startDate,
        endDate: row.endDate,
        startTime: null,
        endTime: null,
        location: null,
        // A colleague's stated reason is theirs, not the calendar's to publish.
        description: seesTypes || ownRecord ? row.reason : null,
        color: row.leaveType?.color ?? '#0048b5',
        audienceLabel: null,
        person,
        sourceId: row.id,
        // Leave is edited through the leave workflow, which maintains balances.
        editable: false,
      };
    });
  }

  /**
   * The non-working days in the range, one entry each.
   *
   * Derived rather than stored, from the working days on the attendance policy version in
   * force on each individual date. That per-date resolution is the whole point: when the
   * weekend moves from Saturday-Sunday to Friday-Saturday in July, June still shows
   * Saturdays and Sundays off and August shows Fridays and Saturdays, because each date is
   * answered by the rules that actually applied to it.
   *
   * The organisation's default policy, not each employee's. The calendar is a shared view,
   * and a per-reader weekend would make one person's calendar disagree with another's about
   * which days the office was open.
   */
  private async weekendEntries(range: CalendarRange): Promise<CalendarEntry[]> {
    const policy = await this.policies.findOne({ where: { isDefault: true, isActive: true } });

    if (!policy) {
      // No policy at all means nothing is known about the working week, and inventing
      // Monday-to-Friday here would put wrong days on the calendar with real confidence.
      return [];
    }

    // Every version overlapping the range, in one query rather than one per date.
    const versions = await this.policyVersions
      .createQueryBuilder('version')
      .where('version.policy_id = :policyId', { policyId: policy.id })
      .andWhere('version.effective_from <= :to', { to: range.to })
      .andWhere('(version.effective_to IS NULL OR version.effective_to > :from)', {
        from: range.from,
      })
      .orderBy('version.effective_from', 'DESC')
      .addOrderBy('version.version', 'DESC')
      .getMany();

    return nonWorkingDatesIn(range, versions).map(({ date, policyVersionId }) => ({
      id: `weekend:${date}`,
      // The version that decided it, following the convention the other derived kind
      // uses: an anniversary names the employee it came from.
      sourceId: policyVersionId,
      kind: 'WEEKEND' as const,
      title: 'Weekend',
      description: null,
      startDate: date,
      endDate: date,
      startTime: null,
      endTime: null,
      location: null,
      person: null,
      audienceLabel: null,
      color: WEEKEND_COLOR,
      editable: false,
    }));
  }

  private async holidayEntries(range: CalendarRange): Promise<CalendarEntry[]> {
    const rows = await this.holidays
      .createQueryBuilder('holiday')
      .where('holiday.is_active = true')
      .andWhere('holiday.holiday_date BETWEEN :from AND :to', range)
      .getMany();

    return rows.map((row) => ({
      id: `holiday:${row.id}`,
      kind: 'HOLIDAY' as const,
      title: row.name,
      startDate: row.holidayDate,
      endDate: row.holidayDate,
      startTime: null,
      endTime: null,
      location: null,
      description: row.description,
      color: HOLIDAY_COLOR,
      audienceLabel: 'All Employees',
      person: null,
      sourceId: row.id,
      // Holidays are configuration that leave counting also reads, so they are edited
      // where that meaning is owned rather than from the calendar.
      editable: false,
    }));
  }

  private async eventEntries(
    range: CalendarRange,
    reader: CalendarReader,
  ): Promise<CalendarEntry[]> {
    const builder = this.events
      .createQueryBuilder('event')
      .leftJoinAndSelect('event.department', 'department')
      .where('event.cancelled_at IS NULL')
      .andWhere('event.start_date <= :to AND event.end_date >= :from', range);

    if (!reader.managesEvents) {
      builder.andWhere('(event.visibility_scope = :all OR event.department_id = :departmentId)', {
        all: AudienceScope.ALL,
        departmentId: reader.departmentId,
      });
    }

    const rows = await builder.getMany();
    const editable = reader.managesEvents;

    return rows.map((row) => ({
      id: `event:${row.id}`,
      kind: 'COMPANY_EVENT' as const,
      title: row.title,
      startDate: row.startDate,
      endDate: row.endDate,
      startTime: row.startTime,
      endTime: row.endTime,
      location: row.location,
      description: row.description,
      color: COMPANY_EVENT_COLOR,
      audienceLabel: row.department?.name ?? 'All Departments',
      person: null,
      sourceId: row.id,
      editable,
    }));
  }

  /**
   * Work anniversaries, computed rather than stored.
   *
   * The dashboard feed in the design shows "Rafsan's 3rd Work Anniversary", which is
   * entirely a function of `joined_on` and the year being viewed. A table would mean
   * someone remembering to create thirty rows every January, and every anniversary missed
   * would be a row nobody wrote.
   */
  private async anniversaryEntries(range: CalendarRange): Promise<CalendarEntry[]> {
    const rows = await this.users.find({
      where: { status: UserStatus.ACTIVE },
      relations: { department: true, designation: true },
    });

    const entries: CalendarEntry[] = [];

    for (const user of rows) {
      if (!user.joinedOn) {
        continue;
      }

      // A range can span a year boundary, so each year it touches is checked.
      for (let year = yearOf(range.from); year <= yearOf(range.to); year += 1) {
        const date = anniversaryIn(user.joinedOn, year);

        if (!date || date < range.from || date > range.to) {
          continue;
        }

        const years = year - yearOf(user.joinedOn);
        const person = toPersonSummary(user);

        entries.push({
          id: `anniversary:${user.id}:${String(year)}`,
          kind: 'ANNIVERSARY',
          title: `${person.firstName}'s ${ordinal(years)} Work Anniversary`,
          startDate: date,
          endDate: date,
          startTime: null,
          endTime: null,
          location: null,
          description: `${person.fullName} joined ${String(years)} ${years === 1 ? 'year' : 'years'} ago.`,
          color: ANNIVERSARY_COLOR,
          audienceLabel: 'All Employees',
          person,
          sourceId: user.id,
          editable: false,
        });
      }
    }

    return entries;
  }

  /* ---------------------------------------------------------------- *
   * Company events
   * ---------------------------------------------------------------- */

  async createEvent(input: CompanyEventInput, actorUserId: string): Promise<CompanyEvent> {
    await this.assertDepartmentExists(input.departmentId);

    const saved = await this.events.save(
      this.events.create({ ...input, createdById: actorUserId }),
    );

    await this.audit.record({
      actorUserId,
      action: AuditAction.EVENT_CREATED,
      entityType: 'company_event',
      entityId: saved.id,
      newValues: { title: saved.title, startDate: saved.startDate },
    });

    this.bus.emit(NotificationEvent.EVENT_CREATED, {
      eventId: saved.id,
      title: saved.title,
      startDate: saved.startDate,
      visibilityScope: saved.visibilityScope,
      departmentId: saved.departmentId,
      actorUserId,
    });

    return this.reloadEvent(saved.id);
  }

  async updateEvent(
    id: string,
    input: Partial<CompanyEventInput>,
    actorUserId: string,
  ): Promise<CompanyEvent> {
    const existing = await this.requireEvent(id);
    const visibilityScope = input.visibilityScope ?? existing.visibilityScope;
    const departmentId =
      input.departmentId === undefined ? existing.departmentId : input.departmentId;

    // Moving a single-day event carries its end along, so that changing only the start
    // does not leave the end behind and trip the date-order constraint. A multi-day event
    // keeps its span: shrinking it to one day would be a silent change nobody asked for.
    const startDate = input.startDate ?? existing.startDate;
    const endDate =
      input.endDate ??
      (input.startDate !== undefined && existing.startDate === existing.endDate
        ? input.startDate
        : existing.endDate);

    if (endDate < startDate) {
      throw new BadRequestException('The end date cannot fall before the start date.');
    }

    await this.assertDepartmentExists(departmentId);
    await this.events.update(
      { id },
      {
        ...input,
        startDate,
        endDate,
        visibilityScope,
        departmentId: visibilityScope === AudienceScope.ALL ? null : departmentId,
      },
    );

    await this.audit.record({
      actorUserId,
      action: AuditAction.EVENT_UPDATED,
      entityType: 'company_event',
      entityId: id,
      oldValues: { title: existing.title, startDate: existing.startDate },
      newValues: { title: input.title ?? existing.title },
    });

    return this.reloadEvent(id);
  }

  /** Cancels rather than deletes, so an event people already saw leaves a trace. */
  async cancelEvent(id: string, actorUserId: string): Promise<void> {
    const existing = await this.requireEvent(id);

    await this.events.update({ id }, { cancelledAt: new Date() });
    await this.audit.record({
      actorUserId,
      action: AuditAction.EVENT_CANCELLED,
      entityType: 'company_event',
      entityId: id,
      oldValues: { title: existing.title },
    });

    // Told to whoever could see it, since they may have planned around it.
    this.bus.emit(NotificationEvent.EVENT_CANCELLED, {
      eventId: id,
      title: existing.title,
      startDate: existing.startDate,
      visibilityScope: existing.visibilityScope,
      departmentId: existing.departmentId,
      actorUserId,
    });
  }

  async findEvent(id: string): Promise<CompanyEvent> {
    return this.reloadEvent((await this.requireEvent(id)).id);
  }

  /**
   * Company events visible to this reader, by lifecycle, a page at a time.
   *
   * The history view and the dashboard both read this, so "past" is decided once, in the
   * database, against the organisation's today. A list of what is still to come reads
   * soonest first; any list that includes the past reads newest first, which is how a
   * history is read. Cancelled events are left out, as they are from the calendar.
   */
  async listEvents(
    query: ListCompanyEventsQuery,
    reader: CalendarReader,
  ): Promise<PaginatedResponse<CompanyEvent>> {
    const today = businessDate(await this.settings.timezone());
    const builder = this.events
      .createQueryBuilder('event')
      .leftJoinAndSelect('event.department', 'department')
      .leftJoinAndSelect('event.createdBy', 'createdBy')
      .where('event.cancelled_at IS NULL');

    if (!reader.managesEvents) {
      builder.andWhere('(event.visibility_scope = :all OR event.department_id = :departmentId)', {
        all: AudienceScope.ALL,
        departmentId: reader.departmentId,
      });
    }

    if (query.lifecycle?.length) {
      builder
        .andWhere(
          lifecycleCondition(query.lifecycle, { start: 'event.start_date', end: 'event.end_date' }),
        )
        .setParameter('today', today);
    }

    const direction = query.lifecycle?.length && !query.lifecycle.includes('PAST') ? 'ASC' : 'DESC';
    const [rows, total] = await builder
      .orderBy('event.startDate', direction)
      .addOrderBy('event.startTime', direction, direction === 'ASC' ? 'NULLS FIRST' : 'NULLS LAST')
      .addOrderBy('event.title', 'ASC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize)
      .getManyAndCount();

    return {
      items: rows.map((row) => toCompanyEvent(row, today)),
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  private async requireEvent(id: string): Promise<CompanyEventEntity> {
    const existing = await this.events.findOne({ where: { id } });

    if (!existing || existing.cancelledAt) {
      throw new NotFoundException('Event not found.');
    }

    return existing;
  }

  private async reloadEvent(id: string): Promise<CompanyEvent> {
    return toCompanyEvent(
      await this.events.findOneOrFail({
        where: { id },
        relations: { department: true, createdBy: true },
      }),
      businessDate(await this.settings.timezone()),
    );
  }

  private async assertDepartmentExists(departmentId: string | null): Promise<void> {
    if (!departmentId) {
      return;
    }

    if (!(await this.departments.existsBy({ id: departmentId, isActive: true }))) {
      throw new NotFoundException('Department not found.');
    }
  }
}

function byDateThenTitle(left: CalendarEntry, right: CalendarEntry): number {
  return left.startDate === right.startDate
    ? left.title.localeCompare(right.title)
    : left.startDate.localeCompare(right.startDate);
}

function yearOf(date: string): number {
  return Number(date.slice(0, 4));
}

/** Just enough of a policy version to decide which days it treats as working days. */
export interface WorkingWeekWindow {
  id: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  workingDays: number[];
}

/** A non-working date, and the policy version that made it one. */
export interface NonWorkingDay {
  date: string;
  policyVersionId: string;
}

/**
 * Which dates in the range are not working days.
 *
 * Kept pure and exported for the same reason as the anniversary helpers below: the rule is
 * fiddly at the boundaries and a test should be able to state a policy change and a range
 * without standing up a database.
 *
 * `windows` must be sorted with the latest `effectiveFrom` first, which is what the query
 * asks for. The first window whose span contains a date wins, and a version covers a date
 * while `effectiveFrom <= date < effectiveTo` -- so the changeover date itself belongs to
 * the incoming version, matching how a new version records the outgoing one's end.
 *
 * A date no window covers yields nothing rather than a guess. Assuming Monday-to-Friday
 * would draw a weekend the organisation never had.
 */
export function nonWorkingDatesIn(
  range: { from: string; to: string },
  windows: readonly WorkingWeekWindow[],
): NonWorkingDay[] {
  const days: NonWorkingDay[] = [];

  for (const date of datesBetween(range.from, range.to)) {
    const window = windows.find(
      (candidate) =>
        candidate.effectiveFrom <= date &&
        (candidate.effectiveTo === null || candidate.effectiveTo > date),
    );

    if (window && !window.workingDays.includes(isoWeekday(date))) {
      days.push({ date, policyVersionId: window.id });
    }
  }

  return days;
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);

  return value.toISOString().slice(0, 10);
}

/**
 * The anniversary of `joinedOn` falling in `year`, or null when it does not exist.
 *
 * Someone who joined on 29 February has no anniversary in a common year. Returning null
 * rather than silently sliding the date to the 28th or the 1st of March keeps the calendar
 * from inventing a day that is not actually the anniversary.
 */
export function anniversaryIn(joinedOn: string, year: number): string | null {
  const [joinYear, month, day] = joinedOn.split('-');

  if (!joinYear || !month || !day || year <= Number(joinYear)) {
    return null;
  }

  const candidate = `${String(year)}-${month}-${day}`;
  const parsed = new Date(`${candidate}T00:00:00Z`);

  // A non-existent date rolls forward when parsed, which is how 29 February is detected.
  return parsed.toISOString().slice(0, 10) === candidate ? candidate : null;
}

export function ordinal(value: number): string {
  const remainderOfTen = value % 10;
  const remainderOfHundred = value % 100;

  if (remainderOfTen === 1 && remainderOfHundred !== 11) return `${String(value)}st`;
  if (remainderOfTen === 2 && remainderOfHundred !== 12) return `${String(value)}nd`;
  if (remainderOfTen === 3 && remainderOfHundred !== 13) return `${String(value)}rd`;

  return `${String(value)}th`;
}

function toCompanyEvent(row: CompanyEventEntity, today: string): CompanyEvent {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    startDate: row.startDate,
    endDate: row.endDate,
    startTime: row.startTime,
    endTime: row.endTime,
    location: row.location,
    visibilityScope: row.visibilityScope,
    departmentId: row.departmentId,
    audienceLabel: row.department?.name ?? 'All Departments',
    lifecycle: lifecycleOf(row, today),
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    createdBy: row.createdBy ? toPersonSummary(row.createdBy) : null,
    createdAt: row.createdAt.toISOString(),
  };
}
