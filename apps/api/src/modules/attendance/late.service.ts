import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type Actor,
  above,
  canManage,
  canSeeTeamAttendance,
  canWarn,
  type DayRecord,
  isLate,
  isWarningOpen,
  lateStage,
  officeTimeOn,
  warnFrom,
} from '@repo/domain';
import type {
  AttendanceDay,
  AttendanceWarning,
  IsoDate,
  LateCell,
  LateOverview,
  LateRecord,
  Minutes,
  PersonRef,
  WarningEventKind,
} from '@repo/types';
import { DataSource, type EntityManager, In, IsNull, Repository } from 'typeorm';

import { FORBIDDEN, NOT_FOUND } from '../../common/actor';
import { lockPerson } from '../../common/locks';
import { businessDate } from '../../common/time/business-date';
import {
  AttendanceWarningEntity,
  AttendanceWarningEventEntity,
  type UserEntity,
} from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { DirectoryService, fullNameOf, personRef, subjectOf } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { DayRecordsService } from './day-records.service';
import { teamScope } from './team-scope';

const REQUIRED = 'This field is required.';
const fieldError = (field: string, message: string): BadRequestException =>
  new BadRequestException({ code: 'VALIDATION_FAILED', message, details: { [field]: [message] } });
const changed = (): ConflictException =>
  new ConflictException({
    code: 'WARNING_CHANGED',
    message: 'This warning has changed. Refresh and try again.',
  });

const monthOf = (d: IsoDate): string => d.slice(0, 7);

/** One person's late days this year, with the warning of this month. */
interface Late {
  user: UserEntity;
  year: DayRecord[];
  month: DayRecord[];
  warning: AttendanceWarningEntity | null;
}

/** What the Inbox needs to know about late days and warnings. */
export interface LateInbox {
  limit: number;
  mine: { date: IsoDate; n: number }[];
  warnedThisMonth: boolean;
  myWarnings: AttendanceWarning[];
  team: { person: PersonRef; count: number; last: IsoDate; due: boolean; canWarn: boolean }[];
  toDecide: AttendanceWarning[];
}

/** Late arrivals and attendance warnings (late.js). */
@Injectable()
export class LateService {
  constructor(
    @InjectRepository(AttendanceWarningEntity)
    private readonly warnings: Repository<AttendanceWarningEntity>,
    @InjectRepository(AttendanceWarningEventEntity)
    private readonly events: Repository<AttendanceWarningEventEntity>,
    private readonly dataSource: DataSource,
    private readonly settings: OrganizationSettingsService,
    private readonly directory: DirectoryService,
    private readonly dayRecords: DayRecordsService,
    private readonly audit: AuditService,
  ) {}

  /** "Late this month" and the action of the daily lists (`lateCells`). The Owner has none. */
  async cells(actor: Actor, users: readonly UserEntity[]): Promise<Map<string, LateCell>> {
    const { late, limit } = await this.load(users, 'month');

    return new Map([...late].map(([id, x]) => [id, this.cell(actor, x, limit)]));
  }

  async overview(actor: Actor): Promise<LateOverview> {
    if (!canSeeTeamAttendance(actor)) throw new ForbiddenException(FORBIDDEN);
    const today = await this.settings.today();
    const team = (await teamScope(this.directory, actor, today)).filter((u) => u.role !== 'OWNER');
    const { late, limit } = await this.load(team, 'year');
    const warnings = team.length
      ? await this.warnings.find({
          where: { userId: In(team.map((u) => u.id)) },
          order: { createdAt: 'DESC' },
        })
      : [];

    return {
      limit,
      warnFrom: warnFrom(limit),
      rows: [...late.values()]
        .map((x) => ({
          person: personRef(x.user),
          ...this.cell(actor, x, limit),
          lateThisYear: x.year.length,
          lastLateDay: x.year.at(-1)?.date ?? null,
          step: lateStage(x.month.length, limit, x.warning?.status ?? null),
          warningDue: x.month.length >= warnFrom(limit) && !x.warning,
          warningOpen: x.warning !== null && isWarningOpen(x.warning.status),
        }))
        .sort(
          (a, b) =>
            b.lateThisMonth - a.lateThisMonth ||
            b.lateThisYear - a.lateThisYear ||
            a.person.fullName.localeCompare(b.person.fullName),
        ),
      warnings: await this.wire(actor, warnings, late),
    };
  }

