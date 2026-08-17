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
  'annual-leave': 'Annual Leave',
  'company-event': 'Company Event',
  'public-holiday': 'Public Holiday',
  'sick-leave': 'Sick Leave',
};

/** Legend swatches and chip fills share one palette per event kind. */
export const EVENT_KIND_COLOR: Record<CalendarEventKind, string> = {
  'annual-leave': 'var(--color-brand-700)',
  'company-event': 'var(--color-ink-900)',
  'public-holiday': 'var(--color-danger-500)',
  'sick-leave': 'var(--color-warning-100)',
};

export const EVENT_KIND_CHIP: Record<CalendarEventKind, string> = {
  'annual-leave': 'bg-brand-700 text-white',
  'company-event': 'bg-ink-900 text-white',
  'public-holiday': 'bg-danger-500 text-white',
  'sick-leave': 'bg-warning-100 text-warning-900',
};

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
    const bucket = eventsByDate.get(event.date);
    if (bucket) bucket.push(event);
    else eventsByDate.set(event.date, [event]);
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
