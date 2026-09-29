import type { CompanyEvent } from '@repo/types';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { ROUTES } from '@/app/navigation';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EnumBadge } from '@/components/ui/enum-badge';
import { PageHeader } from '@/components/ui/page-header';
import { TableFooter } from '@/components/ui/pagination';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { useCompanyEvents } from '@/data/queries';
import { TabStrip } from '@/features/settings/settings-shared';
import {
  formatDaySpan,
  isLifecycleTab,
  LIFECYCLE_TABS,
  type LifecycleTab,
  lifecycleQuery,
} from '@/lib/lifecycle';

const PAGE_SIZE = 10;

/** `15:00 – 16:30`, or "All day". Postgres sends seconds, which nobody reads. */
function timeLabel(event: CompanyEvent): string {
  return event.startTime && event.endTime
    ? `${event.startTime.slice(0, 5)} – ${event.endTime.slice(0, 5)}`
    : 'All day';
}

/**
 * Every company event the reader can see: current, upcoming and past.
 *
 * The dashboard only shows what is still to come, so this is where a finished event is
 * looked back on -- events are never deleted for being over. The server decides which tab
 * an event belongs on, against the organisation's today, so this page and the dashboard
 * cannot disagree about whether something has happened yet.
 */
export function EventsPage(): React.JSX.Element {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('when');
  const tab: LifecycleTab = isLifecycleTab(requested) ? requested : 'all';

  const { data, isError, isPending, refetch } = useCompanyEvents(
    page,
    PAGE_SIZE,
    lifecycleQuery(tab),
  );
  const events = data?.items ?? [];

  function changeTab(next: string): void {
    setPage(1);
    setSearchParams(next === 'all' ? {} : { when: next }, { replace: true });
  }

  return (
    <>
      <PageHeader
        title="All Events"
        description="Company events — happening now, coming up, and already held."
        actions={
          <Button variant="secondary" onClick={() => void navigate(ROUTES.calendar)}>
            Open calendar
          </Button>
        }
      />

      <div className="mb-4">
        <TabStrip label="Show events" tabs={LIFECYCLE_TABS} active={tab} onChange={changeTab} />
      </div>

      <Card className="overflow-hidden">
        <DataTable
          label="Company events"
          minWidth={760}
          head={
            <TableHeadRow className="bg-surface-subtle">
              <Th className="pl-6 text-xl text-ink-800">Event</Th>
              <Th className="text-xl text-ink-800">Date</Th>
              <Th className="text-xl text-ink-800">Audience</Th>
              <Th className="pr-6 text-xl text-ink-800">Status</Th>
            </TableHeadRow>
          }
        >
          {events.map((event) => (
            <TableRow key={event.id}>
              <Td label="Event" className="max-w-105 pl-6">
                <p className="font-bold text-ink-800">{event.title}</p>
                {event.description ? (
                  <p className="mt-1 line-clamp-2 text-sm text-ink-500">{event.description}</p>
                ) : null}
                {event.location ? (
                  <p className="mt-1 text-sm text-ink-400">{event.location}</p>
                ) : null}
              </Td>
              <Td label="Date">
                <span className="block text-ink-700">
                  {formatDaySpan(event.startDate, event.endDate)}
                </span>
                <span className="block text-sm text-ink-400">{timeLabel(event)}</span>
              </Td>
              <Td label="Audience" className="text-ink-700">
                {event.audienceLabel}
              </Td>
              <Td label="Status" className="pr-6">
                <EnumBadge value={event.lifecycle} dot />
              </Td>
            </TableRow>
          ))}
        </DataTable>

        {isError ? (
          <ErrorState
            title="Events could not be loaded"
            description="Check your connection and try again."
            className="m-4 shadow-none"
            action={
              <Button variant="secondary" onClick={() => void refetch()}>
                Try again
              </Button>
            }
          />
        ) : null}

        {!isPending && !isError && events.length === 0 ? (
          <EmptyState
            title={tab === 'all' ? 'No events yet' : `No ${tab} events`}
            description={
              tab === 'all'
                ? 'Company events added to the calendar appear here.'
                : 'Try another tab to see the rest.'
            }
          />
        ) : null}

        <TableFooter
          page={page}
          pageCount={data?.totalPages ?? 1}
          pageSize={PAGE_SIZE}
          total={data?.total ?? 0}
          onPageChange={setPage}
          className="border-t border-line-300"
        />
      </Card>
    </>
  );
}
