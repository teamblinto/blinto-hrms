import { describe, expect, it } from 'vitest';

import type { CalendarEvent } from '@/data/types';

import {
  addMonths,
  buildMonthGrid,
  datesInRange,
  gridRange,
  readableTextOn,
} from './calendar-utils';

/** Builds an entry in the shape the server sends, so the fields cannot drift silently. */
function entry(
  overrides: Partial<CalendarEvent> & Pick<CalendarEvent, 'id' | 'date'>,
): CalendarEvent {
  return {
    color: '#0048b5',
    editable: false,
    endDate: overrides.date,
    kind: 'leave',
    // Null rather than a person: the month grid never reads it, and a fixture that carried
    // one would suggest it did.
    person: null,
    sourceId: overrides.id,
    title: 'Entry',
    ...overrides,
  };
}

const EVENTS: CalendarEvent[] = [
  entry({ date: '2026-06-10', id: 'a', title: 'Imran (Leave)' }),
  entry({ date: '2026-06-16', id: 'b', title: 'Elena (Leave)' }),
  entry({ date: '2026-06-16', id: 'c', title: 'David (Leave)' }),
  entry({ date: '2026-07-01', id: 'd', kind: 'company-event', title: 'Next month' }),
  // A three-day event, which the fixtures never had: it must appear on every day.
  entry({ date: '2026-06-22', endDate: '2026-06-24', id: 'e', kind: 'company-event' }),
];

describe('buildMonthGrid', () => {
  const cells = buildMonthGrid(new Date(2026, 5, 1), EVENTS);

  it('always renders a six-week grid so the height never jumps', () => {
    expect(cells).toHaveLength(42);
  });

  it('starts on the Sunday that leads into the month', () => {
    expect(cells[0]?.date.getDay()).toBe(0);
    expect(cells[0]?.inCurrentMonth).toBe(false);
    expect(cells[0]?.iso).toBe('2026-05-31');
  });

  it('marks days outside the month', () => {
    const inMonth = cells.filter((cell) => cell.inCurrentMonth);

    expect(inMonth).toHaveLength(30);
    expect(inMonth[0]?.iso).toBe('2026-06-01');
    expect(inMonth.at(-1)?.iso).toBe('2026-06-30');
  });

  it('groups every event onto its own day', () => {
    expect(cells.find((cell) => cell.iso === '2026-06-10')?.events).toHaveLength(1);
    expect(cells.find((cell) => cell.iso === '2026-06-16')?.events.map((e) => e.id)).toEqual([
      'b',
      'c',
    ]);
    expect(cells.find((cell) => cell.iso === '2026-06-11')?.events).toEqual([]);
  });

  it('still shows events that fall in the trailing overflow week', () => {
    expect(cells.find((cell) => cell.iso === '2026-07-01')?.events.map((e) => e.id)).toEqual(['d']);
  });

  it('places a multi-day event on every day it covers', () => {
    for (const iso of ['2026-06-22', '2026-06-23', '2026-06-24']) {
      expect(cells.find((cell) => cell.iso === iso)?.events.map((e) => e.id)).toEqual(['e']);
    }

    expect(cells.find((cell) => cell.iso === '2026-06-25')?.events).toEqual([]);
  });
});

describe('datesInRange', () => {
  it('includes both ends', () => {
    expect(datesInRange('2026-06-22', '2026-06-24')).toEqual([
      '2026-06-22',
      '2026-06-23',
      '2026-06-24',
    ]);
  });

  it('crosses a month boundary', () => {
    expect(datesInRange('2026-06-30', '2026-07-02')).toEqual([
      '2026-06-30',
      '2026-07-01',
      '2026-07-02',
    ]);
  });

  it('returns the single day when the end is not after the start', () => {
    expect(datesInRange('2026-06-22', '2026-06-22')).toEqual(['2026-06-22']);
    expect(datesInRange('2026-06-22', '2026-06-01')).toEqual(['2026-06-22']);
  });
});

describe('gridRange', () => {
  it('spans the whole six-week grid, not the calendar month', () => {
    // Fetching only 1--30 June would leave the leading and trailing cells empty even
    // though the grid renders them.
    expect(gridRange(new Date(2026, 5, 1))).toEqual({ from: '2026-05-31', to: '2026-07-11' });
  });
});

describe('readableTextOn', () => {
  it('uses dark text on a pale fill and light text on a dark one', () => {
    expect(readableTextOn('#e7cf58')).toBe('#1a1a1a');
    expect(readableTextOn('#0048b5')).toBe('#ffffff');
  });

  it('assumes light text for a non-hex value such as a CSS variable', () => {
    expect(readableTextOn('var(--color-brand-700)')).toBe('#ffffff');
  });
});

describe('addMonths', () => {
  // Compared in local time: the grid is built from local dates, and
  // `toISOString()` would shift the assertion by the runner's UTC offset.
  const asLocalMonth = (date: Date): string =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${date.getDate()}`;

  it('normalises to the first of the target month, even from a 31st', () => {
    expect(asLocalMonth(addMonths(new Date(2026, 0, 31), 1))).toBe('2026-02-1');
  });

  it('rolls back across the year boundary', () => {
    expect(asLocalMonth(addMonths(new Date(2026, 0, 1), -1))).toBe('2025-12-1');
  });
});
