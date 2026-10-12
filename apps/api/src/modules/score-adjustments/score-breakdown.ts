import type { ScoreCriterion, ScoreCriterionLine } from '@repo/types';

/** A score, calculated and as it stands after any administrator adjustment. */
export interface ScoreBreakdown<C extends ScoreCriterion> {
  score: number;
  calculatedScore: number;
  adjusted: boolean;
  criteria: ScoreCriterionLine<C>[];
}

/** What an administrator set for one criterion: the points, and the count when they set one. */
export interface CriterionOverride {
  deduction: number;
  /** Null when only the points were changed: the count stays the calculated one. */
  count: number | null;
}

/** The overrides an administrator made this month, by criterion. */
export type DeductionOverrides = ReadonlyMap<ScoreCriterion, CriterionOverride>;

export const NO_OVERRIDES: DeductionOverrides = new Map();

/** One criterion as the records give it: how many, what each costs, and the total. */
export interface CalculatedCriterion {
  count: number;
  pointsEach: number;
  deduction: number;
}

/**
 * Applies an administrator's overrides to a month's calculated deductions.
 *
 * The one place the two meet, for both scores. Each criterion subtracts either its
 * calculated deduction or, when one exists, the override; the floor applies to the total,
 * exactly as it always has. A count override changes the count the score reports and
 * nothing else -- the points are whatever the administrator set beside it. With no
 * overrides the result is the calculation unchanged -- `score` and `calculatedScore` are the
 * same number -- which is what keeps every existing score identical until somebody adjusts
 * one.
 *
 * `order` fixes the order the criteria are listed in, so a screen does not reshuffle them.
 */
export function applyAdjustments<C extends ScoreCriterion>(
  order: readonly C[],
  calculated: Readonly<Record<C, CalculatedCriterion>>,
  overrides: DeductionOverrides,
  scale: { starting: number; minimum: number },
): ScoreBreakdown<C> {
  const criteria = order.map((criterion): ScoreCriterionLine<C> => {
    const override = overrides.get(criterion);
    const figures = calculated[criterion];

    return {
      criterion,
      calculatedDeduction: figures.deduction,
      deduction: override?.deduction ?? figures.deduction,
      calculatedCount: figures.count,
      count: override?.count ?? figures.count,
      pointsEach: figures.pointsEach,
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

/** The count a score reports for one criterion, after any override. */
export function countOf<C extends ScoreCriterion>(
  breakdown: ScoreBreakdown<C>,
  criterion: C,
): number {
  return breakdown.criteria.find((line) => line.criterion === criterion)?.count ?? 0;
}
