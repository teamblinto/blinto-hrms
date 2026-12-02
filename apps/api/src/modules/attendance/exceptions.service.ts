import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { type Actor, above, canManage } from '@repo/domain';
import type { AttendanceDay, CreateAttendanceExceptionRequest } from '@repo/types';
import { DataSource } from 'typeorm';

import { FORBIDDEN, NOT_FOUND } from '../../common/actor';
import { AttendanceExceptionEntity } from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { DirectoryService, subjectOf } from '../core/directory.service';
import { FilesService } from '../files/files.service';
import { DayRecordsService } from './day-records.service';

const isUniqueViolation = (error: unknown): boolean =>
  (error as { code?: string } | null)?.code === '23505';

/** "Mark as exception" by HR, Admin or the Owner, no date window (attendance.js:142-146). */
@Injectable()
export class ExceptionsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly directory: DirectoryService,
    private readonly dayRecords: DayRecordsService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
  ) {}

  async mark(actor: Actor, input: CreateAttendanceExceptionRequest): Promise<AttendanceDay> {
    const subject = await this.directory.findActive(input.userId);

    if (!subject) throw new NotFoundException(NOT_FOUND);
    if (!canManage(actor) || !above(actor, subjectOf(subject))) {
      throw new ForbiddenException(FORBIDDEN);
    }

    const before = await this.dayOf(actor, subject.id, input.date);

    if (!before?.canMarkException) {
      throw before?.exception
        ? new ConflictException({
            code: 'ALREADY_EXCUSED',
            message: 'This day is already an exception.',
          })
        : new BadRequestException({
            code: 'NOT_EXCUSABLE',
            message: 'This day cannot be marked as an exception.',
          });
    }

    await this.dataSource
      .transaction(async (manager) => {
        if (input.evidenceFileId) {
          const file = await this.files.attach(manager, input.evidenceFileId, {
            uploadedById: actor.id,
            purpose: 'ATTENDANCE_EXCEPTION_EVIDENCE',
          });

          if (file.subjectUserId !== subject.id) {
            throw new BadRequestException({
              code: 'INVALID_FILE_REFERENCE',
              message: 'The attached file is not available. Choose the file again.',
            });
          }
        }

        const row = await manager.save(
          manager.create(AttendanceExceptionEntity, {
            userId: subject.id,
            attendanceDate: input.date,
            reason: input.reason,
            evidenceFileId: input.evidenceFileId ?? null,
            createdById: actor.id,
            correctionId: null,
          }),
        );

        await this.audit.record(
          {
            actorUserId: actor.id,
            action: 'ATTENDANCE_EXCEPTION_MARKED',
            entityType: 'attendance_exception',
            entityId: row.id,
            oldValues: {
              userId: subject.id,
              date: input.date,
              result: before.result,
              clockIn: before.clockIn,
              clockOut: before.clockOut,
            },
            newValues: { reason: row.reason, evidenceFileId: row.evidenceFileId },
          },
          manager,
        );
      })
      .catch((error: unknown) => {
        if (isUniqueViolation(error)) {
          throw new ConflictException({
            code: 'ALREADY_EXCUSED',
            message: 'This day is already an exception.',
          });
        }
        throw error;
      });

    const after = await this.dayOf(actor, subject.id, input.date);

    if (!after) throw new NotFoundException(NOT_FOUND);

    return after;
  }

  private async dayOf(
    actor: Actor,
    userId: string,
    date: string,
  ): Promise<AttendanceDay | undefined> {
    const user = await this.directory.findActive(userId);

    if (!user) return undefined;
    const { person } = await this.dayRecords.loadOne(user, date, date, actor);

    return person.days.find((d) => d.date === date);
  }
}
