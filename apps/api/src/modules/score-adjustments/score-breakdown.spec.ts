import { SCORE_CRITERIA, type ScoreCriterion } from '@repo/types';

import {
  attendanceCriteria,
  attendanceScore,
  MINIMUM_SCORE,
  STARTING_SCORE,
} from '../attendance/attendance-score';
import { leaveCriteria, leaveScore } from '../leave/leave-score';
import {
  applyAdjustments,
  countOf,
  type CriterionOverride,
  type DeductionOverrides,
  NO_OVERRIDES,
} from './score-breakdown';

const SCALE = { starting: STARTING_SCORE, minimum: MINIMUM_SCORE };

/** An override of the points only, as every adjustment was before counts could be changed. */
function points(deduction: number): CriterionOverride {
  return { deduction, count: null };
}

function overrides(entries: [ScoreCriterion, CriterionOverride][]): DeductionOverrides {
  return new Map(entries);
}

function attendance(
  lateCount: number,
  unauthorizedAbsenceCount: number,
  adjustments: DeductionOverrides = NO_OVERRIDES,
) {
  return applyAdjustments(
    SCORE_CRITERIA.ATTENDANCE,
    attendanceCriteria({ lateCount, unauthorizedAbsenceCount }),
    adjustments,
    SCALE,
  );
}

describe('a score with no adjustments', () => {
  it('is exactly the attendance score it always was, for every combination', () => {
    // The regression guarantee: until somebody adjusts a score, nothing about it changes.
    for (let late = 0; late <= 12; late += 1) {
      for (let absent = 0; absent <= 7; absent += 1) {
        const counts = { lateCount: late, unauthorizedAbsenceCount: absent };
        const breakdown = attendance(late, absent);

        expect(breakdown.score).toBe(attendanceScore(counts));
        expect(breakdown.calculatedScore).toBe(attendanceScore(counts));
        expect(breakdown.adjusted).toBe(false);
      }
    }
  });

  it('is exactly the leave score it always was, for every combination', () => {
    for (let late = 0; late <= 6; late += 1) {
      for (let handover = 0; handover <= 6; handover += 1) {
        for (let unapproved = 0; unapproved <= 5; unapproved += 1) {
          const counts = {
            outOfPolicyRequestCount: late,
            missingHandoverCount: handover,
            unapprovedLeaveCount: unapproved,
          };
          const breakdown = applyAdjustments(
            SCORE_CRITERIA.LEAVE,
            leaveCriteria(counts),
            NO_OVERRIDES,
            SCALE,
          );

          expect(breakdown.score).toBe(leaveScore(counts));
          expect(breakdown.calculatedScore).toBe(leaveScore(counts));
        }
      }
    }
  });

  it('lists every criterion of its score, in a fixed order, as calculated', () => {
    expect(attendance(4, 1).criteria).toEqual([
      {
        criterion: 'EXCESS_LATE',
        calculatedDeduction: 20,
        deduction: 20,
        calculatedCount: 2,
        count: 2,
        pointsEach: 10,
        adjusted: false,
      },
      {
        criterion: 'UNAUTHORIZED_ABSENCE',
        calculatedDeduction: 20,
        deduction: 20,
        calculatedCount: 1,
        count: 1,
        pointsEach: 20,
        adjusted: false,
      },
    ]);
  });
});

