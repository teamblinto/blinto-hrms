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
  canManage,
  canReviewCorrection,
  canViewPersonRecords,
  exceptionReason,
  finalBy,
  hasCorrections,
  notEligibleMessage,
  validateCorrectionTimes,
  canRequestCorrections,
} from '@repo/domain';
import type {
  ApproveCorrectionRequest,
  CorrectionRow,
  CorrectionSummary,
  CreateCorrectionRequest,
  RejectCorrectionRequest,
} from '@repo/types';
import { DataSource, type EntityManager, Repository } from 'typeorm';

import { FORBIDDEN, NOT_FOUND } from '../../common/actor';
import { businessDate, instantAt } from '../../common/time/business-date';
import {
  AttendanceCorrectionEntity,
  AttendanceExceptionEntity,
  type UserEntity,
} from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { DirectoryService, personRef, subjectOf } from '../core/directory.service';
import { FilesService, toFileRef } from '../files/files.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { DayRecordsService, toSummary } from './day-records.service';

const hhmm = (m: number): string =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

const fieldError = (field: string, message: string): BadRequestException =>
  new BadRequestException({ code: 'VALIDATION_FAILED', message, details: { [field]: [message] } });

const isUniqueViolation = (error: unknown): boolean =>
  (error as { code?: string } | null)?.code === '23505';

/** Correction requests and their review (SPEC §7.7). */
@Injectable()
export class CorrectionsService {
  constructor(
    @InjectRepository(AttendanceCorrectionEntity)
    private readonly corrections: Repository<AttendanceCorrectionEntity>,
    private readonly dataSource: DataSource,
    private readonly settings: OrganizationSettingsService,
    private readonly directory: DirectoryService,
    private readonly dayRecords: DayRecordsService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
  ) {}

  async create(actor: Actor, input: CreateCorrectionRequest): Promise<CorrectionSummary> {
    const user = (await this.directory.usersById([actor.id])).get(actor.id);

    if (!user || !hasCorrections(user) || !canRequestCorrections(actor)) {
      throw new ForbiddenException(FORBIDDEN);
    }

    const { person, today, nowMinutes } = await this.dayRecords.loadOne(
      user,
      input.date,
      input.date,
      actor,
    );
    const day = person.days.find((d) => d.date === input.date);

    if (!day?.canRequestCorrection) {
      const exists = person.corrections.has(input.date);

      throw new ConflictException({
        code: exists ? 'CORRECTION_EXISTS' : 'OUTSIDE_CORRECTION_WINDOW',
        message: notEligibleMessage(exists),
      });
    }

    const time = input.kind === 'TIME';

    if (time) {
      const error = validateCorrectionTimes({
        date: input.date,
        today,
        nowMinutes,
        live: day.live,
        clockIn: input.clockIn,
        clockOut: input.clockOut,
      });

      if (error) throw fieldError(error.field, error.message);
    }

    const raw = person.raw.get(input.date);
    const saved = await this.dataSource
      .transaction(async (manager) => {
        if (input.evidenceFileId) {
          await this.files.attach(manager, input.evidenceFileId, {
            uploadedById: actor.id,
            purpose: 'CORRECTION_EVIDENCE',
          });
        }

        const row = await manager.save(
          manager.create(AttendanceCorrectionEntity, {
            userId: user.id,
            attendanceDate: input.date,
            kind: input.kind,
            requestedInMinute: time ? (input.clockIn ?? null) : null,
            requestedOutMinute: time ? (input.clockOut ?? null) : null,
            recordedInAt: raw?.clockInAt ?? null,
            recordedOutAt: raw?.clockOutAt ?? null,
            reason: input.reason,
            evidenceFileId: input.evidenceFileId ?? null,
            status: 'PENDING',
          }),
        );

        await this.audit.record(
          {
            actorUserId: actor.id,
            action: 'CORRECTION_REQUESTED',
            entityType: 'attendance_correction',
            entityId: row.id,
            oldValues: {
              date: input.date,
              clockInAt: row.recordedInAt?.toISOString() ?? null,
              clockOutAt: row.recordedOutAt?.toISOString() ?? null,
            },
            newValues: {
              kind: row.kind,
              requestedIn: row.requestedInMinute,
              requestedOut: row.requestedOutMinute,
              reason: row.reason,
              evidenceFileId: row.evidenceFileId,
            },
          },
          manager,
        );

        return row;
      })
      .catch((error: unknown) => {
        if (isUniqueViolation(error)) {
          throw new ConflictException({
            code: 'CORRECTION_EXISTS',
            message: notEligibleMessage(true),
          });
        }
        throw error;
      });

    return toSummary(saved);
  }

