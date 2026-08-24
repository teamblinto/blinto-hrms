import { describe, expect, it } from 'vitest';

import {
  formatClockTime,
  formatCurrency,
  formatCurrencyPrefixed,
  formatDayInMonth,
  formatDuration,
  formatDurationFromSeconds,
  formatLongDate,
  formatOrdinalDate,
  initialsOf,
} from './format';

describe('date formatting', () => {
  it('renders the long form used by request tables', () => {
    expect(formatLongDate('2026-06-25')).toBe('June 25, 2026');
  });

  it('zero-pads the day inside leave durations', () => {
    expect(formatDayInMonth('2026-07-01')).toBe('July 01');
  });

  it('uses ordinals on the leave-approval screen', () => {
    expect(formatOrdinalDate('2025-01-01')).toBe('1st January 2025');
    expect(formatOrdinalDate('2025-01-02')).toBe('2nd January 2025');
    expect(formatOrdinalDate('2025-01-03')).toBe('3rd January 2025');
    expect(formatOrdinalDate('2025-01-07')).toBe('7th January 2025');
    expect(formatOrdinalDate('2025-01-11')).toBe('11th January 2025');
    expect(formatOrdinalDate('2025-01-21')).toBe('21st January 2025');
  });

  it('reads the ISO date as local time rather than UTC', () => {
    // A naive `new Date('2026-06-25')` parses as UTC and can slip a day back.
    expect(formatLongDate('2026-01-01')).toBe('January 1, 2026');
  });
});

describe('currency formatting', () => {
  it('trails the currency code in tables', () => {
    expect(formatCurrency(29_000)).toBe('29,000 BDT');
    expect(formatCurrency(0, { fractionDigits: 2 })).toBe('0.00 BDT');
  });

  it('leads with the currency code in the payslip breakdown', () => {
    expect(formatCurrencyPrefixed(25_000)).toBe('BDT 25,000');
  });
});

describe('initialsOf', () => {
  it('takes the first and last initial', () => {
    expect(initialsOf('Abu Sayem')).toBe('AS');
    expect(initialsOf('Md Imran Hossain')).toBe('MH');
  });

  it('handles single names and blanks', () => {
    expect(initialsOf('Imran')).toBe('I');
    expect(initialsOf('   ')).toBe('?');
  });
});

describe('formatClockTime', () => {
  it('reads a 24-hour clock as a 12-hour one', () => {
    expect(formatClockTime('13:00:00')).toBe('1:00 pm');
    expect(formatClockTime('08:30:00')).toBe('8:30 am');
  });

  it('accepts a clock string with or without seconds', () => {
    // The API sends PostgreSQL `time` values with seconds; the inputs send without.
    expect(formatClockTime('09:15')).toBe('9:15 am');
    expect(formatClockTime('09:15:00')).toBe('9:15 am');
  });

  it('calls both ends of the day twelve', () => {
    // The two a modulo gets wrong if written carelessly: hour 0 and hour 12 both display
    // as 12, on opposite sides of noon.
    expect(formatClockTime('00:00:00')).toBe('12:00 am');
    expect(formatClockTime('00:45:00')).toBe('12:45 am');
    expect(formatClockTime('12:00:00')).toBe('12:00 pm');
    expect(formatClockTime('12:30:00')).toBe('12:30 pm');
  });

  it('does not pad the hour', () => {
    // One of the three implementations this replaced padded to `08:30 am`, so the same
    // shift read differently on the dashboard and in the settings panel.
    expect(formatClockTime('08:05:00')).toBe('8:05 am');
    expect(formatClockTime('23:59:00')).toBe('11:59 pm');
  });

  it('hands back anything it cannot read', () => {
    // Better a passed-through oddity than "NaN:00 am" in the middle of a sentence.
    expect(formatClockTime('not-a-time')).toBe('not-a-time');
  });
});

describe('formatDuration', () => {
  it('keeps minutes under an hour', () => {
    expect(formatDuration(1)).toBe('1m');
    expect(formatDuration(45)).toBe('45m');
    expect(formatDuration(59)).toBe('59m');
  });

  it('turns a count of minutes into hours', () => {
    // The case that prompted this: 360 minutes late is six hours, and nobody divides by
    // sixty while reading a dashboard.
    expect(formatDuration(360)).toBe('6h');
    expect(formatDuration(60)).toBe('1h');
  });

  it('keeps the remainder when there is one', () => {
    expect(formatDuration(385)).toBe('6h 25m');
    expect(formatDuration(61)).toBe('1h 1m');
  });

  it('drops a zero remainder rather than writing 6h 0m', () => {
    expect(formatDuration(120)).toBe('2h');
    expect(formatDuration(1440)).toBe('24h');
  });

  it('stops at hours instead of introducing days', () => {
    // A monthly lateness total can exceed a day. "25h" is a figure somebody can compare;
    // "1d 1h" invites the question of how long a working day is.
    expect(formatDuration(1500)).toBe('25h');
  });

  it('treats nothing and negatives as zero minutes', () => {
    expect(formatDuration(0)).toBe('0m');
    expect(formatDuration(-5)).toBe('0m');
  });

  it('rounds a fractional minute rather than showing it', () => {
    expect(formatDuration(90.4)).toBe('1h 30m');
    expect(formatDuration(90.6)).toBe('1h 31m');
  });
});

describe('formatDurationFromSeconds', () => {
  it('matches the working-hours line on the dashboard', () => {
    expect(formatDurationFromSeconds(7 * 3600 + 23 * 60)).toBe('7h 23m');
  });

  it('discards the leftover seconds instead of rounding a minute up', () => {
    // A clock reading 7h 22m 59s has not reached 7h 23m, and showing that it has would
    // make the total disagree with the times it was added up from.
    expect(formatDurationFromSeconds(7 * 3600 + 22 * 60 + 59)).toBe('7h 22m');
  });

  it('reports an unfinished minute as zero', () => {
    expect(formatDurationFromSeconds(30)).toBe('0m');
  });
});
