import { useMemo, useState } from 'react';

import chevronLeft from '@/assets/icons/chevron-left.svg';
import chevronRight from '@/assets/icons/chevron-right.svg';
import downloadIcon from '@/assets/icons/download.svg';
import plusWhite from '@/assets/icons/plus-white.svg';
import { isManager } from '@/app/navigation';
import { DotLegend } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { CALENDAR_EVENTS } from '@/data/fixtures';
import type { CalendarEvent, CalendarEventKind } from '@/data/types';
import { useCurrentUser } from '@/features/auth/session-context';
import { formatMonthYear } from '@/lib/format';

import { addMonths, buildMonthGrid, EVENT_KIND_COLOR, EVENT_KIND_LABEL } from './calendar-utils';
import { CreateEventDialog } from './create-event-dialog';
import { EventDetailsDialog } from './event-details-dialog';
import { MonthGrid } from './month-grid';

const LEGEND_ORDER: CalendarEventKind[] = [
  'annual-leave',
  'sick-leave',
  'company-event',
  'public-holiday',
];

/** The design pins the calendar to June 2026, where the sample events sit. */
const INITIAL_MONTH = new Date(2026, 5, 1);

export function CalendarPage(): React.JSX.Element {
  const user = useCurrentUser();
  const canManageEvents = isManager(user.role);

  const [month, setMonth] = useState(INITIAL_MONTH);
  const [events, setEvents] = useState<CalendarEvent[]>(CALENDAR_EVENTS);
  const [selectedDate, setSelectedDate] = useState<string | null>('2026-06-12');
  const [activeEvent, setActiveEvent] = useState<CalendarEvent | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const cells = useMemo(() => buildMonthGrid(month, events), [events, month]);

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-bold text-ink-900">Blinto Calendar</h1>
          <p className="mt-2 text-lg text-ink-500">
            Manage workforce schedules, holidays, and company-wide events.
          </p>
        </div>

        {canManageEvents ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="subtle"
              size="sm"
              className="rounded-lg"
              leadingIcon={<Icon src={downloadIcon} size={16} />}
            >
              Export PDF
            </Button>
            <Button
              size="sm"
              className="rounded-lg"
              onClick={() => setCreateOpen(true)}
              leadingIcon={<Icon src={plusWhite} size={12} />}
            >
              Create Event
            </Button>
          </div>
        ) : null}
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-6 border-b border-line-300 px-6 py-5">
          <div className="flex items-center gap-4">
            <IconButton
              label="Previous month"
              onClick={() => setMonth((current) => addMonths(current, -1))}
              className="rounded-full border border-line-400"
            >
              <Icon src={chevronLeft} size={10} />
            </IconButton>
            <h2 className="font-display text-2xl font-bold text-ink-800">
              {formatMonthYear(month)}
            </h2>
            <IconButton
              label="Next month"
              onClick={() => setMonth((current) => addMonths(current, 1))}
              className="rounded-full border border-line-400"
            >
              <Icon src={chevronRight} size={10} />
            </IconButton>
          </div>

          <ul className="flex flex-wrap items-center gap-x-8 gap-y-2">
            {LEGEND_ORDER.map((kind) => (
              <li key={kind}>
                <DotLegend color={EVENT_KIND_COLOR[kind]} className="text-ink-800">
                  {EVENT_KIND_LABEL[kind]}
                </DotLegend>
              </li>
            ))}
          </ul>
        </div>

        <MonthGrid
          cells={cells}
          selectedDate={selectedDate}
          onSelectDate={setSelectedDate}
          onSelectEvent={setActiveEvent}
        />
      </Card>

      <EventDetailsDialog
        event={activeEvent}
        onClose={() => setActiveEvent(null)}
        onEdit={
          canManageEvents
            ? () => {
                setActiveEvent(null);
                setCreateOpen(true);
              }
            : undefined
        }
      />

      <CreateEventDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        defaultDate={selectedDate ?? ''}
        onSave={(event) => setEvents((previous) => [...previous, event])}
      />
    </>
  );
}