  /** PENDING corrections of active staff, oldest day first, with flags for `actor`. */
  async pending(actor: Actor): Promise<CorrectionRow[]> {
    if (!canManage(actor)) throw new ForbiddenException(FORBIDDEN);

    return this.rows(actor, await this.pendingOfActiveStaff());
  }

  /** The rows `actor` can decide (nav count / notifications, SPEC §5.2). */
  async reviewableBy(actor: Actor): Promise<CorrectionRow[]> {
    const rows = await this.rows(actor, await this.pendingOfActiveStaff());

    return rows.filter((r) => r.canReview);
  }

  async approve(actor: Actor, id: string, input: ApproveCorrectionRequest): Promise<CorrectionRow> {
    const { correction, requester } = await this.reviewable(actor, id);
    const date = correction.attendanceDate;
    const asException = correction.kind === 'TIME' && input.asException === true;
    const note = input.note?.trim() ? input.note.trim() : null;

    if (asException) {
      const [row] = await this.rows(actor, [correction]);

      if (!row?.canMarkAsException) {
        throw new BadRequestException({
          code: 'NOT_EXCUSABLE',
          message: 'This day cannot be marked as an exception.',
        });
      }
    }

    const tz = await this.settings.timezone();

    await this.dataSource.transaction(async (manager) => {
      await this.decide(manager, correction, actor, 'APPROVED', note, asException);

      if (correction.kind === 'TIME' && !asException) {
        const inAt = instantAt(date, hhmm(correction.requestedInMinute ?? 0), tz);
        const out = correction.requestedOutMinute;
        await manager.query(
          `INSERT INTO attendance_records
             (user_id, attendance_date, first_clock_in_at, clock_in_source, last_clock_out_at, clock_out_source)
           VALUES ($1, $2, $3, 'CORRECTION', $4, $5)
           ON CONFLICT (user_id, attendance_date) DO UPDATE SET
             first_clock_in_at = EXCLUDED.first_clock_in_at,
             clock_in_source = 'CORRECTION',
             last_clock_out_at = COALESCE(EXCLUDED.last_clock_out_at, attendance_records.last_clock_out_at),
             clock_out_source = COALESCE(EXCLUDED.clock_out_source, attendance_records.clock_out_source),
             updated_at = now()`,
          [
            requester.id,
            date,
            inAt,
            out === null ? null : instantAt(date, hhmm(out), tz),
            out === null ? null : 'CORRECTION',
          ],
        );
      } else {
        await manager
          .createQueryBuilder()
          .insert()
          .into(AttendanceExceptionEntity)
          .values({
            userId: requester.id,
            attendanceDate: date,
            reason: exceptionReason(correction.reason, note),
            evidenceFileId: correction.evidenceFileId,
            createdById: actor.id,
            correctionId: correction.id,
          })
          .orIgnore()
          .execute();
      }
    });

    return this.rowOf(actor, id);
  }

  async reject(actor: Actor, id: string, input: RejectCorrectionRequest): Promise<CorrectionRow> {
    const { correction } = await this.reviewable(actor, id);
    const reason = input.reason.trim();

    if (!reason) throw fieldError('reason', 'This field is required.');

    await this.dataSource.transaction((manager) =>
      this.decide(manager, correction, actor, 'REJECTED', reason, false),
    );

    return this.rowOf(actor, id);
  }

