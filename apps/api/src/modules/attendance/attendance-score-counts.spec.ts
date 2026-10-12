import type { AttendanceDay } from '@repo/types';

import { toScore } from './attendance.service';

const EMPLOYEE = {
  id: 'emp-1',
  fullName: 'John Doe',
  employeeId: 'EMP001',
  employeeCode: 'BLT-0001',
  avatarUrl: null,
  designation: null,
  department: null,
} as unknown as Parameters<typeof toScore>[0];

function day(date: string, status: 'LATE' | 'ABSENT' | 'PRESENT', unauthorized = false) {
  return {
    attendanceDate: date,
    attendanceStatus: status,
    unauthorizedAbsence: unauthorized ? { kind: 'NO_LEAVE' } : null,
  } as unknown as AttendanceDay;
}

/** Five late arrivals (two forgiven, three charged) and one unauthorised absence. */
const DAYS = [
  day('2026-09-01', 'LATE'),
  day('2026-09-02', 'LATE'),
  day('2026-09-03', 'LATE'),
  day('2026-09-04', 'LATE'),
  day('2026-09-07', 'LATE'),
  day('2026-09-08', 'ABSENT', true),
];

describe("the counts on a month's attendance score", () => {
  it('are the records’ counts when nothing was corrected', () => {
    const score = toScore(EMPLOYEE, '2026-09', DAYS, '2026-09-01');

    expect(score).toMatchObject({
      lateCount: 5,
      excessLateCount: 3,
      unauthorizedAbsenceCount: 1,
      score: 50,
    });
  });

  it('report a corrected absence count, as the card shows it', () => {
    const score = toScore(
      EMPLOYEE,
      '2026-09',
      DAYS,
      '2026-09-01',
      new Map([['UNAUTHORIZED_ABSENCE', { deduction: 0, count: 0 }]]),
    );

    expect(score.unauthorizedAbsenceCount).toBe(0);
    expect(score.score).toBe(70);
    expect(score.calculatedScore).toBe(50);
  });

  it('move the late total with a corrected excess, the allowance still spent first', () => {
    const score = toScore(
      EMPLOYEE,
      '2026-09',
      DAYS,
      '2026-09-01',
      new Map([['EXCESS_LATE', { deduction: 10, count: 1 }]]),
    );

    expect(score.excessLateCount).toBe(1);
    expect(score.lateCount).toBe(3);
    expect(score.score).toBe(70);
  });

  it('keep the records’ counts when only the points were changed', () => {
    const score = toScore(
      EMPLOYEE,
      '2026-09',
      DAYS,
      '2026-09-01',
      new Map([['UNAUTHORIZED_ABSENCE', { deduction: 0, count: null }]]),
    );

    expect(score.unauthorizedAbsenceCount).toBe(1);
    expect(score.score).toBe(70);
  });
});
