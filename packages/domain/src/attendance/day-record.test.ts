import type { OfficeTime } from '@repo/types';
import { describe, expect, it } from 'vitest';

import {
  arrival,
  baseDay,
  type DayContext,
  type DayInput,
  dayRecords,
  excusableDay,
  RESULT_CHIP,
  RESULT_LABEL,
  resultNotes,
  whereabouts,
} from './day-record';

const OT: OfficeTime = {
  effectiveFrom: '2000-01-01',
  start: 510, // 8:30
  end: 1020, // 17:00
  breakStart: 780,
  breakEnd: 855,
  graceMinutes: 15, // 8:45
  latestArrival: 570, // 9:30
  monthlyLateLimit: 2,
};

const ctx: DayContext = { joinedOn: '2026-01-05', today: '2026-12-10', nowMinutes: 600 };
const day = (v: Partial<DayInput> & { date: string }): DayInput => ({
  working: true,
  officeTime: OT,
  leave: null,
  clockIn: null,
  clockOut: null,
  excused: false,
  ...v,
});

describe('arrival boundaries (minute granularity)', () => {
  it.each([
    [509, 'ok', 'ON_TIME'],
    [510, 'ok', 'ON_TIME'],
    [511, 'ok', 'GRACE'],
    [525, 'ok', 'GRACE'],
    [526, 'warn', 'LATE_ALLOWANCE'],
    [570, 'warn', 'LATE_ALLOWANCE'],
    [571, 'bad', 'LATE_REVIEW'],
  ])('%i → %s %s', (m, status, result) => {
    expect(arrival(m, OT)).toEqual({ status, result });
  });

  it('uses the office time of that day', () => {
    expect(arrival(540, { ...OT, start: 540, graceMinutes: 0 })).toEqual({
      status: 'ok',
      result: 'ON_TIME',
    });
  });
});

describe('baseDay precedence', () => {
  it('1. before joining → not employed, even with leave or a clock-in', () => {
    const r = baseDay(day({ date: '2026-01-02', leave: 'FULL', clockIn: 600 }), ctx);
    expect(r).toMatchObject({
      status: 'none',
      result: 'NOT_EMPLOYED',
      clockIn: null,
      excusable: false,
    });
  });

  it('2. approved full-day leave → on leave, times hidden', () => {
    const r = baseDay(day({ date: '2026-12-08', leave: 'FULL', clockIn: 500 }), ctx);
    expect(r).toMatchObject({
      status: 'leave',
      result: 'ON_LEAVE',
      clockIn: null,
      workedMinutes: null,
    });
  });

  it('3. no clock-in → not clocked in, today and past alike', () => {
    expect(baseDay(day({ date: '2026-12-10' }), ctx)).toMatchObject({
      status: 'none',
      result: 'NOT_CLOCKED_IN',
      excusable: false,
    });
    expect(baseDay(day({ date: '2026-12-09' }), ctx)).toMatchObject({
      status: 'none',
      result: 'NOT_CLOCKED_IN',
      excusable: true,
    });
    expect(baseDay(day({ date: '2026-12-11' }), ctx).excusable).toBe(false);
  });

  it('4. live day counts worked minutes up to now, minus the break', () => {
    const r = baseDay(day({ date: '2026-12-10', clockIn: 510 }), ctx);
    expect(r).toMatchObject({ live: true, workedMinutes: 90 });
    const afternoon = baseDay(day({ date: '2026-12-10', clockIn: 510 }), {
      ...ctx,
      nowMinutes: 900,
    });
    expect(afternoon.workedMinutes).toBe(900 - 510 - 75);
  });

  it('4. past day without clock-out has no worked minutes; with one it spans', () => {
    expect(baseDay(day({ date: '2026-12-09', clockIn: 510 }), ctx)).toMatchObject({
      live: false,
      workedMinutes: null,
    });
    expect(
      baseDay(day({ date: '2026-12-09', clockIn: 510, clockOut: 1020 }), ctx).workedMinutes,
    ).toBe(435);
  });

  it('5. half day leave: the arrival is judged; after a morning off, from the end of the break', () => {
    const on = (leave: 'AM' | 'PM', clockIn: number) => {
      const r = baseDay(day({ date: '2026-12-09', leave, clockIn, clockOut: 1020 }), ctx);
      return [r.status, r.result, r.half];
    };
    expect(on('PM', OT.start)).toEqual(['ok', 'ON_TIME', 'PM']);
    expect(on('PM', OT.latestArrival + 1)).toEqual(['bad', 'LATE_REVIEW', 'PM']);
    expect(on('AM', OT.breakEnd)).toEqual(['ok', 'ON_TIME', 'AM']);
    expect(on('AM', OT.breakEnd + OT.graceMinutes)).toEqual(['ok', 'GRACE', 'AM']);
    expect(on('AM', OT.breakEnd + OT.graceMinutes + 1)).toEqual(['bad', 'LATE_REVIEW', 'AM']);
    expect(resultNotes({ result: 'LATE_REVIEW', half: 'PM' })).toEqual([
      'HR review',
      'Half day, afternoon',
    ]);
    expect(resultNotes({ result: 'LATE_ALLOWANCE', half: null })).toEqual(['Allowance used']);
    expect(resultNotes({ result: 'LATE', half: null })).toEqual([]);
  });

  it('5. half-day leave without clock-in is a missed day (open risk 9)', () => {
    expect(baseDay(day({ date: '2026-12-09', leave: 'AM' }), ctx)).toMatchObject({
      status: 'none',
      result: 'NOT_CLOCKED_IN',
    });
  });

  it('7. exception overlay: late or past missing days become Exception', () => {
    expect(baseDay(day({ date: '2026-12-09', clockIn: 600, excused: true }), ctx)).toMatchObject({
      status: 'ok',
      result: 'EXCEPTION',
      excused: true,
      clockIn: 600,
    });
    expect(baseDay(day({ date: '2026-12-09', excused: true }), ctx).result).toBe('EXCEPTION');
  });

  it('7. exception does not apply to on-time, leave, today-missing or not-employed days', () => {
    expect(baseDay(day({ date: '2026-12-09', clockIn: 500, excused: true }), ctx).result).toBe(
      'ON_TIME',
    );
    expect(baseDay(day({ date: '2026-12-09', leave: 'FULL', excused: true }), ctx).result).toBe(
      'ON_LEAVE',
    );
    expect(baseDay(day({ date: '2026-12-10', excused: true }), ctx).result).toBe('NOT_CLOCKED_IN');
    expect(baseDay(day({ date: '2026-01-01', excused: true }), ctx).result).toBe('NOT_EMPLOYED');
  });

  it('excusableDay matches charts.js:14', () => {
    expect(
      excusableDay({ status: 'warn', result: 'LATE_ALLOWANCE' }, '2026-12-10', '2026-12-10'),
    ).toBe(true);
    expect(
      excusableDay({ status: 'none', result: 'NOT_EMPLOYED' }, '2026-01-01', '2026-12-10'),
    ).toBe(false);
  });
});

