import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type AttendanceScore,
  isCriterionOf,
  type LeaveScore,
  type PaginatedResponse,
  type ScoreAdjustment,
  type ScoreAdjustmentResult,
  type ScoreCriterion,
  type ScoreCriterionLine,
} from '@repo/types';
import { DataSource, type FindOptionsWhere, Repository } from 'typeorm';

import { businessDate } from '../../common/time/business-date';
import { databaseErrorCode, PostgresErrorCode } from '../../database/database-error';
import { ScoreAdjustmentEntity } from '../../database/entities';
import type { ScoreType } from '../../database/enums';
import { monthOf } from '../attendance/attendance-score';
import { AttendanceService } from '../attendance/attendance.service';
import { AuditAction, AuditService } from '../audit/audit.service';
import { LeaveScoreService } from '../leave/leave-score.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { toPersonSummary } from '../users/user.mapper';
import { UsersService } from '../users/users.service';

export interface CreateScoreAdjustmentInput {
  userId: string;
  scoreType: ScoreType;
  month: string;
  criterion: ScoreCriterion;
  adjustedDeduction: number;
  /** Absent or null leaves the count as calculated. */
  adjustedCount?: number | null;
  reason: string;
}

export interface UpdateScoreAdjustmentInput {
  adjustedDeduction?: number;
  /** Omitted keeps the count override as it is; null removes it. */
  adjustedCount?: number | null;
  reason: string;
}

export interface ListScoreAdjustmentsQuery {
  month?: string;
  scoreType?: ScoreType;
  userId?: string;
  page: number;
  pageSize: number;
}

/**
 * Administrators' corrections to individual score deductions.
 *
 * An adjustment overrides what one criterion deducts from one person's score for one month;
 * it never touches the attendance days or leave requests the score is calculated from. The
 * score applies it on the way out (see `ScoreAdjustmentLookup`), so removing an adjustment is
 * the whole of undoing it.
 *
 * Every write runs in a transaction with its audit entry, so there is never a change without
 * the record of who made it and why. The unique key on person, score, month and criterion is
 * what keeps one adjustment in force at a time; two administrators racing to create the same
 * one get one row and one conflict, and two editing the same one are serialised by a row lock.
 */
@Injectable()
export class ScoreAdjustmentsService {
  constructor(
    @InjectRepository(ScoreAdjustmentEntity)
    private readonly adjustments: Repository<ScoreAdjustmentEntity>,
    private readonly dataSource: DataSource,
    private readonly users: UsersService,
    private readonly attendance: AttendanceService,
    private readonly leaveScores: LeaveScoreService,
    private readonly settings: OrganizationSettingsService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListScoreAdjustmentsQuery): Promise<PaginatedResponse<ScoreAdjustment>> {
    const where: FindOptionsWhere<ScoreAdjustmentEntity> = {
      ...(query.month ? { month: query.month } : {}),
      ...(query.scoreType ? { scoreType: query.scoreType } : {}),
      ...(query.userId ? { userId: query.userId } : {}),
    };

    const [rows, total] = await this.adjustments.findAndCount({
      where,
      relations: { user: true, adjustedBy: true },
      order: { month: 'DESC', updatedAt: 'DESC' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    });

    return {
      items: rows.map(toScoreAdjustment),
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  async findOne(id: string): Promise<ScoreAdjustment> {
    return toScoreAdjustment(await this.require(id));
  }

  async create(
    input: CreateScoreAdjustmentInput,
    actorUserId: string,
  ): Promise<ScoreAdjustmentResult> {
    assertCriterion(input.scoreType, input.criterion);
    await this.assertScorableMonth(input.month);
    // 404 for somebody who does not exist or has been offboarded, before anything is written.
    await this.users.getById(input.userId);

    const existing = await this.adjustments.findOne({
      where: {
        userId: input.userId,
        scoreType: input.scoreType,
        month: input.month,
        criterion: input.criterion,
      },
      select: { id: true },
    });

    if (existing) {
      throw duplicate(existing.id);
    }

    const calculated = calculatedLine(
      await this.scoreFor(input.scoreType, input.userId, input.month),
      input.criterion,
    );

    let id: string;

    try {
      id = await this.dataSource.transaction(async (manager) => {
        const saved = await manager.getRepository(ScoreAdjustmentEntity).save(
          manager.getRepository(ScoreAdjustmentEntity).create({
            ...input,
            adjustedCount: input.adjustedCount ?? null,
            originalDeduction: calculated.deduction,
            originalCount: calculated.count,
            adjustedById: actorUserId,
          }),
        );

        await this.audit.record(
          {
            actorUserId,
            action: AuditAction.SCORE_ADJUSTMENT_CREATED,
            entityType: 'score_adjustment',
            entityId: saved.id,
            newValues: auditValues(saved),
          },
          manager,
        );

        return saved.id;
      });
    } catch (error) {
      // Lost a race with another administrator creating the same adjustment: the unique key
      // let exactly one of them through.
      if (databaseErrorCode(error) === PostgresErrorCode.UNIQUE_VIOLATION) {
        throw duplicate(null);
      }

      throw error;
    }

    return this.result(id);
  }

  async update(
    id: string,
    input: UpdateScoreAdjustmentInput,
    actorUserId: string,
  ): Promise<ScoreAdjustmentResult> {
    const current = await this.require(id);
    // Refreshed on every change, so the record always says what the calculation gave at the
    // moment somebody last overrode it.
    const calculated = calculatedLine(
      await this.scoreFor(current.scoreType, current.userId, current.month),
      current.criterion,
    );

    await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(ScoreAdjustmentEntity);
      // Locked so two administrators editing at once are applied one after the other, each
      // audited against what the other left rather than against a stale read.
      const row = await repository.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });

      if (!row) {
        throw notFound();
      }

      const before = auditValues(row);

      row.adjustedDeduction = input.adjustedDeduction ?? row.adjustedDeduction;
      row.adjustedCount =
        input.adjustedCount === undefined ? row.adjustedCount : input.adjustedCount;
      row.reason = input.reason;
      row.originalDeduction = calculated.deduction;
      row.originalCount = calculated.count;
      row.adjustedById = actorUserId;

      const saved = await repository.save(row);

      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.SCORE_ADJUSTMENT_UPDATED,
          entityType: 'score_adjustment',
          entityId: id,
          oldValues: before,
          newValues: auditValues(saved),
        },
        manager,
      );
    });

    return this.result(id);
  }

  /**
   * Resets a criterion to its calculated deduction by removing the override.
   *
   * The row goes, and the audit entry keeps what it held: the score is then exactly the
   * calculation again, and the history still shows that it once was not.
   */
  async remove(id: string, actorUserId: string): Promise<ScoreAdjustmentResult> {
    const removed = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(ScoreAdjustmentEntity);
      const row = await repository.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });

      if (!row) {
        throw notFound();
      }

      await repository.delete({ id });
      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.SCORE_ADJUSTMENT_REMOVED,
          entityType: 'score_adjustment',
          entityId: id,
          oldValues: auditValues(row),
        },
        manager,
      );

      return row;
    });

    return {
      adjustment: null,
      score: await this.scoreFor(removed.scoreType, removed.userId, removed.month),
    };
  }

  private async result(id: string): Promise<ScoreAdjustmentResult> {
    const row = await this.require(id);

    return {
      adjustment: toScoreAdjustment(row),
      score: await this.scoreFor(row.scoreType, row.userId, row.month),
    };
  }

  private async require(id: string): Promise<ScoreAdjustmentEntity> {
    const row = await this.adjustments.findOne({
      where: { id },
      relations: { user: true, adjustedBy: true },
    });

    if (!row) {
      throw notFound();
    }

    return row;
  }

  private scoreFor(
    scoreType: ScoreType,
    userId: string,
    month: string,
  ): Promise<AttendanceScore | LeaveScore> {
    return scoreType === 'ATTENDANCE'
      ? this.attendance.scoreFor(userId, month)
      : this.leaveScores.scoreFor(userId, month);
  }

  /**
   * Refuses a month that has not started. There is nothing calculated to correct yet, and an
   * override waiting in the future would apply to a month nobody has lived.
   */
  private async assertScorableMonth(month: string): Promise<void> {
    const current = monthOf(businessDate(await this.settings.timezone()));

    if (month > current) {
      throw new BadRequestException({
        code: 'SCORE_MONTH_INVALID',
        message: `${month} has not started yet; only the current month or an earlier one can be adjusted.`,
      });
    }
  }
}

