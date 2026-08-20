import { useNavigate } from 'react-router-dom';

import { ROUTES } from '@/app/navigation';
import { ProfileBanner } from '@/components/layout/profile-banner';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/states';
import {
  toLeaveBalance,
  toTodayStatus,
  toWorkforceMembers,
  toWorkingDay,
} from '@/data/adapters';
import { useClockMutation, useEmployeeDashboard } from '@/data/queries';
import { useCurrentUser } from '@/features/auth/session-context';

import { LeaveBalancesCard } from './leave-balances-card';
import { TodayStatusCard } from './today-status-card';
import { WorkforceStatusCard } from './workforce-status-card';
import { WorkingDaysCard } from './working-days-card';

export function DashboardPage(): React.JSX.Element {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const { data, error, isPending } = useEmployeeDashboard();
  const clock = useClockMutation();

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
  const clockedIn = data.today.presence === 'CLOCKED_IN';
  const toggleClock = (): void => {
    clock.mutate(clockedIn ? 'out' : 'in');
  };

  // Admins see the org-wide roster where an employee sees their own balances.
  const isAdmin = user.role === 'admin';

  const workforceCard = (
    <WorkforceStatusCard
      members={members}
      presentCount={data.workforce.presentCount}
      onLeaveCount={data.workforce.onLeaveCount}
    />
  );

  return (
    <>
      <ProfileBanner
        user={user}
        actionNote={`Shift start at: ${user.shiftStart}`}
        action={
          <Button
            variant="onBrand"
            size="lg"
            className="min-w-[240px]"
            onClick={toggleClock}
            disabled={clock.isPending}
          >
            {clock.isPending ? 'Saving…' : clockedIn ? 'Clock Out' : 'Clock In'}
          </Button>
        }
      />

      <div className="stagger grid gap-5 sm:gap-6 xl:grid-cols-2 xl:gap-8">
        {isAdmin ? (
          workforceCard
        ) : (
          <LeaveBalancesCard
            balances={balances}
            onViewAll={() => void navigate(ROUTES.leaves)}
            footer={
              <Button fullWidth onClick={() => void navigate(ROUTES.leaves)}>
                Request a Leave
              </Button>
            }
          />
        )}

        <TodayStatusCard
          status={status}
          onCheckIn={() => {
            clock.mutate('in');
          }}
          onCheckOut={() => {
            clock.mutate('out');
          }}
        />
      </div>

      <div className="stagger grid gap-5 sm:gap-6 xl:grid-cols-2 xl:gap-8">
        {isAdmin ? (
          <>
            <WorkingDaysCard days={workingDays} />
            {workforceCard}
          </>
        ) : (
          <>
            {workforceCard}
            <WorkingDaysCard days={workingDays} />
          </>
        )}
      </div>
    </>
  );
}
