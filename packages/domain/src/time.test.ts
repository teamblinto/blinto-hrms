import { describe, expect, it } from 'vitest';

import {
  addDays,
  daysBetween,
  eachDay,
  isOff,
  monthDays,
  parseTime,
  span,
  threeMonths,
  toMinutes,
  workingDays,
} from './time';

const holidays = new Set(['2026-12-16']);

describe('date arithmetic', () => {
  it('adds and diffs days across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3);
  });

  it('lists each day inclusive and caps at 400', () => {
    expect(eachDay('2026-12-30', '2027-01-01')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
    expect(eachDay('2026-01-01', '2030-01-01')).toHaveLength(400);
    expect(eachDay('2026-01-02', '2026-01-01')).toEqual([]);
  });

  it('treats weekends and holidays as off', () => {
    expect(isOff('2026-12-05', holidays)).toBe(true); // Saturday
    expect(isOff('2026-12-06', holidays)).toBe(true); // Sunday
    expect(isOff('2026-12-16', holidays)).toBe(true); // holiday
    expect(isOff('2026-12-17', holidays)).toBe(false);
    expect(workingDays('2026-12-14', '2026-12-20', holidays)).toEqual([
      '2026-12-14',
      '2026-12-15',
      '2026-12-17',
      '2026-12-18',
    ]);
    expect(monthDays('2026-12-04', holidays)).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
    ]);
  });
});

describe('parseTime (timepicker.js:3 inputs)', () => {
  it.each([
    ['8:40 AM', '08:40'],
    ['840am', '08:40'],
    ['8 pm', '20:00'],
    ['20:40', '20:40'],
    ['12:00 AM', '00:00'],
    ['12:15 pm', '12:15'],
    ['0:05', '00:05'],
    ['8.40', ''],
    ['13 pm', ''],
    ['24:00', ''],
    ['8:61', ''],
    ['', ''],
  ])('%s → %s', (input, expected) => {
    expect(parseTime(input)).toBe(expected);
  });

  it('converts HH:MM to minutes', () => {
    expect(toMinutes('08:30')).toBe(510);
  });
});

describe('threeMonths', () => {
  it('ends the day before the same date three months on', () => {
    expect(threeMonths('2026-04-01')).toBe('2026-06-30');
  });

  it('keeps JS month overflow at month ends', () => {
    // Nov 30 + 3 months = "Feb 30" → Mar 2, minus a day.
    expect(threeMonths('2026-11-30')).toBe('2027-03-01');
    expect(threeMonths('2026-11-29')).toBe('2027-02-28');
  });
});

describe('span', () => {
  const t = { breakStart: 780, breakEnd: 855 };

  it('removes the break overlap', () => {
    expect(span(510, 1020, t)).toBe(435);
    expect(span(800, 840, t)).toBe(0);
    expect(span(510, 700, t)).toBe(190);
    expect(span(820, 900, t)).toBe(45);
  });

  it('never goes negative', () => {
    expect(span(900, 800, t)).toBe(0);
  });
});
