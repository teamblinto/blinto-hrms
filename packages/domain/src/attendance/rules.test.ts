import type { OfficeTime } from '@repo/types';
import { describe, expect, it } from 'vitest';

import { AWARD_LABEL, awardHeading, awardState, awardText, championRule, missRule } from './award';
import {
  canCorrect,
  exceptionNote,
  exceptionReason,
  fixDays,
  notEligibleMessage,
  recordedText,
  validateCorrectionTimes,
} from './corrections';
import { type DayInput, dayRecords } from './day-record';
import { canWarn, lateNote, lateStage, lateStepText, warnFrom } from './late';
import {
  attendanceScore,
  integrationCounts,
  lateAllowanceText,
  leaveDaysIn,
  monthKpis,
} from './scores';

const OT: OfficeTime = {
  effectiveFrom: '2000-01-01',
  start: 510,
  end: 1020,
  breakStart: 780,
  breakEnd: 855,
  graceMinutes: 15,
  latestArrival: 570,
  monthlyLateLimit: 2,
};
const holidays = new Set(['2026-12-16']);
const ctx = { joinedOn: '2026-01-05', today: '2026-12-10', nowMinutes: 600 };
// Working days of December 2026 (Dec 16 is a holiday).
const DEC = [
  '01',
  '02',
  '03',
  '04',
  '07',
  '08',
  '09',
  '10',
  '11',
  '14',
  '15',
  '17',
  '18',
  '21',
  '22',
  '23',
  '24',
  '25',
  '28',
  '29',
  '30',
  '31',
].map((d) => `2026-12-${d}`);

/** in: minutes, 'L' leave, '' no clock-in; days after today have no record. */
function month(ins: Record<string, number | 'L' | ''>, over: Partial<DayInput> = {}) {
  return dayRecords(
    DEC.map((date) => {
      const v = ins[date] ?? (date <= ctx.today ? 500 : '');
      return {
        date,
        working: true,
        officeTime: OT,
        leave: v === 'L' ? ('FULL' as const) : null,
        clockIn: typeof v === 'number' ? v : null,
        clockOut: typeof v === 'number' && date < ctx.today ? 1020 : null,
        excused: false,
        ...over,
      };
    }),
    ctx,
  );
}

describe('late steps', () => {
  it('within the allowance: warn "Allowance used", bad D12 text', () => {
    expect(lateStepText(1, 'warn', OT)).toBe('Allowance used');
    expect(lateStepText(2, 'bad', OT)).toBe('After 9:30, HR review');
  });

  it('past the allowance: the four steps, capped', () => {
    expect([3, 4, 5, 6, 9].map((n) => lateStepText(n, 'warn', OT))).toEqual([
      'Reminder sent',
      'Coaching notice to employee, lead and HR',
      'Formal warning due',
      'HR and manager review',
      'HR and manager review',
    ]);
    expect(lateNote(3, 'Reminder sent')).toBe('Late #3: Reminder sent');
  });

  it('the step someone is at this month (stepChip, late.js)', () => {
    expect(warnFrom(2)).toBe(5);
    expect([0, 1, 2, 3, 4, 5, 8].map((n) => lateStage(n, 2, null).text)).toEqual([
      'No late days',
      'Within the allowance',
      'Within the allowance',
      'Reminder sent',
      'Coaching notice sent',
      'Warning due',
      'Warning due',
    ]);
    expect(lateStage(5, 2, 'ISSUED')).toEqual({ kind: 'warn', text: 'Waiting for employee' });
    expect(lateStage(5, 2, 'CONFIRMED')).toEqual({ kind: 'bad', text: 'Warning confirmed' });
  });

  it('HR can warn past the allowance, once at a time, and again only for a new late day', () => {
    const base = { manages: true, late: 3, limit: 2, lastLateDay: '2026-12-09', warning: null };
    expect(canWarn(base)).toBe(true);
    expect(canWarn({ ...base, late: 2 })).toBe(false);
    expect(canWarn({ ...base, manages: false })).toBe(false);
    expect(canWarn({ ...base, warning: { status: 'EXPLAINED', decidedOn: null } })).toBe(false);
    const decided = (decidedOn: string) =>
      canWarn({ ...base, warning: { status: 'WITHDRAWN', decidedOn } });
    expect(decided('2026-12-09')).toBe(false);
    expect(decided('2026-12-08')).toBe(true);
  });
});

