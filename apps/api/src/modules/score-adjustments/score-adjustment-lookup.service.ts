import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { ScoreCriterion } from '@repo/types';
import { In, Repository } from 'typeorm';

import { ScoreAdjustmentEntity } from '../../database/entities';
import type { ScoreType } from '../../database/enums';
import { type CriterionOverride, type DeductionOverrides, NO_OVERRIDES } from './score-breakdown';

/**
 * Reads the overrides a month's scores are adjusted by.
 *
 * Its own small provider, apart from the service that writes adjustments, so the attendance
 * and leave scores can depend on it without depending on the module that depends on them.
 * One query per score request whether it is one person or the whole workforce, and none of
 * the scoring is done here -- this only says what was overridden.
 */
@Injectable()
export class ScoreAdjustmentLookup {
  constructor(
    @InjectRepository(ScoreAdjustmentEntity)
    private readonly adjustments: Repository<ScoreAdjustmentEntity>,
  ) {}

  /** Each person's overrides for the month, keyed by criterion. Absent means none. */
  async overridesFor(
    scoreType: ScoreType,
    month: string,
    userIds: readonly string[],
  ): Promise<Map<string, DeductionOverrides>> {
    const byUser = new Map<string, Map<ScoreCriterion, CriterionOverride>>();

    if (userIds.length === 0) {
      return byUser;
    }

    const rows = await this.adjustments.find({
      where: { scoreType, month, userId: In([...userIds]) },
      select: { userId: true, criterion: true, adjustedDeduction: true, adjustedCount: true },
    });

    for (const row of rows) {
      const overrides = byUser.get(row.userId) ?? new Map<ScoreCriterion, CriterionOverride>();
      overrides.set(row.criterion, {
        deduction: row.adjustedDeduction,
        count: row.adjustedCount ?? null,
      });
      byUser.set(row.userId, overrides);
    }

    return byUser;
  }

  /** One person's overrides for the month. */
  async overridesForOne(
    scoreType: ScoreType,
    month: string,
    userId: string,
  ): Promise<DeductionOverrides> {
    return (await this.overridesFor(scoreType, month, [userId])).get(userId) ?? NO_OVERRIDES;
  }
}