  /** One person's late days this year and every warning (`lateRecord`). */
  async record(actor: Actor, userId: string): Promise<LateRecord> {
    if (!canSeeTeamAttendance(actor)) throw new ForbiddenException(FORBIDDEN);
    const today = await this.settings.today();
    const user = (await teamScope(this.directory, actor, today)).find((u) => u.id === userId);
    if (!user || user.role === 'OWNER') throw new NotFoundException(NOT_FOUND);

    const from = `${today.slice(0, 4)}-01-01`;
    const { person, versions } = await this.dayRecords.loadOne(user, from, today, actor);
    const { late, limit } = await this.load([user], 'year');
    const mine = late.get(userId)!;
    const warnings = await this.warnings.find({
      where: { userId },
      order: { createdAt: 'DESC' },
    });
    const lead = await this.directory.leadOfUser(user);
    const dates = new Set(mine.year.map((r) => r.date));

    return {
      person: personRef(user),
      limit,
      warnFrom: warnFrom(limit),
      lateThisMonth: mine.month.length,
      lateThisYear: mine.year.length,
      managerName: lead ? fullNameOf(lead) : null,
      canWarn: this.mayWarn(actor, mine, limit),
      warnings: await this.wire(actor, warnings, late),
      days: person.days
        .filter((d) => dates.has(d.date))
        .map((day: AttendanceDay) => ({
          day,
          lateBy: (day.clockIn ?? 0) - officeTimeOn(versions, day.date).start,
        }))
        .reverse(),
    };
  }

  /** The signed-in person's warnings, newest first. */
  async mine(actor: Actor): Promise<AttendanceWarning[]> {
    const user = await this.directory.findActive(actor.id);
    const warnings = await this.warnings.find({
      where: { userId: actor.id },
      order: { createdAt: 'DESC' },
    });
    if (!user || !warnings.length) return [];

    return this.wire(actor, warnings, null);
  }

  /** Warnings with a response that this HR person, Admin or Owner can decide. */
  async toDecide(actor: Actor): Promise<AttendanceWarning[]> {
    if (!canManage(actor)) return [];
    const rows = await this.warnings.find({
      where: { status: 'EXPLAINED' },
      order: { createdAt: 'DESC' },
    });

    return (await this.wire(actor, rows, null)).filter((w) => w.canDecide);
  }