describe('awards (D3)', () => {
  const state = (ins: Record<string, number | 'L' | ''>, limit = 2, today = ctx.today) =>
    awardState({ days: month(ins), today, limit });

  it('no late arrivals → Perfect Attendant, on track while days are left', () => {
    const s = state({});
    expect(s).toMatchObject({
      award: 'PERFECT_ATTENDANT',
      late: 0,
      over: false,
      gap: false,
      done: 8,
    });
    // Today (Dec 10) is clocked in, so left = Dec 11 .. Dec 31 working days.
    expect(s.left).toBe(14);
  });

  it('1..L allowed late arrivals → Time Champion', () => {
    expect(state({ '2026-12-02': 540 }).award).toBe('TIME_CHAMPION');
    expect(state({ '2026-12-02': 540, '2026-12-03': 560 }).award).toBe('TIME_CHAMPION');
  });

  it('more than L, any arrival after the latest time, or a missed day → none', () => {
    expect(state({ '2026-12-02': 540, '2026-12-03': 540, '2026-12-04': 540 }).award).toBe('NONE');
    expect(state({ '2026-12-02': 600 })).toMatchObject({ award: 'NONE', over: true });
    expect(state({ '2026-12-02': '' })).toMatchObject({ award: 'NONE', gap: true });
  });

  it('today without a clock-in is not a gap, and leave days are not left', () => {
    const s = state({ '2026-12-10': '', '2026-12-11': 'L' });
    expect(s.gap).toBe(false);
    expect(s.left).toBe(14); // today counts, the leave day does not
  });

  it('L = 0: any late day loses', () => {
    expect(state({ '2026-12-02': 540 }, 0).award).toBe('NONE');
    expect(state({}, 0).award).toBe('PERFECT_ATTENDANT');
  });

  it('closing judges every day of the month', () => {
    const days = month(Object.fromEntries(DEC.map((d) => [d, 500])));
    expect(awardState({ days, today: '2027-01-05', limit: 2 })).toMatchObject({
      award: 'PERFECT_ATTENDANT',
      left: 0,
      done: 22,
    });
  });

  it('nobody employed during the month wins nothing', () => {
    const days = dayRecords(
      DEC.map((date) => ({
        date,
        working: true,
        officeTime: OT,
        leave: null,
        clockIn: null,
        clockOut: null,
        excused: false,
      })),
      { ...ctx, joinedOn: '2027-01-04' },
    );
    expect(awardState({ days, today: '2027-01-05', limit: 2 }).award).toBe('NONE');
  });

  it('fixable when a bad day can still be corrected', () => {
    const days = month({ '2026-12-09': 600 });
    expect(
      awardState({ days, today: ctx.today, limit: 2, canCorrect: (d) => d === '2026-12-09' })
        .fixable,
    ).toBe(true);
  });

  it('texts per outcome (award.js with D3 names)', () => {
    const times = { onTimeBy: 525, latestBy: 570 };
    const base = { late: 0, over: false, gap: false, fixable: false, left: 3, done: 5 };
    expect(awardText({ ...base, award: 'PERFECT_ATTENDANT' }, 2, times)).toBe(
      'No late arrivals this month. Arrive by 8:45 AM for the next 3 working days to win.',
    );
    expect(awardText({ ...base, award: 'PERFECT_ATTENDANT', left: 0 }, 2, times)).toBe(
      'No late arrivals this month. Well done.',
    );
    expect(awardText({ ...base, award: 'TIME_CHAMPION', late: 1 }, 2, times)).toBe(
      '1 of 2 allowed late arrivals used. Arrive by 8:45 AM to keep the other one.',
    );
    expect(awardText({ ...base, award: 'TIME_CHAMPION', late: 2, left: 1 }, 2, times)).toBe(
      'Both allowed late arrivals are used. Arrive by 8:45 AM for the next 1 working day to win.',
    );
    expect(awardText({ ...base, award: 'TIME_CHAMPION', late: 3 }, 3, times)).toContain(
      'All 3 allowed late arrivals are used.',
    );
    expect(awardText({ ...base, award: 'TIME_CHAMPION', late: 1, left: 0 }, 2, times)).toBe(
      'You stayed within the 2 allowed. Well done.',
    );
    expect(awardText({ ...base, award: 'NONE', over: true, fixable: true }, 2, times)).toBe(
      'An arrival after 9:30 AM does not count as an allowed late arrival. If the time is wrong, request a correction.',
    );
    expect(awardText({ ...base, award: 'NONE', over: true }, 2, times)).toContain(
      'A new month starts fresh.',
    );
    expect(awardText({ ...base, award: 'NONE', gap: true }, 2, times)).toBe(
      'A working day has no clock in. A new month starts fresh.',
    );
    expect(awardText({ ...base, award: 'NONE', late: 3 }, 2, times)).toBe(
      '3 late arrivals this month. The limit is 2. A new month starts fresh.',
    );
    expect(awardHeading({ award: 'TIME_CHAMPION', left: 2 })).toBe(
      'You are on track for Time Champion',
    );
    expect(awardHeading({ award: 'PERFECT_ATTENDANT', left: 0 })).toBe('You won Perfect Attendant');
    expect(awardHeading({ award: 'NONE', left: 0 })).toBe('No award this month');
    expect([championRule(0), championRule(1), championRule(2)]).toEqual([
      'No late arrivals are allowed now',
      'Up to 1 allowed late arrival',
      'Up to 2 allowed late arrivals',
    ]);
    expect(missRule(0)).toBe('A late arrival, or a missed day');
    expect(missRule(2)).toBe('More than 2 late arrivals, or a missed day');
    expect(AWARD_LABEL.NONE).toBe('None');
  });
});

