import type { AttendanceDay, AttendanceStatus } from '@repo/types';

import {
  attendanceScore,
  countableDays,
  countedFrom,
  countMonth,
  excessLateCount,
  FREE_LATE_ARRIVALS,
  MINIMUM_SCORE,
  monthOf,
  monthRange,
  SCORE_STARTS_ON,
  STARTING_SCORE,
} from './attendance-score';

/** Before the score went live, so these tests are about employment and nothing else. */
const SINCE_ALWAYS = '2026-01-01';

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
    unauthorizedAbsence: unauthorised ? { source: 'NO_REQUEST', markedBy: null, note: null } : null,
  };
}

/** A working day missed with no leave asked for -- the kind of gap that costs anything. */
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
    expect(attendanceScore({ lateCount: 0, unauthorizedAbsenceCount: 0 })).toBe(STARTING_SCORE);
  });

  it('is unmoved by late arrivals inside the allowance', () => {
    expect(attendanceScore({ lateCount: 2, unauthorizedAbsenceCount: 0 })).toBe(100);
  });

  it('works the policy’s own example', () => {
    /*
     * Four late, one unauthorised absence:
     *   excess late = 4 - 2 = 2
     *   100 - (2 x 10) - (1 x 20) = 60
     */
    expect(attendanceScore({ lateCount: 4, unauthorizedAbsenceCount: 1 })).toBe(60);
  });

  it('charges twice as much for an unexcused absence as for a late arrival', () => {
    expect(attendanceScore({ lateCount: 3, unauthorizedAbsenceCount: 0 })).toBe(90);
    expect(attendanceScore({ lateCount: 0, unauthorizedAbsenceCount: 1 })).toBe(80);
  });

  it('stops at zero rather than going negative', () => {
    // Five unexcused absences land exactly on nought, and a sixth cannot take it lower: the
    // card is a figure out of 100, and a negative one reads as broken rather than as bad.
    expect(attendanceScore({ lateCount: 0, unauthorizedAbsenceCount: 5 })).toBe(0);
    expect(attendanceScore({ lateCount: 0, unauthorizedAbsenceCount: 6 })).toBe(MINIMUM_SCORE);
    expect(attendanceScore({ lateCount: 12, unauthorizedAbsenceCount: 6 })).toBe(0);
  });
});

describe('counting a month from its days', () => {
  it('counts late arrivals and unauthorised absences, and nothing else', () => {
    /*
     * Leave, holidays and on-time days are all "nothing to report". The absence that counts
     * is a gap with no leave asked for over it, or one the manager marked. A gap under a
     * request still waiting or refused carries no mark and costs nothing here: the refusal
     * is the leave score's to charge.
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

    expect(counts).toEqual({ lateCount: 3, unauthorizedAbsenceCount: 1 });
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

    const counted = countableDays(days, '2026-09-03', SINCE_ALWAYS);

    expect(counted.map((one) => one.attendanceDate)).toEqual(['2026-09-03', '2026-09-04']);
    expect(attendanceScore(countMonth(counted))).toBe(100);
  });

  it('counts an absence on or after the joining date', () => {
    // Joining on the first means the whole month is theirs to answer for.
    const counted = countableDays([absence('2026-09-01')], '2026-09-01', SINCE_ALWAYS);

    expect(attendanceScore(countMonth(counted))).toBe(80);
  });

  it('falls back to the first evidence of employment when no joining date is recorded', () => {
    // A clock-in, approved leave or a holiday all count as evidence; the absences before the
    // first of them are dropped rather than invented.
    const counted = countableDays(
      [absence('2026-09-01'), day('ON_LEAVE', '2026-09-02'), absence('2026-09-03')],
      null,
      SINCE_ALWAYS,
    );

    expect(counted.map((one) => one.attendanceDate)).toEqual(['2026-09-02', '2026-09-03']);
    expect(countMonth(counted).unauthorizedAbsenceCount).toBe(1);
  });

  it('scores a month with no evidence at all as untouched', () => {
    // Nothing recorded and no joining date is a month nobody can reconstruct. Under-reporting
    // it beats deducting a hundred points from somebody who may not have been employed.
    expect(
      countableDays([day('ABSENT', '2026-07-01'), day('ABSENT', '2026-07-02')], null, SINCE_ALWAYS),
    ).toEqual([]);
    expect(attendanceScore(countMonth([]))).toBe(100);
  });

  it('reads the days in date order, whichever way it was handed them', () => {
    // The series answers newest first; this reasons about "before" and "after".
    const counted = countableDays(
      [day('ON_TIME', '2026-09-04'), day('ABSENT', '2026-09-01')],
      null,
      SINCE_ALWAYS,
    );

    expect(counted.map((one) => one.attendanceDate)).toEqual(['2026-09-04']);
  });
});

describe('the day the score went live', () => {
  it('is 18 September 2026', () => {
    expect(SCORE_STARTS_ON).toBe('2026-09-18');
  });

  it('counts nothing before it, absences and late arrivals alike', () => {
    /*
     * The same protection the leave score has. Every working day before the rule was
     * announced reads as an absence for anybody who did not clock in through the system,
     * and holding those days against people would put the whole workforce at nought on the
     * day the score appeared.
     */
    const counted = countableDays(
      [
        absence('2026-09-14'),
        day('LATE', '2026-09-15'),
        absence('2026-09-17'),
        absence('2026-09-18'),
        day('LATE', '2026-09-21'),
      ],
      '2026-01-01',
    );

    expect(counted.map((one) => one.attendanceDate)).toEqual(['2026-09-18', '2026-09-21']);
    expect(countMonth(counted)).toEqual({ lateCount: 1, unauthorizedAbsenceCount: 1 });
  });

  it('says which day a month was counted from', () => {
    // The later of the month's start, the joining date and the go-live day.
    expect(countedFrom('2026-09', '2026-01-01')).toBe('2026-09-18');
    expect(countedFrom('2026-09', '2026-09-22')).toBe('2026-09-22');
    expect(countedFrom('2026-10', '2026-01-01')).toBe('2026-10-01');
    expect(countedFrom('2026-08', null)).toBe('2026-09-18');
  });
});
