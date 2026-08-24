import type { CalendarEvent, CalendarEventKind } from '@/data/types';

export interface CalendarCell {
  date: Date;
  iso: string;
  inCurrentMonth: boolean;
  events: CalendarEvent[];
}

export const WEEKDAY_LABELS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export const EVENT_KIND_LABEL: Record<CalendarEventKind, string> = {
  anniversary: 'Work Anniversary',
  'company-event': 'Company Event',
  holiday: 'Public Holiday',
  leave: 'Leave',
  weekend: 'Weekly Day Off',
};

/**
 * Legend swatches only.
 *
 * Chips are filled from the colour the server sends, not from this map: a leave chip takes
 * its leave type's configured colour, so adding a sixth leave type needs no change here.
 * The legend shows one representative colour per kind.
 */
export const EVENT_KIND_COLOR: Record<CalendarEventKind, string> = {
  anniversary: '#7048e8',
  'company-event': '#1a1a1a',
  holiday: '#e8590c',
  leave: 'var(--color-brand-700)',
  weekend: '#94a3b8',
};

/**
 * Splits a day's entries into the ones that get a chip and whether the day is worked.
 *
 * A weekend arrives as an ordinary entry -- the server has no opinion about how it is
 * drawn -- and this is where that becomes a shaded cell instead of a chip. Doing it in one
 * place means the month grid, and anything else that renders a day, cannot disagree about
 * whether "Weekend" is a thing you can click.
 */
export function splitDayEntries(events: readonly CalendarEvent[]): {
  chips: CalendarEvent[];
  isNonWorkingDay: boolean;
} {
  return {
    chips: events.filter((event) => event.kind !== 'weekend'),
    isNonWorkingDay: events.some((event) => event.kind === 'weekend'),
  };
}

/**
 * Whether a fill needs light or dark text.
 *
 * Computed from the colour's perceived luminance rather than looked up per kind, because
 * the colour now comes from configurable data -- a pale leave type would be unreadable
 * with white text, and nobody would think to update a lookup table when adding one.
 */
export function readableTextOn(color: string): string {
  const hex = color.trim();

  if (!/^#[0-9a-f]{6}$/i.test(hex)) {
    // A CSS variable or any other form: assume it was chosen dark enough for white text.
    return '#ffffff';
  }

  const red = Number.parseInt(hex.slice(1, 3), 16);
  const green = Number.parseInt(hex.slice(3, 5), 16);
  const blue = Number.parseInt(hex.slice(5, 7), 16);
  // Rec. 709 luma, which tracks perceived brightness far better than a plain average.
  const luma = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;

  return luma > 0.6 ? '#1a1a1a' : '#ffffff';
}

function toIso(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * Builds a fixed six-week grid so the calendar never changes height between
 * months, matching how the Figma frame is laid out.
 */
export function buildMonthGrid(month: Date, events: CalendarEvent[]): CalendarCell[] {
  const eventsByDate = new Map<string, CalendarEvent[]>();

  for (const event of events) {
    // An event is placed on every day it covers, not only its first. The fixtures were
    // all single-day, so this never showed; real leave and multi-day events span cells,
    // and an absence that appeared on Monday alone would misreport the whole week.
    for (const iso of datesInRange(event.date, event.endDate)) {
      const bucket = eventsByDate.get(iso);
      if (bucket) bucket.push(event);
      else eventsByDate.set(iso, [event]);
    }
  }

  const firstOfMonth = new Date(month.getFullYear(), month.getMonth(), 1);
  const gridStart = new Date(firstOfMonth);
  gridStart.setDate(1 - firstOfMonth.getDay());

  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + index);
    const iso = toIso(date);

    return {
      date,
      events: eventsByDate.get(iso) ?? [],
      inCurrentMonth: date.getMonth() === month.getMonth(),
      iso,
    };
  });
}

export function addMonths(date: Date, delta: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + delta, 1);
}

/** Every `YYYY-MM-DD` from `start` to `end` inclusive. */
export function datesInRange(start: string, end: string): string[] {
  if (end <= start) {
    return [start];
  }

  const dates: string[] = [];
  // Stepped in UTC so a daylight-saving change cannot skip or repeat a day.
  const cursor = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);

  while (cursor <= last) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return dates;
}

/** The full six-week span a month's grid covers, which is what the calendar must fetch. */
export function gridRange(month: Date): { from: string; to: string } {
  const cells = buildMonthGrid(month, []);
  const first = cells[0];
  const last = cells[cells.length - 1];

  return { from: first?.iso ?? toIso(month), to: last?.iso ?? toIso(month) };
}