  /** Builds wire rows (SPEC §4.5 `CorrectionRow`). */
  async rows(actor: Actor, list: readonly AttendanceCorrectionEntity[]): Promise<CorrectionRow[]> {
    const people = await this.directory.usersById(list.map((c) => c.userId));
    const tz = await this.settings.timezone();
    const out: CorrectionRow[] = [];

    for (const c of list) {
      const user = people.get(c.userId);

      if (!user) continue;
      const { person } = await this.dayRecords.loadOne(
        user,
        c.attendanceDate,
        c.attendanceDate,
        null,
      );
      const day = person.records.find((r) => r.date === c.attendanceDate);
      const evidence = await this.files.findLive(c.evidenceFileId);
      const subject = subjectOf(user);

      out.push({
        id: c.id,
        person: personRef(user),
        date: c.attendanceDate,
        kind: c.kind,
        // A pending request shows the live record (attendance.js:110); a decided one its snapshot.
        recordedIn:
          c.status === 'PENDING' && day
            ? day.clockIn
            : c.recordedInAt
              ? await this.settings.minutesOf(c.recordedInAt)
              : null,
        recordedOut:
          c.status === 'PENDING' && day
            ? day.clockOut
            : c.recordedOutAt
              ? await this.settings.minutesOf(c.recordedOutAt)
              : null,
        requestedIn: c.requestedInMinute,
        requestedOut: c.requestedOutMinute,
        evidence: evidence ? toFileRef(evidence) : null,
        reason: c.reason,
        appliedOn: businessDate(tz, c.createdAt),
        canReview: canReviewCorrection(actor, c, subject),
        reviewerLabel: finalBy(subject),
        canMarkAsException:
          c.kind === 'TIME' && c.status === 'PENDING' && (day?.excusable ?? false),
      });
    }

    return out;
  }

  private async pendingOfActiveStaff(): Promise<AttendanceCorrectionEntity[]> {
    return this.corrections
      .createQueryBuilder('c')
      .innerJoin('c.user', 'u', "u.status = 'ACTIVE' AND u.is_system_account = false")
      .where("c.status = 'PENDING'")
      .orderBy('c.created_at', 'ASC') // request order (attendance.js:7)
      .addOrderBy('c.id', 'ASC')
      .getMany();
  }

  private async rowOf(actor: Actor, id: string): Promise<CorrectionRow> {
    const correction = await this.corrections.findOneOrFail({ where: { id } });
    const [row] = await this.rows(actor, [correction]);

    if (!row) throw new NotFoundException(NOT_FOUND);

    return row;
  }

  /** 404 unless the actor may see the requester's records; 403 unless they may review; 409 once decided. */
  private async reviewable(
    actor: Actor,
    id: string,
  ): Promise<{ correction: AttendanceCorrectionEntity; requester: UserEntity }> {
    const correction = await this.corrections.findOne({ where: { id } });
    const requester = correction ? await this.directory.findActive(correction.userId) : null;

    if (!correction || !requester || !canViewPersonRecords(actor, subjectOf(requester))) {
      throw new NotFoundException(NOT_FOUND);
    }

    if (correction.status !== 'PENDING') throw this.decided();
    if (!canReviewCorrection(actor, correction, subjectOf(requester))) {
      throw new ForbiddenException(FORBIDDEN);
    }

    return { correction, requester };
  }

  private decided(): ConflictException {
    return new ConflictException({
      code: 'CORRECTION_DECIDED',
      message: 'This request has already been decided.',
    });
  }

  /** Conditional PENDING → decision update plus the SOP audit trail. */
  private async decide(
    manager: EntityManager,
    c: AttendanceCorrectionEntity,
    actor: Actor,
    status: 'APPROVED' | 'REJECTED',
    note: string | null,
    asException: boolean,
  ): Promise<void> {
    const result = await manager
      .createQueryBuilder()
      .update(AttendanceCorrectionEntity)
      .set({
        status,
        decidedById: actor.id,
        decidedAt: () => 'now()',
        decisionNote: note,
        approvedAsException: asException,
      })
      .where('id = :id AND status = :pending', { id: c.id, pending: 'PENDING' })
      .execute();

    if (result.affected !== 1) throw this.decided();

    await this.audit.record(
      {
        actorUserId: actor.id,
        action: status === 'APPROVED' ? 'CORRECTION_APPROVED' : 'CORRECTION_REJECTED',
        entityType: 'attendance_correction',
        entityId: c.id,
        oldValues: {
          status: 'PENDING',
          date: c.attendanceDate,
          clockInAt: c.recordedInAt?.toISOString() ?? null,
          clockOutAt: c.recordedOutAt?.toISOString() ?? null,
          requesterId: c.userId,
          kind: c.kind,
          requestedIn: c.requestedInMinute,
          requestedOut: c.requestedOutMinute,
          reason: c.reason,
        },
        newValues: { status, note, asException },
      },
      manager,
    );
  }
}
