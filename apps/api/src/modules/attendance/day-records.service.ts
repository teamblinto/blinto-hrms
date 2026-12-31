import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type Actor,
  addDays,
  canCorrect,
  canMarkAttendanceException,
  canSeeExceptionNote,
  type DayInput,
  type DayRecord,
  dayRecords,
  exceptionNote,
  fixDays,
  canRequestCorrections,
  hasCorrections,
  isOff,
  officeTimeOn,
  workingDays,
} from '@repo/domain';
import type { AttendanceDay, CorrectionSummary, IsoDate, Minutes, OfficeTime } from '@repo/types';
import { Between, In, Repository } from 'typeorm';

import {
  AttendanceCorrectionEntity,
  AttendanceExceptionEntity,
  AttendanceRecordEntity,
  type UserEntity,
} from '../../database/entities';
import { type ApprovedLeave, ApprovedLeaveReader } from '../core/approved-leave.reader';
import { DirectoryService, fullNameOf, subjectOf } from '../core/directory.service';
import { HolidaysService } from '../core/holidays.service';
import { FilesService, toFileRef } from '../files/files.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { OfficeTimeService } from './office-time.service';

export interface PersonDays {
  user: UserEntity;
  /** Every loaded day from the 1st of `from`'s month to `to`, with late numbers. */
  records: DayRecord[];
  /** The wire days in [from, to]. */
  days: AttendanceDay[];
  /** The raw row per date (for clock state). */
  raw: Map<IsoDate, AttendanceRecordEntity>;
  corrections: Map<IsoDate, AttendanceCorrectionEntity>;
  leaves: ApprovedLeave[];
  /** canCorrect for this person (any actor). */
  canCorrect(date: IsoDate): boolean;
}

export interface DayLoad {
  today: IsoDate;
  nowMinutes: Minutes;
  versions: OfficeTime[];
  holidays: Map<IsoDate, string>;
  people: Map<string, PersonDays>;
}

export const toSummary = (c: AttendanceCorrectionEntity): CorrectionSummary => ({
  id: c.id,
  kind: c.kind,
  status: c.status,
  requestedIn: c.requestedInMinute,
  requestedOut: c.requestedOutMinute,
  decisionNote: c.decisionNote,
  approvedAsException: c.approvedAsException,
});

const group = <T extends { userId: string; attendanceDate: string }>(
  rows: T[],
): Map<string, Map<IsoDate, T>> => {
  const out = new Map<string, Map<IsoDate, T>>();

  for (const row of rows) {
    const byDate = out.get(row.userId) ?? new Map<IsoDate, T>();
    byDate.set(row.attendanceDate, row);
    out.set(row.userId, byDate);
  }

  return out;
};

/**
 * Loads rows and turns them into day records with `@repo/domain` (SPEC §7.4). Every attendance
 * read goes through here so dashboards, rosters, months, awards and scores agree.
 */
@Injectable()
export class DayRecordsService {
  constructor(
    @InjectRepository(AttendanceRecordEntity)
    private readonly records: Repository<AttendanceRecordEntity>,
    @InjectRepository(AttendanceCorrectionEntity)
    private readonly corrections: Repository<AttendanceCorrectionEntity>,
    @InjectRepository(AttendanceExceptionEntity)
    private readonly exceptions: Repository<AttendanceExceptionEntity>,
    private readonly settings: OrganizationSettingsService,
    private readonly holidays: HolidaysService,
    private readonly approvedLeave: ApprovedLeaveReader,
    private readonly directory: DirectoryService,
    private readonly files: FilesService,
    private readonly officeTime: OfficeTimeService,
  ) {}