describe('corrections', () => {
  it('FIX_DAYS: latest 2 working days, today included (D2)', () => {
    expect(fixDays('2026-12-10', holidays)).toEqual(['2026-12-10', '2026-12-09']);
    expect(fixDays('2026-12-07', holidays)).toEqual(['2026-12-07', '2026-12-04']); // Monday → Friday
    expect(fixDays('2026-12-06', holidays)).toEqual(['2026-12-04', '2026-12-03']); // Sunday
    expect(fixDays('2026-12-17', holidays)).toEqual(['2026-12-17', '2026-12-15']); // skips the holiday
  });

  it('canCorrect', () => {
    const rec = (
      status: 'ok' | 'leave' | 'none',
      result: string,
      date = '2026-12-10',
      half: string | null = null,
    ) => ({ date, status, result, half }) as never;
    const fd = ['2026-12-10', '2026-12-09'];
    const ok = { hasCorrections: true, hasCorrection: false, fixDays: fd };
    expect(canCorrect({ ...ok, record: rec('ok', 'ON_TIME') })).toBe(true);
    expect(canCorrect({ ...ok, record: rec('none', 'NOT_CLOCKED_IN', '2026-12-09') })).toBe(true);
    expect(canCorrect({ ...ok, record: rec('ok', 'ON_TIME', '2026-12-08') })).toBe(false);
    expect(canCorrect({ ...ok, record: rec('leave', 'ON_LEAVE') })).toBe(false);
    expect(canCorrect({ ...ok, record: rec('ok', 'ON_TIME', '2026-12-10', 'PM') })).toBe(false);
    expect(canCorrect({ ...ok, record: rec('none', 'NOT_EMPLOYED') })).toBe(false);
    expect(canCorrect({ ...ok, hasCorrection: true, record: rec('ok', 'ON_TIME') })).toBe(false);
    expect(canCorrect({ ...ok, hasCorrections: false, record: rec('ok', 'ON_TIME') })).toBe(false);
    expect(notEligibleMessage(true)).toBe('You have already requested a correction for this day');
    expect(notEligibleMessage(false)).toBe(
      'Corrections can only be requested for the latest 2 working days',
    );
  });

  it('validates requested times', () => {
    const base = { date: '2026-12-09', today: '2026-12-10', nowMinutes: 600, live: false };
    expect(validateCorrectionTimes({ ...base, clockIn: undefined, clockOut: 1020 })).toEqual({
      field: 'clockIn',
      message: 'This field is required.',
    });
    expect(validateCorrectionTimes({ ...base, clockIn: 510, clockOut: null })).toEqual({
      field: 'clockOut',
      message: 'This field is required.',
    });
    expect(validateCorrectionTimes({ ...base, clockIn: 510, clockOut: 510 })).toEqual({
      field: 'clockOut',
      message: 'Clock out must be after clock in.',
    });
    expect(validateCorrectionTimes({ ...base, clockIn: 510, clockOut: 1020 })).toBeNull();
    const t = { ...base, date: '2026-12-10' };
    expect(validateCorrectionTimes({ ...t, clockIn: 510, clockOut: null })).toBeNull();
    expect(validateCorrectionTimes({ ...t, clockIn: 601, clockOut: null })).toEqual({
      field: 'clockIn',
      message: 'Use a time that has already passed.',
    });
    expect(validateCorrectionTimes({ ...t, clockIn: 510, clockOut: 601 })).toEqual({
      field: 'clockOut',
      message: 'Use a time that has already passed.',
    });
    expect(
      validateCorrectionTimes({ ...base, live: true, clockIn: 510, clockOut: null }),
    ).toBeNull();
  });

  it('texts', () => {
    expect(recordedText({ date: '2026-12-09', clockIn: null, clockOut: null, live: false })).toBe(
      'Recorded for Wed, Dec 9: no clock in.',
    );
    expect(recordedText({ date: '2026-12-10', clockIn: 545, clockOut: null, live: true })).toBe(
      'Recorded for Thu, Dec 10: 9:05 AM to now.',
    );
    expect(recordedText({ date: '2026-12-09', clockIn: 545, clockOut: 1022, live: false })).toBe(
      'Recorded for Wed, Dec 9: 9:05 AM to 5:02 PM.',
    );
    expect(
      exceptionNote({
        visible: true,
        byName: 'HR Person',
        evidenceName: 'scan.pdf',
        reason: 'Scanner down.',
      }),
    ).toBe('Allowed by HR Person (scan.pdf): Scanner down.');
    expect(
      exceptionNote({ visible: true, byName: 'HR Person', evidenceName: null, reason: 'Ok.' }),
    ).toBe('Allowed by HR Person: Ok.');
    expect(
      exceptionNote({ visible: false, byName: 'HR Person', evidenceName: null, reason: 'Ok.' }),
    ).toBe('Allowed by HR.');
    expect(exceptionReason('Scanner down.', 'Checked logs.')).toBe('Scanner down. Checked logs.');
    expect(exceptionReason('Scanner down.', null)).toBe('Scanner down.');
  });
});

