import { describe, expect, it } from 'vitest';

import {
  clock,
  dayLabel,
  fmt,
  hm,
  leaveTypeName,
  md,
  paidDays,
  Period,
  period,
  range,
  typeLabel,
  wd,
} from './format';

describe('format', () => {
  it('formats dates in en-US without a timezone shift', () => {
    expect(fmt('2026-12-16')).toBe('Dec 16, 2026');
    expect(md('2026-12-16')).toBe('Dec 16');
    expect(wd('2026-12-16')).toBe('Wed, Dec 16');
    expect(fmt('2026-12-16', { weekday: 'long', month: 'long', day: 'numeric' })).toBe(
      'Wednesday, December 16',
    );
  });

  it('formats clock times and durations', () => {
    expect(clock(0)).toBe('12:00 AM');
    expect(clock(510)).toBe('8:30 AM');
    expect(clock(720)).toBe('12:00 PM');
    expect(clock(1020)).toBe('5:00 PM');
    expect(hm(485)).toBe('8h 5m');
  });

  it('pluralises day counts like the prototype', () => {
    expect(dayLabel(1)).toBe('1 day');
    expect(dayLabel(0.5)).toBe('0.5 day');
    expect(dayLabel(2)).toBe('2 days');
    expect(dayLabel(0)).toBe('0 days');
    expect(paidDays(1)).toBe('1 paid day');
    expect(paidDays(3)).toBe('3 paid days');
  });

  it('formats ranges', () => {
    expect(range({ from: '2026-12-03', to: '2026-12-03' })).toBe('Dec 3, 2026');
    expect(range({ from: '2026-12-03', to: '2026-12-03', half: 'AM' })).toBe('Dec 3, 2026, AM');
    expect(range({ from: '2026-12-03', to: '2026-12-05' })).toBe('Dec 3 to Dec 5, 2026');
  });

  it('labels leave types (D14) and trial periods', () => {
    expect(leaveTypeName('ANNUAL')).toBe('Annual');
    expect(typeLabel('SICK')).toBe('Sick leave');
    expect(typeLabel('UNPAID')).toBe('Leave without pay');
    expect(period('INTERN')).toBe('internship');
    expect(Period('PROBATION')).toBe('Probation');
  });
});
