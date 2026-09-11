import { useMemo, useState } from 'react';

import chevronLeft from '@/assets/icons/chevron-left.svg';
import chevronRight from '@/assets/icons/chevron-right.svg';
import downloadIcon from '@/assets/icons/download.svg';
import plusWhite from '@/assets/icons/plus-white.svg';
import { DotLegend } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/states';
import { exportsApi } from '@/data/api';
import { useCalendarEntries } from '@/data/queries';
import type { CalendarEvent, CalendarEventKind } from '@/data/types';
import { can } from '@/features/auth/permissions';
import { useCurrentUser } from '@/features/auth/session-context';
import { useClearSection } from '@/features/notifications/use-clear-section';
import { formatMonthYear } from '@/lib/format';
import { useExport } from '@/lib/use-export';

import {
  addMonths,
  buildMonthGrid,
  EVENT_KIND_COLOR,
  EVENT_KIND_LABEL,
  gridRange,
} from './calendar-utils';
import { CreateEventDialog } from './create-event-dialog';
import { EventDetailsDialog } from './event-details-dialog';
import { MonthGrid } from './month-grid';

const LEGEND_ORDER: CalendarEventKind[] = [
  'leave',
  'company-event',
  'holiday',
  'anniversary',
  // Last: it is the only one drawn as a shaded cell rather than a chip, so it reads as the
  // background the others sit on.
  'weekend',
];

/** Opens on the current month: real data, so there is no sample month to pin to. */
function currentMonth(): Date {
  const now = new Date();

  return new Date(now.getFullYear(), now.getMonth(), 1);
}

export function CalendarPage(): React.JSX.Element {
  // Visiting the section retires its sidebar count.
  useClearSection('CALENDAR');

  const user = useCurrentUser();
  const canManageEvents = can(user, 'event:manage');

  const [month, setMonth] = useState(currentMonth);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [activeEvent, setActiveEvent] = useState<CalendarEvent | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<CalendarEvent | null>(null);

  // The whole six-week grid, not the calendar month, so entries in the leading and
  // trailing days of adjacent months are fetched rather than silently missing.
  const range = useMemo(() => gridRange(month), [month]);
  const { data: events = [], isPending } = useCalendarEntries(range.from, range.to);

  const cells = useMemo(() => buildMonthGrid(month, events), [events, month]);
  const csv = useExport();

  return (
    <>
      <PageHeader
        title="Calendar"
        description="Workforce schedules, holidays, and company-wide events."
        actions={
          <>
            {/*
              Offered to everybody, unlike Create Event: the file contains exactly what the
              grid already shows this reader, filtered server-side the same way.
            */}
            <Button
              variant="secondary"
              size="sm"
              className="rounded-lg"
              disabled={csv.isPending}
              onClick={() => {
                csv.run(() => exportsApi.calendar(range.from, range.to));
              }}
              leadingIcon={<Icon src={downloadIcon} size={16} />}
            >
              {csv.isPending ? 'Preparing…' : 'Export CSV'}
            </Button>
            {canManageEvents ? (
              <Button
                size="sm"
                className="rounded-lg"
                onClick={() => setCreateOpen(true)}
                leadingIcon={<Icon src={plusWhite} size={12} />}
              >
                Create Event
              </Button>
            ) : null}
          </>
        }
      />

      {csv.error ? (
        <p role="alert" className="text-base text-danger-500">
          {csv.error}
        </p>
      ) : null}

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

        {isPending ? (
          // A grid-shaped placeholder rather than a sentence, so the month does not appear
          // to jump into place once the entries arrive.
          <div
            role="status"
            aria-label="Loading the calendar"
            className="grid grid-cols-7 gap-px p-6"
          >
            {Array.from({ length: 35 }, (_, index) => (
              <Skeleton key={index} className="h-20 rounded-md" />
            ))}
          </div>
        ) : (
          <MonthGrid
            cells={cells}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            onSelectEvent={setActiveEvent}
          />
        )}
      </Card>

      <EventDetailsDialog
        event={activeEvent}
        // Only company events are editable; leave and holidays are managed where they
        // live, and the server states which is which rather than the client guessing.
        onEdit={
          canManageEvents && activeEvent?.editable
            ? (event) => {
                setActiveEvent(null);
                setEditing(event);
              }
            : undefined
        }
        onClose={() => setActiveEvent(null)}
      />

      {/* Mounted only while open, and keyed by what it is editing, so each opening starts
          from the right values without an effect syncing props into state. */}
      {createOpen || editing ? (
        <CreateEventDialog
          key={editing?.sourceId ?? 'new'}
          open
          event={editing}
          onClose={() => {
            setCreateOpen(false);
            setEditing(null);
          }}
          defaultDate={selectedDate ?? ''}
        />
      ) : null}
    </>
  );
}
