import type { AttendanceDay, AttendanceStatus } from '@repo/types';

import {
  attendanceScore,
  countableDays,
  countMonth,
  excessLateCount,
  FREE_LATE_ARRIVALS,
  MINIMUM_SCORE,
  monthOf,
  monthRange,
  STARTING_SCORE,
} from './attendance-score';

function day(
  attendanceStatus: AttendanceStatus,
  attendanceDate = '2026-09-01',
  unauthorised = false,
): AttendanceDay {
  return {
    id: `day-${attendanceStatus}-${attendanceDate}-${String(Math.random())}`,
    attendanceDate,
    firstClockInAt: null,
    lastClockOutAt: null,
    attendanceStatus,
    totalWorkSeconds: 0,
    requiresReview: false,
    note: null,
    unauthorizedAbsence: unauthorised ? { source: 'MANAGER', markedBy: null, note: null } : null,
  };
}

/** A gap the manager confirmed as an absence -- the only kind that costs anything. */
function absence(attendanceDate = '2026-09-01'): AttendanceDay {
  return day('ABSENT', attendanceDate, true);
}

describe('the monthly late allowance', () => {
  it('forgives the first two, and charges for the rest', () => {
    expect(excessLateCount(0)).toBe(0);
    expect(excessLateCount(FREE_LATE_ARRIVALS)).toBe(0);
    expect(excessLateCount(3)).toBe(1);
    expect(excessLateCount(4)).toBe(2);
  });

  it('never hands points back for arriving late', () => {
    // `lateCount - 2` is negative for a clean month, and subtracting a negative deduction
    // would score somebody above 100 for turning up on time.
    expect(excessLateCount(1)).toBe(0);
  });
});

describe('the score', () => {
  it('starts at 100 for a month with nothing to report', () => {
    expect(
      attendanceScore({ lateCount: 0, unauthorizedAbsenceCount: 0, otherViolationCount: 0 }),
    ).toBe(STARTING_SCORE);
  });

  it('is unmoved by late arrivals inside the allowance', () => {
    expect(
      attendanceScore({ lateCount: 2, unauthorizedAbsenceCount: 0, otherViolationCount: 0 }),
    ).toBe(100);
  });

  it('works the policy’s own example', () => {
    /*
     * Four late, one unauthorised absence, no other violation:
     *   excess late = 4 - 2 = 2
     *   100 - (2 x 10) - (1 x 20) = 60
     */
    expect(
      attendanceScore({ lateCount: 4, unauthorizedAbsenceCount: 1, otherViolationCount: 0 }),
    ).toBe(60);
  });

  it('charges twice as much for an unexcused absence as for a late arrival', () => {
    expect(
      attendanceScore({ lateCount: 3, unauthorizedAbsenceCount: 0, otherViolationCount: 0 }),
    ).toBe(90);
    expect(
      attendanceScore({ lateCount: 0, unauthorizedAbsenceCount: 1, otherViolationCount: 0 }),
    ).toBe(80);
    expect(
      attendanceScore({ lateCount: 0, unauthorizedAbsenceCount: 0, otherViolationCount: 1 }),
    ).toBe(90);
  });

  it('stops at zero rather than going negative', () => {
    // Five unexcused absences land exactly on nought, and a sixth cannot take it lower: the
    // card is a figure out of 100, and a negative one reads as broken rather than as bad.
    expect(
      attendanceScore({ lateCount: 0, unauthorizedAbsenceCount: 5, otherViolationCount: 0 }),
    ).toBe(0);
    expect(
      attendanceScore({ lateCount: 0, unauthorizedAbsenceCount: 6, otherViolationCount: 0 }),
    ).toBe(MINIMUM_SCORE);
    expect(
      attendanceScore({ lateCount: 12, unauthorizedAbsenceCount: 6, otherViolationCount: 3 }),
    ).toBe(0);
  });
});