/** The criterion has to be one the chosen score actually deducts for. */
export function assertCriterion(scoreType: ScoreType, criterion: string): void {
  if (!isCriterionOf(scoreType, criterion)) {
    throw new BadRequestException({
      code: 'SCORE_CRITERION_INVALID',
      message: `${criterion} is not a criterion of the ${scoreType.toLowerCase()} score.`,
    });
  }
}

/** What the calculation deducts for one criterion of a score. */
export function calculatedDeduction(
  score: AttendanceScore | LeaveScore,
  criterion: ScoreCriterion,
): number {
  return calculatedLine(score, criterion).deduction;
}

/** What the calculation gives for one criterion: its deduction and its count. */
export function calculatedLine(
  score: AttendanceScore | LeaveScore,
  criterion: ScoreCriterion,
): { deduction: number; count: number } {
  const line = (score.criteria as ScoreCriterionLine[]).find(
    (entry) => entry.criterion === criterion,
  );

  return { deduction: line?.calculatedDeduction ?? 0, count: line?.calculatedCount ?? 0 };
}

function duplicate(existingId: string | null): ConflictException {
  return new ConflictException({
    code: 'SCORE_ADJUSTMENT_EXISTS',
    message:
      'This criterion is already adjusted for that employee and month. Change or remove the existing adjustment instead.',
    ...(existingId ? { details: { existingId: [existingId] } } : {}),
  });
}

function notFound(): NotFoundException {
  return new NotFoundException({
    code: 'SCORE_ADJUSTMENT_NOT_FOUND',
    message: 'Score adjustment not found.',
  });
}

/** What the audit trail records for an adjustment: everything but the relations. */
function auditValues(row: ScoreAdjustmentEntity): Record<string, unknown> {
  return {
    userId: row.userId,
    scoreType: row.scoreType,
    month: row.month,
    criterion: row.criterion,
    originalDeduction: row.originalDeduction,
    adjustedDeduction: row.adjustedDeduction,
    originalCount: row.originalCount,
    adjustedCount: row.adjustedCount,
    reason: row.reason,
  };
}

export function toScoreAdjustment(row: ScoreAdjustmentEntity): ScoreAdjustment {
  if (!row.user) {
    throw new Error('A score adjustment must be loaded with its employee.');
  }

  return {
    id: row.id,
    employee: toPersonSummary(row.user),
    scoreType: row.scoreType,
    month: row.month,
    criterion: row.criterion,
    originalDeduction: row.originalDeduction,
    adjustedDeduction: row.adjustedDeduction,
    originalCount: row.originalCount,
    adjustedCount: row.adjustedCount,
    reason: row.reason,
    adjustedBy: row.adjustedBy ? toPersonSummary(row.adjustedBy) : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
