import { useNavigate } from 'react-router-dom';

import { ROUTES } from '@/app/navigation';
import { ProfileBanner } from '@/components/layout/profile-banner';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { toLeaveBalance, toTodayStatus, toWorkforceMembers, toWorkingDay } from '@/data/adapters';
import { useToast } from '@/components/ui/toast-context';
import { ApiError } from '@/lib/api-client';
import { useClockMutation, useEmployeeDashboard } from '@/data/queries';
import { useCurrentUser } from '@/features/auth/session-context';

import { LateArrivalsCard } from './late-arrivals-card';
import { LeaveBalancesCard } from './leave-balances-card';
import { TodayStatusCard } from './today-status-card';
import { WorkforceStatusCard } from './workforce-status-card';
import { WorkingDaysCard } from './working-days-card';

export function DashboardPage(): React.JSX.Element {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const { data, error, isPending } = useEmployeeDashboard();
  const clock = useClockMutation();
  const toast = useToast();

  if (isPending) {
    return <LoadingState cards={2} />;
  }

  if (error || !data) {
    return (
      <ErrorState
        title="Could not load your dashboard"
        description="The server did not answer. Refreshing usually fixes it; if it persists, your session may have expired."
      />
    );
  }

  const status = toTodayStatus(data.today);
  const balances = data.balances.map(toLeaveBalance);
  const members = toWorkforceMembers(data.workforce);
  const workingDays = data.lastWorkingDays.map(toWorkingDay);

  // Presence comes from the server, so the button reflects the actual session rather
  // than anything this tab happens to remember.
  /**
   * Clocking in or out, with the result stated.
   *
   * The card redraws on success, but the change is a time appearing in a field somebody is
   * not necessarily looking at -- and on a phone the button and the field are not on screen
   * together. Saying it outright is the difference between "did that register?" and knowing.
   */
  function clockFor(direction: 'in' | 'out'): void {
    clock.mutate(direction, {
      onSuccess: () => {
        toast.success(direction === 'in' ? 'Clocked in' : 'Clocked out', {
          description:
            direction === 'in'
              ? 'Your arrival has been recorded against today.'
              : 'Your hours for today have been totalled.',
        });
      },
      onError: (error) => {
        toast.error(direction === 'in' ? 'Could not clock in' : 'Could not clock out', {
          description:
            error instanceof ApiError ? error.message : 'Please check your connection and retry.',
        });
      },
    });
  }

  /*
   * Late Today is HR's and the administrators' panel, and the server decides that.
   *
   * `lateToday` is null for everybody else -- not an empty list, which would mean the office
   * was punctual -- so there is nothing here to hide and nothing to hide it from. An employee
   * sees their own arrival on their own card instead, where being late is a fact about them
   * rather than a list of colleagues.
   */
  const board = (
    <WorkforceStatusCard
      members={members}
      presentCount={data.workforce.presentCount}
      onLeaveCount={data.workforce.onLeaveCount}
    />
  );
  const lateToday = data.lateToday;

  const clockedIn = data.today.presence === 'CLOCKED_IN';
  const toggleClock = (): void => {
    clockFor(clockedIn ? 'out' : 'in');
  };

  return (
    <>
      <ProfileBanner
        user={user}
        actionNote={`Shift start at: ${user.shiftStart}`}
        action={
          <Button
            variant="onBrand"
            size="lg"
            // Full width on a phone, matching the leave screen's hero. A 240px button
            // left-aligned in a full-width column reads as unfinished rather than as a
            // deliberate size, and this is the one control on the dashboard.
            className="w-full sm:w-auto sm:min-w-[240px]"
            onClick={toggleClock}
            disabled={clock.isPending}
          >
            {clock.isPending ? 'Saving…' : clockedIn ? 'Clock Out' : 'Clock In'}
          </Button>
        }
      />

      {/*
        Two halves at xl: the left one is itself split, so the workforce board and today's
        late arrivals take a quarter of the page each -- both answer "what is happening right
        now", and neither needs half a screen to do it -- while the right half is the card
        about you.

        For an employee, who is not shown the late arrivals, the board takes the left half
        alone rather than sitting in a two-column grid with an empty column beside it.

        Stacked below that, and the card about you comes first. It is the only one on the
        dashboard with something to press: burying Clock In under two panels of other
        people's whereabouts meant scrolling most of a phone screen to start your own day.

        Done by DOM order, with the card sent back to the right at xl, rather than by
        ordering it first in CSS and leaving it last in the markup. Reading order and focus
        order follow the DOM and not the order property, so the CSS-only version would have
        put the one interactive card last for a screen reader and for anybody tabbing -- on
        exactly the layout where it was moved to be first.
      */}
      <div className="stagger grid gap-5 sm:gap-6 xl:grid-cols-2 xl:gap-8">
        <TodayStatusCard
          className="xl:order-last"
          status={status}
          onCheckIn={() => {
            clockFor('in');
          }}
          onCheckOut={() => {
            clockFor('out');
          }}
        />

        {lateToday === null ? (
          board
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 sm:gap-6">
            {board}
            <LateArrivalsCard lateToday={lateToday} />
          </div>
        )}
      </div>

      {/*
        Your own figures below the shared ones. Balances are shown to every role, including
        administrators: an admin takes leave like anybody else, and the previous arrangement --
        which gave them the workforce board *instead* -- is what let the board be rendered
        twice on one screen without anyone noticing.
      */}
      <div className="stagger grid gap-5 sm:gap-6 xl:grid-cols-2 xl:gap-8">
        <LeaveBalancesCard
          balances={balances}
          onViewAll={() => void navigate(ROUTES.leaves)}
          footer={
            <Button fullWidth onClick={() => void navigate(ROUTES.leaves)}>
              Request a Leave
            </Button>
          }
        />
        <WorkingDaysCard days={workingDays} />
      </div>
    </>
  );
}
