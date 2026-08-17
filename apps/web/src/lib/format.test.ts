import { describe, expect, it } from 'vitest';

import {
  formatCurrency,
  formatCurrencyPrefixed,
  formatDayInMonth,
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
