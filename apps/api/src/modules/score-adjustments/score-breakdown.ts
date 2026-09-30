import type { ScoreCriterion, ScoreCriterionLine } from '@repo/types';

/** A score, calculated and as it stands after any administrator adjustment. */
export interface ScoreBreakdown<C extends ScoreCriterion> {
  score: number;
  calculatedScore: number;
  adjusted: boolean;
  criteria: ScoreCriterionLine<C>[];
}

/** The deduction an administrator set for each criterion they adjusted this month. */
export type DeductionOverrides = ReadonlyMap<ScoreCriterion, number>;

export const NO_OVERRIDES: DeductionOverrides = new Map();

/**
 * Applies an administrator's overrides to a month's calculated deductions.
 *
 * The one place the two meet, for both scores. Each criterion subtracts either its
 * calculated deduction or, when one exists, the override; the floor applies to the total,
 * exactly as it always has. With no overrides the result is the calculation unchanged --
 * `score` and `calculatedScore` are the same number -- which is what keeps every existing
 * score identical until somebody adjusts one.
 *
 * `order` fixes the order the criteria are listed in, so a screen does not reshuffle them.
 */
export function applyAdjustments<C extends ScoreCriterion>(
  order: readonly C[],
  calculated: Readonly<Record<C, number>>,
  overrides: DeductionOverrides,
  scale: { starting: number; minimum: number },
): ScoreBreakdown<C> {
  const criteria = order.map((criterion) => {
    const override = overrides.get(criterion);

    return {
      criterion,
      calculatedDeduction: calculated[criterion],
      deduction: override ?? calculated[criterion],
      adjusted: override !== undefined,
    };
  });

  const total = (pick: (line: ScoreCriterionLine<C>) => number): number =>
    Math.max(scale.minimum, scale.starting - criteria.reduce((sum, line) => sum + pick(line), 0));

  return {
    score: total((line) => line.deduction),
    calculatedScore: total((line) => line.calculatedDeduction),
    adjusted: criteria.some((line) => line.adjusted),
    criteria,
  };
}