describe('dayRecords: late numbering and steps', () => {
  const dates = [
    '2026-12-01',
    '2026-12-02',
    '2026-12-03',
    '2026-12-04',
    '2026-12-07',
    '2026-12-08',
    '2026-12-09',
  ];

  it('numbers late days per month, relabels warn days past the limit as plain Late', () => {
    const recs = dayRecords(
      dates.map((date, i) =>
        day({ date, clockIn: i === 1 ? 500 : i === 3 ? 600 : 540, clockOut: 1020 }),
      ),
      ctx,
    );
    expect(recs.map((r) => [r.result, r.lateNo, r.lateStep])).toEqual([
      ['LATE_ALLOWANCE', 1, 'Allowance used'],
      ['ON_TIME', null, null],
      ['LATE_ALLOWANCE', 2, 'Allowance used'],
      ['LATE_REVIEW', 3, 'Reminder sent'],
      ['LATE', 4, 'Coaching notice to employee, lead and HR'],
      ['LATE', 5, 'Formal warning due'],
      ['LATE', 6, 'HR and manager review'],
    ]);
  });

  it("bad days within the allowance show the D12 text with that day's latest arrival", () => {
    const recs = dayRecords(
      [day({ date: '2026-12-01', clockIn: 620, officeTime: { ...OT, latestArrival: 600 } })],
      ctx,
    );
    expect(recs[0]).toMatchObject({
      result: 'LATE_REVIEW',
      lateNo: 1,
      lateStep: 'After 10:00, HR review',
    });
  });

  it('caps the step at the last one', () => {
    const many = Array.from({ length: 9 }, (_, i) =>
      day({ date: `2026-11-${String(i + 2).padStart(2, '0')}`, clockIn: 540 }),
    );
    expect(dayRecords(many, ctx).at(-1)?.lateStep).toBe('HR and manager review');
  });

  it('restarts the count each month and ignores exceptions and non-working days', () => {
    const recs = dayRecords(
      [
        day({ date: '2026-11-30', clockIn: 540 }),
        day({ date: '2026-12-01', clockIn: 540, excused: true }),
        day({ date: '2026-12-05', clockIn: 540, working: false }),
        day({ date: '2026-12-02', clockIn: 540 }),
      ],
      ctx,
    );
    expect(recs.map((r) => [r.date, r.result, r.lateNo])).toEqual([
      ['2026-11-30', 'LATE_ALLOWANCE', 1],
      ['2026-12-01', 'EXCEPTION', null],
      ['2026-12-02', 'LATE_ALLOWANCE', 1],
      ['2026-12-05', 'LATE_ALLOWANCE', null],
    ]);
  });

  it('limit 0: the first warn day is already plain Late with a reminder', () => {
    const recs = dayRecords(
      [day({ date: '2026-12-01', clockIn: 540, officeTime: { ...OT, monthlyLateLimit: 0 } })],
      ctx,
    );
    expect(recs[0]).toMatchObject({ result: 'LATE', lateNo: 1, lateStep: 'Reminder sent' });
  });
});

describe('labels and whereabouts', () => {
  it('has a label and chip for every result', () => {
    expect(RESULT_LABEL.LATE_ALLOWANCE).toBe('Late');
    expect(RESULT_LABEL.NOT_EMPLOYED).toBe('Not employed yet');
    expect(RESULT_CHIP.GRACE).toBe('info');
    expect(RESULT_CHIP.ON_LEAVE).toBe('');
  });

  it('maps today to whereabouts (D7)', () => {
    expect(whereabouts({ status: 'leave', clockIn: null, live: false })).toBe('ON_LEAVE');
    expect(whereabouts({ status: 'none', clockIn: null, live: false })).toBe('NOT_IN_YET');
    expect(whereabouts({ status: 'ok', clockIn: 500, live: false })).toBe('LEFT');
    expect(whereabouts({ status: 'warn', clockIn: 540, live: true })).toBe('IN_OFFICE');
  });
});