  /**
   * Working days in [from, to] for each person (plus `to` itself when `includeTo` and it is a day
   * off, e.g. today on a weekend). `actor` drives permission flags and note visibility; null = none.
   */
  async load(
    users: readonly UserEntity[],
    from: IsoDate,
    to: IsoDate,
    actor: Actor | null,
    opts: { includeTo?: boolean } = {},
  ): Promise<DayLoad> {
    const [today, nowMinutes, versions] = await Promise.all([
      this.settings.today(),
      this.settings.nowMinutes(),
      this.officeTime.versions(),
    ]);
    const monthStart = `${from.slice(0, 8)}01`;
    const lookBack = addDays(today, -60);
    const holidays = await this.holidays.lookup(
      monthStart < lookBack ? monthStart : lookBack,
      to > today ? to : today,
    );
    const fix = fixDays(today, holidays);
    const ids = users.map((u) => u.id);
    const people = new Map<string, PersonDays>();

    if (ids.length === 0 || to < monthStart) {
      return { today, nowMinutes, versions, holidays, people };
    }

    const range = { userId: In(ids), attendanceDate: Between(monthStart, to) };
    const [records, corrections, exceptions, leaves] = await Promise.all([
      this.records.find({ where: range }),
      this.corrections.find({ where: range }),
      this.exceptions.find({ where: range }),
      this.approvedLeave.approvedLeaveBetween(monthStart, to),
    ]);
    const recordsBy = group(records);
    const correctionsBy = group(corrections);
    const exceptionsBy = group(exceptions);
    const creators = await this.directory.usersById(
      exceptions.flatMap((e) => (e.createdById ? [e.createdById] : [])),
    );
    const dates = workingDays(monthStart, to, holidays);

    if (opts.includeTo && isOff(to, holidays)) dates.push(to);

    for (const user of users) {
      const raw = recordsBy.get(user.id) ?? new Map<IsoDate, AttendanceRecordEntity>();
      const mine = correctionsBy.get(user.id) ?? new Map<IsoDate, AttendanceCorrectionEntity>();
      const excused = exceptionsBy.get(user.id) ?? new Map<IsoDate, AttendanceExceptionEntity>();
      const myLeaves = leaves.filter((l) => l.userId === user.id);
      const inputs = await Promise.all(
        dates.map(async (date): Promise<DayInput> => {
          const row = raw.get(date);
          const leave = myLeaves.find((l) => l.from <= date && l.to >= date);

          return {
            date,
            working: !isOff(date, holidays),
            officeTime: officeTimeOn(versions, date),
            leave: leave ? (leave.half ?? 'FULL') : null,
            clockIn: row?.clockInAt ? await this.settings.minutesOf(row.clockInAt) : null,
            clockOut: row?.clockOutAt ? await this.settings.minutesOf(row.clockOutAt) : null,
            excused: excused.has(date),
          };
        }),
      );
      const recs = dayRecords(inputs, { joinedOn: user.joinedOn, today, nowMinutes });
      const subject = subjectOf(user);
      const correctable = (r: DayRecord): boolean =>
        canCorrect({
          hasCorrections: hasCorrections(user),
          record: r,
          hasCorrection: mine.has(r.date),
          fixDays: fix,
        });
      const days: AttendanceDay[] = [];

      for (const r of recs) {
        if (r.date < from) continue;
        const c = mine.get(r.date);
        const x = excused.get(r.date);
        let exception: AttendanceDay['exception'] = null;

        if (r.excused && x) {
          const visible = actor !== null && canSeeExceptionNote(actor, subject);
          const evidence = visible ? await this.files.findLive(x.evidenceFileId) : null;
          const by = x.createdById ? creators.get(x.createdById) : undefined;

          exception = {
            note: exceptionNote({
              visible,
              byName: by ? fullNameOf(by) : 'System',
              evidenceName: evidence?.originalName ?? null,
              reason: x.reason,
            }),
            evidence: evidence ? toFileRef(evidence) : null,
          };
        }

        days.push({
          date: r.date,
          clockIn: r.clockIn,
          clockOut: r.clockOut,
          live: r.live,
          workedMinutes: r.workedMinutes,
          status: r.status,
          result: r.result,
          half: r.half,
          lateNo: r.lateNo,
          lateStep: r.lateStep,
          exception,
          correction: c ? toSummary(c) : null,
          corrected: c?.status === 'APPROVED' && c.kind === 'TIME' && !c.approvedAsException,
          canRequestCorrection:
            actor?.id === user.id && canRequestCorrections(actor) && correctable(r),
          canMarkException:
            actor !== null &&
            canMarkAttendanceException(actor, subject, r.excusable, x !== undefined),
        });
      }

      people.set(user.id, {
        user,
        records: recs,
        days,
        raw,
        corrections: mine,
        leaves: myLeaves,
        canCorrect: (date) => {
          const r = recs.find((d) => d.date === date);

          return r ? correctable(r) : false;
        },
      });
    }

    return { today, nowMinutes, versions, holidays, people };
  }

  /** One person's days; throws if the person was not loaded. */
  async loadOne(
    user: UserEntity,
    from: IsoDate,
    to: IsoDate,
    actor: Actor | null,
    opts: { includeTo?: boolean } = {},
  ): Promise<DayLoad & { person: PersonDays }> {
    const load = await this.load([user], from, to, actor, opts);
    const person = load.people.get(user.id);

    if (!person) throw new Error(`Days for ${user.id} were not loaded.`);

    return { ...load, person };
  }
}
