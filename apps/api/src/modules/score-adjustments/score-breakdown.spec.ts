import { SCORE_CRITERIA, type ScoreCriterion } from '@repo/types';

import {
  attendanceDeductions,
  attendanceScore,
  MINIMUM_SCORE,
  STARTING_SCORE,
} from '../attendance/attendance-score';
import { leaveDeductions, leaveScore } from '../leave/leave-score';
import { applyAdjustments, NO_OVERRIDES } from './score-breakdown';

const SCALE = { starting: STARTING_SCORE, minimum: MINIMUM_SCORE };

function attendance(
  lateCount: number,
  unauthorizedAbsenceCount: number,
  overrides: ReadonlyMap<ScoreCriterion, number> = NO_OVERRIDES,
) {
  return applyAdjustments(
    SCORE_CRITERIA.ATTENDANCE,
    attendanceDeductions({ lateCount, unauthorizedAbsenceCount }),
    overrides,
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
            leaveDeductions(counts),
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
      { criterion: 'EXCESS_LATE', calculatedDeduction: 20, deduction: 20, adjusted: false },
      {
        criterion: 'UNAUTHORIZED_ABSENCE',
        calculatedDeduction: 20,
        deduction: 20,
        adjusted: false,
      },
    ]);
  });
});

describe('a score with an adjustment', () => {
  it('waives the unauthorised-absence penalty from the feature request', () => {
    // One unauthorised absence: 100 - 20 = 80. The administrator finds it was a data error.
    const breakdown = attendance(0, 1, new Map([['UNAUTHORIZED_ABSENCE', 0]]));

    expect(breakdown.calculatedScore).toBe(80);
    expect(breakdown.score).toBe(100);
    expect(breakdown.adjusted).toBe(true);
    expect(breakdown.criteria[1]).toEqual({
      criterion: 'UNAUTHORIZED_ABSENCE',
      calculatedDeduction: 20,
      deduction: 0,
      adjusted: true,
    });
  });

  it('leaves every other criterion as calculated', () => {
    const breakdown = attendance(5, 1, new Map([['UNAUTHORIZED_ABSENCE', 0]]));

    // Five late arrivals, two forgiven: 30 points, untouched by the absence override.
    expect(breakdown.criteria[0]).toMatchObject({ deduction: 30, adjusted: false });
    expect(breakdown.score).toBe(70);
    expect(breakdown.calculatedScore).toBe(50);
  });

  it('can also raise a deduction the calculation missed', () => {
    const breakdown = attendance(0, 0, new Map([['UNAUTHORIZED_ABSENCE', 20]]));

    expect(breakdown.calculatedScore).toBe(100);
    expect(breakdown.score).toBe(80);
  });

  it('keeps the floor on the adjusted total', () => {
    expect(attendance(0, 2, new Map([['EXCESS_LATE', 100]])).score).toBe(MINIMUM_SCORE);
  });

  it('applies the same way to the leave score', () => {
    const breakdown = applyAdjustments(
      SCORE_CRITERIA.LEAVE,
      leaveDeductions({
        outOfPolicyRequestCount: 1,
        missingHandoverCount: 1,
        unapprovedLeaveCount: 1,
      }),
      new Map([['UNAPPROVED_LEAVE', 0]]),
      SCALE,
    );

    expect(breakdown.calculatedScore).toBe(60);
    expect(breakdown.score).toBe(80);
  });

  it('ignores an override for a criterion the score does not have', () => {
    // Defence in depth: the service and the database both refuse one, and if one existed the
    // score would still be computed only from its own criteria.
    expect(attendance(0, 1, new Map([['UNAPPROVED_LEAVE', 0]])).score).toBe(80);
  });
});
