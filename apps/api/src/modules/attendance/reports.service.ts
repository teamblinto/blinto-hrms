import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type Actor,
  above,
  canManage,
  canSeeTeamAttendance,
  clock,
  type DayRecord,
  hm,
  isLate,
  officeTimeOn,
  RESULT_LABEL,
} from '@repo/domain';
import type {
  AttendanceExport,
  CorrectionHistoryRow,
  IsoDate,
  Minutes,
  MonthKey,
  MonthlyAttendance,
} from '@repo/types';
import { In, IsNull, Repository } from 'typeorm';

import { FORBIDDEN } from '../../common/actor';
import { businessDate } from '../../common/time/business-date';
import {
  AttendanceCorrectionEntity,
  AttendanceExceptionEntity,
  AttendanceRecordEntity,
} from '../../database/entities';
import {
  DirectoryService,
  fullNameOf,
  legalNameOf,
  personRef,
  subjectOf,
} from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { DayRecordsService } from './day-records.service';
import { teamScope } from './team-scope';

const HISTORY_LIMIT = 200;
const span = (inAt: Minutes | null, out: Minutes | null, none: string): string =>
  inAt === null ? 'No clock in' : `${clock(inAt)} to ${out === null ? none : clock(out)}`;

/** The month table of everyone, decided corrections and the CSV (late.js, attendance.js). */
@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(AttendanceCorrectionEntity)
    private readonly corrections: Repository<AttendanceCorrectionEntity>,
    @InjectRepository(AttendanceExceptionEntity)
    private readonly exceptions: Repository<AttendanceExceptionEntity>,
    @InjectRepository(AttendanceRecordEntity)
    private readonly records: Repository<AttendanceRecordEntity>,
    private readonly settings: OrganizationSettingsService,
    private readonly directory: DirectoryService,
    private readonly dayRecords: DayRecordsService,
  ) {}

  /** `monthlyCard` (late.js): one row per person the caller can look up. */
  async monthly(actor: Actor, asked?: MonthKey): Promise<MonthlyAttendance> {
    if (!canSeeTeamAttendance(actor)) throw new ForbiddenException(FORBIDDEN);
    const today = await this.settings.today();
    const team = (await teamScope(this.directory, actor, today)).filter((u) => u.id !== actor.id);
    const lastMonth = today.slice(0, 7);
    const firstMonth = team.map((u) => u.joinedOn.slice(0, 7)).sort()[0] ?? lastMonth;
    const month = !asked || asked > lastMonth ? lastMonth : asked < firstMonth ? firstMonth : asked;
    const { from, to } = this.span(month, today);
    const { people, versions } = await this.dayRecords.load(team, from, to, null);

    return {
      month,
      firstMonth,
      lastMonth,
      lateLimit: officeTimeOn(versions, today).monthlyLateLimit,
      rows: team.map((u) => {
        const days = (people.get(u.id)?.records ?? []).filter(
          (r) => r.date < today || r.clockIn !== null || r.status === 'leave',
        );
        const n = (f: (r: DayRecord) => boolean) => days.filter(f).length;

        return {
          person: personRef(u),
          counts:
            u.joinedOn.slice(0, 7) > month
              ? null
              : {
                  onTime: n((r) => r.status === 'ok' && r.result !== 'GRACE'),
                  grace: n((r) => r.result === 'GRACE'),
                  late: n((r) => isLate(r.status)),
                  noClockIn: n((r) => r.status === 'none' && r.result !== 'NOT_EMPLOYED'),
                  onLeave: n((r) => r.status === 'leave'),
                },
        };
      }),
    };
  }

  /** Decided corrections and exceptions of people below the caller (`correctionHistory`). */
  async correctionHistory(actor: Actor): Promise<CorrectionHistoryRow[]> {
    if (!canManage(actor)) throw new ForbiddenException(FORBIDDEN);
    const tz = await this.settings.timezone();
    const [corrections, exceptions] = await Promise.all([
      this.corrections.find({
        where: { status: In(['APPROVED', 'REJECTED']) },
        order: { decidedAt: 'DESC' },
        take: HISTORY_LIMIT,
      }),
      this.exceptions.find({
        where: { correctionId: IsNull() },
        order: { createdAt: 'DESC' },
        take: HISTORY_LIMIT,
      }),
    ]);
    const users = await this.directory.usersById([
      ...corrections.flatMap((c) => [c.userId, ...(c.decidedById ? [c.decidedById] : [])]),
      ...exceptions.flatMap((e) => [e.userId, ...(e.createdById ? [e.createdById] : [])]),
    ]);
    const visible = (id: string) => {
      const u = users.get(id);
      return u?.status === 'ACTIVE' && above(actor, subjectOf(u)) ? u : null;
    };
    const name = (id: string | null) => {
      const u = id ? users.get(id) : undefined;
      return u ? fullNameOf(u) : null;
    };
    const minutes = async (at: Date | null) => (at ? this.settings.minutesOf(at) : null);
    const rows: CorrectionHistoryRow[] = [];

    for (const c of corrections) {
      const user = visible(c.userId);
      if (!user) continue;
      const exception = c.kind === 'EXCEPTION' || c.approvedAsException;
      rows.push({
        id: c.id,
        person: personRef(user),
        date: c.attendanceDate,
        type: exception ? 'Exception' : 'Time correction',
        recorded: span(await minutes(c.recordedInAt), await minutes(c.recordedOutAt), 'none'),
        requested: exception
          ? 'Count as on time'
          : span(c.requestedInMinute, c.requestedOutMinute, 'now'),
        decision: c.status === 'APPROVED' ? 'APPROVED' : 'REJECTED',
        decidedByName: name(c.decidedById),
        decidedOn: c.decidedAt ? businessDate(tz, c.decidedAt) : null,
        note: c.decisionNote,
      });
    }
    const kept = exceptions.filter((e) => visible(e.userId));
    const raw = kept.length
      ? await this.records.find({
          where: kept.map((e) => ({ userId: e.userId, attendanceDate: e.attendanceDate })),
        })
      : [];
    for (const e of kept) {
      const user = visible(e.userId)!;
      const r = raw.find((x) => x.userId === e.userId && x.attendanceDate === e.attendanceDate);
      rows.push({
        id: e.id,
        person: personRef(user),
        date: e.attendanceDate,
        type: 'Exception by HR',
        recorded: span(
          await minutes(r?.clockInAt ?? null),
          await minutes(r?.clockOutAt ?? null),
          'none',
        ),
        requested: 'Count as on time',
        decision: 'APPROVED',
        decidedByName: name(e.createdById),
        decidedOn: businessDate(tz, e.createdAt),
        note: e.reason,
      });
    }

    return rows
      .sort(
        (a, b) =>
          (b.decidedOn ?? '').localeCompare(a.decidedOn ?? '') || b.date.localeCompare(a.date),
      )
      .slice(0, HISTORY_LIMIT);
  }

  /** Everyone's days of a month for the CSV (`attendanceCsv`). */
  async export(actor: Actor, month: MonthKey): Promise<AttendanceExport> {
    if (!canManage(actor)) throw new ForbiddenException(FORBIDDEN);
    const today = await this.settings.today();
    const staff = await this.directory.activeStaff(today);
    const { from, to } = this.span(month, today);
    const { people } = await this.dayRecords.load(staff, from, to, null);

    return {
      month,
      rows: staff.flatMap((u) =>
        (people.get(u.id)?.records ?? [])
          .filter((r) => r.result !== 'NOT_EMPLOYED')
          .map((r) => [
            legalNameOf(u),
            u.employeeCode,
            u.department?.name ?? '',
            r.date,
            r.clockIn === null ? '' : clock(r.clockIn),
            r.clockOut === null ? '' : clock(r.clockOut),
            r.workedMinutes === null ? '' : hm(r.workedMinutes),
            RESULT_LABEL[r.result] + (r.half ? ', half day leave' : ''),
          ]),
      ),
    };
  }

  private span(month: MonthKey, today: IsoDate): { from: IsoDate; to: IsoDate } {
    const [y = 0, m = 1] = month.split('-').map(Number);
    const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);

    return { from: `${month}-01`, to: end > today ? today : end };
  }
}
