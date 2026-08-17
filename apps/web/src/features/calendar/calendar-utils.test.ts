import { describe, expect, it } from 'vitest';

import type { CalendarEvent } from '@/data/types';

import { addMonths, buildMonthGrid } from './calendar-utils';

const EVENTS: CalendarEvent[] = [
  { date: '2026-06-10', id: 'a', kind: 'sick-leave', title: 'Imran (Sick Leave)' },
  { date: '2026-06-16', id: 'b', kind: 'annual-leave', title: 'Elena (Annual)' },
  { date: '2026-06-16', id: 'c', kind: 'annual-leave', title: 'David (Annual)' },
  { date: '2026-07-01', id: 'd', kind: 'company-event', title: 'Next month' },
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
