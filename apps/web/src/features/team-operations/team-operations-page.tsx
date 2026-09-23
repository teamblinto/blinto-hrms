import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import calendarBlue from '@/assets/icons/calendar-blue.svg';
import calendarIcon from '@/assets/icons/calendar.svg';
import downloadIcon from '@/assets/icons/download.svg';
import megaphoneIcon from '@/assets/icons/megaphone.svg';
import userIcon from '@/assets/icons/user.svg';
import usersIcon from '@/assets/icons/users.svg';
import { ROUTES } from '@/app/navigation';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { StatCard } from '@/components/ui/stat-card';
import { PageHeader } from '@/components/ui/page-header';
import { exportsApi } from '@/data/api';
import { toWorkforceMembers } from '@/data/adapters';
// Events remain fixtures: the calendar module is not part of this release.
import { useTeamDashboard, useUpcomingEvents } from '@/data/queries';
import { BroadcastDialog } from '@/features/announcements/broadcast-dialog';
import { CreateEventDialog } from '@/features/calendar/create-event-dialog';
import { WorkforceStatusCard } from '@/features/dashboard/workforce-status-card';
import { useExport } from '@/lib/use-export';

import { LateReportCard } from './late-report-card';
import { OverseenLeaveCard } from './overseen-leave-card';
import { UpcomingEventsCard } from './upcoming-events-card';

/**
 * The first of this month through today.
 *
 * Month-to-date rather than a whole month because the useful export is almost always "how
 * are we doing so far"; a finished month is a special case of the same thing, exported on
 * the first.
 */
function monthToDate(): { from: string; to: string } {
  const now = new Date();
  const iso = (date: Date): string => date.toISOString().slice(0, 10);

  return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(now) };
}

export function TeamOperationsPage(): React.JSX.Element {
  /*
   * Nothing is retired here any more.
   *
   * This page cleared the leave count back when the approval queue was on it. The queue has
   * moved to Employee Leaves, so clearing from here marked requests as read that the reader
   * had not been shown -- and the leave that is still listed below is a handover question,
   * which the notification was not about.
   */
  const navigate = useNavigate();
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [eventOpen, setEventOpen] = useState(false);
  const csv = useExport();

  const { data } = useTeamDashboard();
  const upcomingEvents = useUpcomingEvents(3);

  const metrics = data?.metrics ?? { headCount: 0, presentToday: 0, pendingLeaves: 0 };
  const members = data ? toWorkforceMembers(data.workforce) : [];

  return (
    <>
      <PageHeader
        title="Team Operations"
        description="Real-time pulse of your team."
        actions={
          <>
            {/* The whole organisation, this month to date -- the range HR reconciles against. */}
            <Button
              variant="secondary"
              className="rounded-lg"
              disabled={csv.isPending}
              onClick={() => {
                const range = monthToDate();
                csv.run(() => exportsApi.attendance(range.from, range.to));
              }}
              leadingIcon={<Icon src={downloadIcon} size={16} />}
            >
              {csv.isPending ? 'Preparing…' : 'Export Attendance'}
            </Button>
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
          </>
        }
      />

      {csv.error ? (
        <p role="alert" className="text-base text-danger-500">
          {csv.error}
        </p>
      ) : null}

      <div className="stagger grid gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3 lg:gap-8">
        <StatCard
          label="Total head count"
          value={metrics.headCount}
          icon={<Icon src={usersIcon} size={32} className="h-4 w-8" />}
        />
        <StatCard
          label="Present today"
          value={metrics.presentToday}
          icon={<Icon src={userIcon} size={28} />}
        />
        <StatCard
          label="Pending leaves"
          value={String(metrics.pendingLeaves).padStart(2, '0')}
          valueClassName="text-warning-600"
          icon={<Icon src={calendarBlue} size={28} />}
        />
      </div>

      {/*
        The manager's one job on leave, and the whole of their leave section now.
        The decision itself belongs to HR -- it is taken on Employee Leaves -- so what is
        left here is the question only the person responsible for the work can answer.
      */}
      <OverseenLeaveCard />

      {/*
        Below both: a monthly report is something somebody comes looking for. It carries its
        own card, so it is not nested inside the panel beneath it.
      */}
      <LateReportCard />

      <div className="grid gap-5 sm:gap-6 xl:grid-cols-2 xl:gap-8">
        <WorkforceStatusCard
          members={members}
          presentCount={data?.workforce.presentCount ?? 0}
          onLeaveCount={data?.workforce.onLeaveCount ?? 0}
        />
        <UpcomingEventsCard
          events={upcomingEvents.data ?? []}
          onViewCalendar={() => void navigate(ROUTES.calendar)}
        />
      </div>

      <BroadcastDialog open={broadcastOpen} onClose={() => setBroadcastOpen(false)} />

      {/* Both dialogs persist through the API and invalidate their own queries, so this
          screen no longer tracks what was created. */}
      {eventOpen ? <CreateEventDialog open onClose={() => setEventOpen(false)} /> : null}
    </>
  );
}