  async issue(actor: Actor, userId: string, message: string): Promise<LateRecord> {
    if (!canManage(actor)) throw new ForbiddenException(FORBIDDEN);
    const user = await this.directory.findActive(userId);
    if (!user || user.role === 'OWNER') throw new NotFoundException(NOT_FOUND);
    if (!above(actor, subjectOf(user))) throw new ForbiddenException(FORBIDDEN);
    const text = message.trim();
    if (!text) throw fieldError('message', REQUIRED);
    const today = await this.settings.today();

    await this.dataSource.transaction(async (manager) => {
      await lockPerson(manager, userId);
      const { late, limit } = await this.load([user], 'month', manager);
      const mine = late.get(userId)!;
      if (!this.mayWarn(actor, mine, limit)) {
        throw new ConflictException({
          code: 'WARNING_NOT_POSSIBLE',
          message:
            mine.warning && isWarningOpen(mine.warning.status)
              ? 'This person already has an open warning.'
              : 'There is no new late day to warn about.',
        });
      }
      const row = await manager.getRepository(AttendanceWarningEntity).save({
        userId,
        month: monthOf(today),
        lateDays: mine.month.length,
        issuedOn: today,
      });
      await this.step(manager, actor.id, row.id, 'ISSUED', text);
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'ATTENDANCE_WARNING_ISSUED',
          entityType: 'attendance_warning',
          entityId: row.id,
          newValues: { userId, month: row.month, lateDays: row.lateDays },
        },
        manager,
      );
    });

    return this.record(actor, userId);
  }

  async decide(
    actor: Actor,
    id: string,
    confirm: boolean,
    note: string | null,
  ): Promise<LateRecord> {
    if (!canManage(actor)) throw new ForbiddenException(FORBIDDEN);
    const text = note?.trim() ?? '';
    if (!confirm && !text) throw fieldError('note', REQUIRED);
    const warning = await this.warnings.findOneBy({ id });
    const user = warning && (await this.directory.findActive(warning.userId));
    if (!warning || !user) throw new NotFoundException(NOT_FOUND);
    if (!above(actor, subjectOf(user))) throw new ForbiddenException(FORBIDDEN);
    const status = confirm ? 'CONFIRMED' : 'WITHDRAWN';

    await this.dataSource.transaction(async (manager) => {
      const done = await manager
        .getRepository(AttendanceWarningEntity)
        .update(
          { id, status: In(['ISSUED', 'EXPLAINED']) },
          { status, decidedOn: await this.settings.today() },
        );
      if (done.affected !== 1) throw changed();
      await this.step(manager, actor.id, id, status, text);
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: confirm ? 'ATTENDANCE_WARNING_CONFIRMED' : 'ATTENDANCE_WARNING_WITHDRAWN',
          entityType: 'attendance_warning',
          entityId: id,
          oldValues: { status: warning.status },
          newValues: { status },
        },
        manager,
      );
    });

    return this.record(actor, warning.userId);
  }

  async respond(actor: Actor, id: string, input: string): Promise<AttendanceWarning[]> {
    const text = input.trim();
    if (!text) throw fieldError('text', REQUIRED);
    await this.own(actor, id);
    await this.dataSource.transaction(async (manager) => {
      const done = await manager
        .getRepository(AttendanceWarningEntity)
        .update({ id, userId: actor.id, status: 'ISSUED' }, { status: 'EXPLAINED' });
      if (done.affected !== 1) throw changed();
      await this.step(manager, actor.id, id, 'RESPONDED', text);
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'ATTENDANCE_WARNING_ANSWERED',
          entityType: 'attendance_warning',
          entityId: id,
        },
        manager,
      );
    });

    return this.mine(actor);
  }

  /** "I have read this": closes the warning for the employee. */
  async markRead(actor: Actor, id: string): Promise<AttendanceWarning[]> {
    await this.own(actor, id);
    await this.dataSource.transaction(async (manager) => {
      const done = await manager.getRepository(AttendanceWarningEntity).update(
        {
          id,
          userId: actor.id,
          status: In(['CONFIRMED', 'WITHDRAWN']),
          acknowledgedAt: IsNull(),
        },
        { acknowledgedAt: new Date() },
      );
      if (done.affected === 1) await this.step(manager, actor.id, id, 'READ', '');
    });

    return this.mine(actor);
  }

  async inbox(actor: Actor): Promise<LateInbox> {
    const today = await this.settings.today();
    const me = await this.directory.findActive(actor.id);
    const isMine = me !== null && me.role !== 'OWNER' && me.joinedOn <= today;
    const team = canSeeTeamAttendance(actor)
      ? (await teamScope(this.directory, actor, today)).filter(
          (u) =>
            u.role !== 'OWNER' &&
            u.id !== actor.id &&
            (u.departmentId === actor.leadsDepartmentId || above(actor, subjectOf(u))),
        )
      : [];
    const { late, limit } = await this.load([...(isMine ? [me] : []), ...team], 'month');
    const mine = isMine ? late.get(actor.id) : undefined;

    return {
      limit,
      mine: (mine?.month ?? []).map((r, i) => ({ date: r.date, n: i + 1 })),
      warnedThisMonth: !!mine?.warning,
      myWarnings: await this.mine(actor),
      team: team.flatMap((u) => {
        const x = late.get(u.id);
        const last = x?.month.at(-1);
        if (!x || !last || x.warning || x.month.length < limit + 2) return [];
        return [
          {
            person: personRef(u),
            count: x.month.length,
            last: last.date,
            due: x.month.length >= warnFrom(limit),
            canWarn: this.mayWarn(actor, x, limit),
          },
        ];
      }),
      toDecide: await this.toDecide(actor),
    };
  }

  // ---------- internals ----------

  private cell(actor: Actor, x: Late, limit: number): LateCell {
    const n = x.user.role === 'OWNER' ? 0 : x.month.length;

    return {
      lateThisMonth: n,
      lateAction: !n
        ? null
        : this.mayWarn(actor, x, limit)
          ? 'WARN'
          : x.warning?.status === 'EXPLAINED' && this.manages(actor, x.user)
            ? 'DECIDE'
            : 'VIEW',
    };
  }

  private manages(actor: Actor, user: UserEntity): boolean {
    return canManage(actor) && above(actor, subjectOf(user));
  }

  private mayWarn(actor: Actor, x: Late, limit: number): boolean {
    return canWarn({
      manages: x.user.role !== 'OWNER' && this.manages(actor, x.user),
      late: x.month.length,
      limit,
      lastLateDay: x.month.at(-1)?.date ?? null,
      warning: x.warning,
    });
  }

  /** Late working days this month, or this year, with the latest warning of this month. */
  private async load(
    users: readonly UserEntity[],
    span: 'month' | 'year',
    manager: EntityManager = this.dataSource.manager,
  ): Promise<{ late: Map<string, Late>; limit: number }> {
    const today = await this.settings.today();
    const month = monthOf(today);
    const from = span === 'year' ? `${today.slice(0, 4)}-01-01` : `${month}-01`;
    const { people, versions } = await this.dayRecords.load(users, from, today, null);
    const warnings = users.length
      ? await manager.getRepository(AttendanceWarningEntity).find({
          where: { userId: In(users.map((u) => u.id)), month },
          order: { createdAt: 'ASC' },
        })
      : [];
    const latest = new Map(warnings.map((w) => [w.userId, w])); // the last one wins

    return {
      limit: officeTimeOn(versions, today).monthlyLateLimit,
      late: new Map(
        users.map((user) => {
          const year = (people.get(user.id)?.records ?? []).filter(
            (r) => r.working && isLate(r.status),
          );
          return [
            user.id,
            {
              user,
              year,
              month: year.filter((r) => monthOf(r.date) === month),
              warning: latest.get(user.id) ?? null,
            },
          ];
        }),
      ),
    };
  }

  private async own(actor: Actor, id: string): Promise<void> {
    if (!(await this.warnings.existsBy({ id, userId: actor.id })))
      throw new NotFoundException(NOT_FOUND);
  }

  private async step(
    manager: EntityManager,
    byId: string,
    warningId: string,
    kind: WarningEventKind,
    text: string,
  ): Promise<void> {
    await manager
      .getRepository(AttendanceWarningEventEntity)
      .insert({ warningId, kind, text, byId });
  }

  /** Builds the wire warnings; `late` spares a second load of days already read. */
  private async wire(
    actor: Actor,
    rows: readonly AttendanceWarningEntity[],
    late: Map<string, Late> | null,
  ): Promise<AttendanceWarning[]> {
    if (!rows.length) return [];
    const tz = await this.settings.timezone();
    const events = await this.events.find({
      where: { warningId: In(rows.map((w) => w.id)) },
      order: { at: 'ASC' },
    });
    const users = await this.directory.usersById([
      ...rows.map((w) => w.userId),
      ...events.flatMap((e) => (e.byId ? [e.byId] : [])),
    ]);
    const out: AttendanceWarning[] = [];

    for (const w of rows) {
      const user = users.get(w.userId);
      if (!user) continue;
      out.push({
        id: w.id,
        person: personRef(user),
        month: w.month,
        lateDays: w.lateDays,
        status: w.status,
        acknowledged: w.acknowledgedAt !== null,
        events: events
          .filter((e) => e.warningId === w.id)
          .map((e) => {
            const by = e.byId ? users.get(e.byId) : undefined;
            return {
              kind: e.kind,
              byName: by ? fullNameOf(by) : 'System',
              on: businessDate(tz, e.at),
              text: e.text,
            };
          }),
        days: await this.warningDays(w, user, late?.get(w.userId)),
        canDecide: isWarningOpen(w.status) && user.status === 'ACTIVE' && this.manages(actor, user),
      });
    }

    return out;
  }

  /** The late days of the warning's month, up to the day it was issued. */
  private async warningDays(
    w: AttendanceWarningEntity,
    user: UserEntity,
    late: Late | undefined,
  ): Promise<{ date: IsoDate; clockIn: Minutes | null }[]> {
    const from = `${w.month}-01`;
    // The caller may have read this year's days already.
    const known = late?.year[0]?.date.slice(0, 4) === w.month.slice(0, 4);
    const records =
      known && late
        ? late.year
        : ((await this.dayRecords.load([user], from, w.issuedOn, null)).people
            .get(user.id)
            ?.records.filter((r) => r.working && isLate(r.status)) ?? []);

    return records
      .filter((r) => r.date >= from && r.date <= w.issuedOn && monthOf(r.date) === w.month)
      .map((r) => ({ date: r.date, clockIn: r.clockIn }));
  }
}