describe('a score with an adjustment', () => {
  it('waives the unauthorised-absence penalty from the feature request', () => {
    // One unauthorised absence: 100 - 20 = 80. The administrator finds it was a data error.
    const breakdown = attendance(0, 1, overrides([['UNAUTHORIZED_ABSENCE', points(0)]]));

    expect(breakdown.calculatedScore).toBe(80);
    expect(breakdown.score).toBe(100);
    expect(breakdown.adjusted).toBe(true);
    expect(breakdown.criteria[1]).toMatchObject({
      criterion: 'UNAUTHORIZED_ABSENCE',
      calculatedDeduction: 20,
      deduction: 0,
      adjusted: true,
    });
  });

  it('leaves every other criterion as calculated', () => {
    const breakdown = attendance(5, 1, overrides([['UNAUTHORIZED_ABSENCE', points(0)]]));

    // Five late arrivals, two forgiven: 30 points, untouched by the absence override.
    expect(breakdown.criteria[0]).toMatchObject({ deduction: 30, adjusted: false });
    expect(breakdown.score).toBe(70);
    expect(breakdown.calculatedScore).toBe(50);
  });

  it('can also raise a deduction the calculation missed', () => {
    const breakdown = attendance(0, 0, overrides([['UNAUTHORIZED_ABSENCE', points(20)]]));

    expect(breakdown.calculatedScore).toBe(100);
    expect(breakdown.score).toBe(80);
  });

  it('keeps the floor on the adjusted total', () => {
    expect(attendance(0, 2, overrides([['EXCESS_LATE', points(100)]])).score).toBe(MINIMUM_SCORE);
  });

  it('applies the same way to the leave score', () => {
    const breakdown = applyAdjustments(
      SCORE_CRITERIA.LEAVE,
      leaveCriteria({
        outOfPolicyRequestCount: 1,
        missingHandoverCount: 1,
        unapprovedLeaveCount: 1,
      }),
      overrides([['UNAPPROVED_LEAVE', points(0)]]),
      SCALE,
    );

    expect(breakdown.calculatedScore).toBe(60);
    expect(breakdown.score).toBe(80);
  });

  it('ignores an override for a criterion the score does not have', () => {
    // Defence in depth: the service and the database both refuse one, and if one existed the
    // score would still be computed only from its own criteria.
    expect(attendance(0, 1, overrides([['UNAPPROVED_LEAVE', points(0)]])).score).toBe(80);
  });
});

describe('a score whose count was corrected', () => {
  it('reports the corrected count, with the calculated one kept beside it', () => {
    // The feature request: one unauthorised absence becomes none, points and count alike.
    const breakdown = attendance(
      0,
      1,
      overrides([['UNAUTHORIZED_ABSENCE', { deduction: 0, count: 0 }]]),
    );

    expect(breakdown.criteria[1]).toMatchObject({
      calculatedCount: 1,
      count: 0,
      calculatedDeduction: 20,
      deduction: 0,
      adjusted: true,
    });
    expect(countOf(breakdown, 'UNAUTHORIZED_ABSENCE')).toBe(0);
    expect(breakdown.score).toBe(100);
  });

  it('keeps the calculated count when only the points were changed', () => {
    const breakdown = attendance(0, 1, overrides([['UNAUTHORIZED_ABSENCE', points(0)]]));

    expect(countOf(breakdown, 'UNAUTHORIZED_ABSENCE')).toBe(1);
  });

  it('takes the points as set, whatever the count says', () => {
    // An administrator may clear the count and still leave a partial deduction, or the
    // reverse; the score subtracts the points they chose.
    const breakdown = attendance(
      0,
      2,
      overrides([['UNAUTHORIZED_ABSENCE', { deduction: 10, count: 1 }]]),
    );

    expect(breakdown.score).toBe(90);
    expect(countOf(breakdown, 'UNAUTHORIZED_ABSENCE')).toBe(1);
  });

  it('corrects leave counts the same way', () => {
    const breakdown = applyAdjustments(
      SCORE_CRITERIA.LEAVE,
      leaveCriteria({
        outOfPolicyRequestCount: 2,
        missingHandoverCount: 0,
        unapprovedLeaveCount: 1,
      }),
      overrides([['OUT_OF_POLICY_REQUEST', { deduction: 10, count: 1 }]]),
      SCALE,
    );

    expect(countOf(breakdown, 'OUT_OF_POLICY_REQUEST')).toBe(1);
    expect(countOf(breakdown, 'UNAPPROVED_LEAVE')).toBe(1);
    expect(breakdown.score).toBe(70);
  });
});
