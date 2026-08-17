import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import calendarBlue from '@/assets/icons/calendar-blue.svg';
import calendarIcon from '@/assets/icons/calendar.svg';
import megaphoneIcon from '@/assets/icons/megaphone.svg';
import userIcon from '@/assets/icons/user.svg';
import usersIcon from '@/assets/icons/users.svg';
import { ROUTES } from '@/app/navigation';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { StatCard } from '@/components/ui/stat-card';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import {
  TEAM_LEAVE_REQUESTS,
  TEAM_METRICS,
  UPCOMING_EVENTS,
  WORKFORCE,
  WORKFORCE_COUNTS,
} from '@/data/fixtures';
import type { CalendarEvent, TeamLeaveRequest } from '@/data/types';
import { BroadcastDialog } from '@/features/announcements/broadcast-dialog';
import { CreateEventDialog } from '@/features/calendar/create-event-dialog';
import { WorkforceStatusCard } from '@/features/dashboard/workforce-status-card';
import { formatShortDate } from '@/lib/format';

import { UpcomingEventsCard } from './upcoming-events-card';

export function TeamOperationsPage(): React.JSX.Element {
  const navigate = useNavigate();
  const [requests, setRequests] = useState<TeamLeaveRequest[]>(TEAM_LEAVE_REQUESTS);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [eventOpen, setEventOpen] = useState(false);
  const [savedEvents, setSavedEvents] = useState<CalendarEvent[]>([]);

  function resolve(id: string): void {
    setRequests((previous) => previous.filter((request) => request.id !== id));
  }

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-ink-900">Overview</h1>
          <p className="mt-1 text-base text-ink-500">Real-time pulse of your team.</p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <Button
            variant="secondary"
            className="rounded-lg"
            onClick={() => setBroadcastOpen(true)}
            leadingIcon={<Icon src={megaphoneIcon} size={16} />}
          >
            Broadcast Announcement
          </Button>
          <Button
            className="rounded-lg"
            onClick={() => setEventOpen(true)}
            leadingIcon={<Icon src={calendarIcon} size={16} className="brightness-0 invert" />}
          >
            Schedule Team Event
          </Button>
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-3">
        <StatCard
          label="Total head count"
          value={TEAM_METRICS.headCount}
          icon={<Icon src={usersIcon} size={32} className="h-4 w-8" />}
        />
        <StatCard
          label="Present today"
          value={TEAM_METRICS.presentToday}
          icon={<Icon src={userIcon} size={28} />}
        />
        <StatCard
          label="Pending leaves"
          value={String(TEAM_METRICS.pendingLeaves).padStart(2, '0')}
          valueClassName="text-warning-600"
          icon={<Icon src={calendarBlue} size={28} />}
        />
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 pt-6">
          <h2 className="font-display text-2xl font-bold text-ink-800">Leave Requests</h2>
          <button
            type="button"
            onClick={() => void navigate(ROUTES.leaves)}
            className="text-base font-medium text-brand-500 hover:underline"
          >
            View All
          </button>
        </div>

        <DataTable
          label="Pending team leave requests"
          minWidth={980}
          className="mt-4"
          head={
            <TableHeadRow>
              <Th className="pl-6 text-lg">Employee</Th>
              <Th className="text-lg">Leave Type</Th>
              <Th className="text-lg">Leave Reason</Th>
              <Th className="text-lg">Duration</Th>
              <Th className="pr-6 text-lg">Action</Th>
            </TableHeadRow>
          }
        >
          {requests.map((request) => (
            <TableRow key={request.id}>
              <Td className="pl-6">
                <button
                  type="button"
                  onClick={() => void navigate(`${ROUTES.teamOperations}/${request.id}`)}
                  className="flex items-center gap-3 rounded text-left hover:underline"
                >
                  <Avatar name={request.employee.name} src={request.employee.avatarUrl} size={32} />
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-ink-800">
                      {request.employee.name}
                    </span>
                    <span className="block text-xs text-ink-400">{request.employee.title}</span>
                  </span>
                </button>
              </Td>
              <Td className="text-ink-500">{request.label}</Td>
              <Td className="text-ink-500">{request.reason}</Td>
              <Td>
                <span className="block text-ink-800">{`${request.durationDays} Days`}</span>
                <span className="block text-sm text-ink-400">
                  {`${formatShortDate(request.startDate)} - ${formatShortDate(request.endDate)}`}
                </span>
              </Td>
              <Td className="pr-6">
                <span className="flex flex-wrap items-center gap-3">
                  <Button
                    variant="secondary"
                    size="sm"
                    className="min-w-[98px]"
                    onClick={() => resolve(request.id)}
                  >
                    Decline
                  </Button>
                  <Button size="sm" className="min-w-[98px]" onClick={() => resolve(request.id)}>
                    Approve
                  </Button>
                </span>
              </Td>
            </TableRow>
          ))}
        </DataTable>

        {requests.length === 0 ? (
          <p className="px-6 py-10 text-center text-base text-ink-400">
            No leave requests are waiting on you.
          </p>
        ) : null}
      </Card>

      <Card className="p-6">
        <div className="grid gap-8 xl:grid-cols-2">
          <WorkforceStatusCard
            members={WORKFORCE}
            presentCount={WORKFORCE_COUNTS.present}
            onLeaveCount={3}
          />
          <UpcomingEventsCard
            events={UPCOMING_EVENTS}
            onViewCalendar={() => void navigate(ROUTES.calendar)}
          />
        </div>
      </Card>

      <BroadcastDialog
        open={broadcastOpen}
        onClose={() => setBroadcastOpen(false)}
        onBroadcast={() => undefined}
      />

      <CreateEventDialog
        open={eventOpen}
        onClose={() => setEventOpen(false)}
        onSave={(event) => setSavedEvents((previous) => [...previous, event])}
      />

      {savedEvents.length > 0 ? (
        <p role="status" className="text-sm text-success-500">
          {`${savedEvents.length} event${savedEvents.length === 1 ? '' : 's'} scheduled.`}
        </p>
      ) : null}
    </>
  );
}