describe('scores and KPIs', () => {
  it('attendance score drops leave, not-employed and today without clock-in; 100 when empty', () => {
    const days = month({
      '2026-12-02': 540,
      '2026-12-03': '',
      '2026-12-04': 'L',
      '2026-12-10': '',
    }).filter((d) => d.date <= ctx.today);
    expect(attendanceScore(days, ctx.today)).toEqual({
      ok: 4,
      late: 1,
      none: 1,
      scored: 6,
      score: 67,
    });
    expect(attendanceScore([], ctx.today).score).toBe(100);
  });

  it('month KPIs', () => {
    const days = month({ '2026-12-02': 540, '2026-12-03': '' }).filter((d) => d.date <= ctx.today);
    expect(monthKpis(days, ctx.today)).toEqual({
      onTimeDays: 6,
      daysWithClockIn: 7,
      avgFullDayMinutes: Math.round((5 * (1020 - 500 - 75) + (1020 - 540 - 75)) / 6),
      lateCount: 1,
      scored: 8,
      scoredOk: 6,
      scoredLate: 1,
    });
    expect(lateAllowanceText(1, 2)).toBe('1 of 2 used');
    expect(lateAllowanceText(3, 2)).toBe('3 late days');
  });

  it('leave days inside a range, halves count 0.5, holidays and weekends do not', () => {
    const leaves = [
      { from: '2026-11-30', to: '2026-12-02', half: null },
      { from: '2026-12-15', to: '2026-12-17', half: null },
      { from: '2026-12-21', to: '2026-12-21', half: 'AM' as const },
      { from: '2026-12-19', to: '2026-12-19', half: 'PM' as const },
    ];
    expect(leaveDaysIn(leaves, '2026-12-01', '2026-12-31', holidays)).toBe(2 + 2 + 0.5);
  });

  it('integration counts', () => {
    const days = month({
      '2026-12-02': 540,
      '2026-12-03': 540,
      '2026-12-04': 600,
      '2026-12-07': '',
      '2026-12-10': '',
    }).filter((d) => d.date <= ctx.today);
    expect(integrationCounts(days, ctx.today, 2)).toEqual({
      score: Math.round((3 / 7) * 100),
      lateCount: 3,
      excessLateCount: 1,
      unauthorizedAbsenceCount: 1,
    });
  });
});