describe('counting a month from its days', () => {
  it('counts late arrivals and confirmed absences, and nothing else', () => {
    /*
     * Leave, holidays and on-time days are all "nothing to report". The absence that counts
     * is a gap somebody confirmed -- the manager's mark, or a refused leave over it. A gap on
     * its own is unconfirmed and costs nothing: a missing clock-in is as often a forgotten
     * badge as a day off.
     */
    const counts = countMonth([
      day('LATE'),
      day('LATE'),
      day('LATE'),
      absence(),
      day('ABSENT'),
      day('ON_TIME'),
      day('BUFFER'),
      day('ON_LEAVE'),
      day('HOLIDAY'),
    ]);

    expect(counts).toEqual({
      lateCount: 3,
      unauthorizedAbsenceCount: 1,
      otherViolationCount: 0,
    });
    expect(attendanceScore(counts)).toBe(70);
  });

  it('does not count an arrival inside the grace period as late', () => {
    // `BUFFER` is the policy forgiving the arrival already; charging for it as well would
    // deduct twice for one decision the organisation made in the employee's favour.
    expect(countMonth([day('BUFFER'), day('BUFFER'), day('BUFFER')]).lateCount).toBe(0);
  });

  it('reports a clean month as a clean month', () => {
    expect(attendanceScore(countMonth([day('ON_TIME'), day('ON_LEAVE')]))).toBe(100);
  });
});

describe('the month a score covers', () => {
  it('names the month a date falls in', () => {
    expect(monthOf('2026-09-16')).toBe('2026-09');
  });

  it('spans a whole month, whatever its length', () => {
    expect(monthRange('2026-09')).toEqual({ from: '2026-09-01', to: '2026-09-30' });
    expect(monthRange('2026-01')).toEqual({ from: '2026-01-01', to: '2026-01-31' });
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('gets a leap February right rather than encoding 28', () => {
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });
});

describe('which days belong to the employment', () => {
  it('ignores the days before somebody joined', () => {
    /*
     * The bug this exists for: a month before somebody was hired has a working day with
     * nothing recorded on every date, which the series correctly calls an absence and which
     * would score a new joiner at minus several hundred for not yet having been employed.
     */
    const days = [
      day('ABSENT', '2026-09-01'),
      day('ABSENT', '2026-09-02'),
      day('LATE', '2026-09-03'),
      day('ON_TIME', '2026-09-04'),
    ];

    const counted = countableDays(days, '2026-09-03');

    expect(counted.map((one) => one.attendanceDate)).toEqual(['2026-09-03', '2026-09-04']);
    expect(attendanceScore(countMonth(counted))).toBe(100);
  });

  it('counts an absence on or after the joining date', () => {
    // Joining on the first means the whole month is theirs to answer for.
    const counted = countableDays([absence('2026-09-01')], '2026-09-01');

    expect(attendanceScore(countMonth(counted))).toBe(80);
  });

  it('falls back to the first evidence of employment when no joining date is recorded', () => {
    // A clock-in, approved leave or a holiday all count as evidence; the absences before the
    // first of them are dropped rather than invented.
    const counted = countableDays(
      [absence('2026-09-01'), day('ON_LEAVE', '2026-09-02'), absence('2026-09-03')],
      null,
    );

    expect(counted.map((one) => one.attendanceDate)).toEqual(['2026-09-02', '2026-09-03']);
    expect(countMonth(counted).unauthorizedAbsenceCount).toBe(1);
  });

  it('scores a month with no evidence at all as untouched', () => {
    // Nothing recorded and no joining date is a month nobody can reconstruct. Under-reporting
    // it beats deducting a hundred points from somebody who may not have been employed.
    expect(countableDays([day('ABSENT', '2026-07-01'), day('ABSENT', '2026-07-02')], null)).toEqual(
      [],
    );
    expect(attendanceScore(countMonth([]))).toBe(100);
  });

  it('reads the days in date order, whichever way it was handed them', () => {
    // The series answers newest first; this reasons about "before" and "after".
    const counted = countableDays(
      [day('ON_TIME', '2026-09-04'), day('ABSENT', '2026-09-01')],
      null,
    );

    expect(counted.map((one) => one.attendanceDate)).toEqual(['2026-09-04']);
  });
});
