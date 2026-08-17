import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ROUTES } from '@/app/navigation';
import { ProfileBanner } from '@/components/layout/profile-banner';
import { Button } from '@/components/ui/button';
import {
  LAST_WORKING_DAYS,
  LEAVE_BALANCES,
  TODAY_STATUS,
  WORKFORCE,
  WORKFORCE_COUNTS,
} from '@/data/fixtures';
import { useCurrentUser } from '@/features/auth/session-context';
import type { TodayStatus } from '@/data/types';

import { LeaveBalancesCard } from './leave-balances-card';
import { TodayStatusCard } from './today-status-card';
import { WorkforceStatusCard } from './workforce-status-card';
import { WorkingDaysCard } from './working-days-card';

function currentTime(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour: '2-digit',
    hour12: true,
    minute: '2-digit',
  });
}

export function DashboardPage(): React.JSX.Element {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const [status, setStatus] = useState<TodayStatus>(TODAY_STATUS);

  const clockedIn = status.checkInAt !== null && status.checkOutAt === null;

  function checkIn(): void {
    setStatus((previous) => ({ ...previous, active: true, checkInAt: currentTime() }));
  }

  function checkOut(): void {
    setStatus((previous) => ({ ...previous, active: false, checkOutAt: currentTime() }));
  }

  // Admins see the org-wide roster where an employee sees their own balances.
  const isAdmin = user.role === 'admin';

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
            onClick={clockedIn ? checkOut : checkIn}
          >
            {clockedIn ? 'Clock Out' : 'Clock In'}
          </Button>
        }
      />

      <div className="grid gap-8 xl:grid-cols-2">
        {isAdmin ? (
          <WorkforceStatusCard
            members={WORKFORCE}
            presentCount={WORKFORCE_COUNTS.present}
            onLeaveCount={WORKFORCE_COUNTS.onLeave}
          />
        ) : (
          <LeaveBalancesCard
            balances={LEAVE_BALANCES}
            onViewAll={() => void navigate(ROUTES.leaves)}
            footer={
              <Button fullWidth onClick={() => void navigate(ROUTES.leaves)}>
                Request a Leave
              </Button>
            }
          />
        )}

        <TodayStatusCard status={status} onCheckIn={checkIn} onCheckOut={checkOut} />
      </div>

      <div className="grid gap-8 xl:grid-cols-2">
        {isAdmin ? (
          <>
            <WorkingDaysCard days={LAST_WORKING_DAYS} />
            <WorkforceStatusCard
              members={WORKFORCE}
              presentCount={WORKFORCE_COUNTS.present}
              onLeaveCount={WORKFORCE_COUNTS.onLeave}
            />
          </>
        ) : (
          <>
            <WorkforceStatusCard
              members={WORKFORCE}
              presentCount={WORKFORCE_COUNTS.present}
              onLeaveCount={user.role === 'hr' ? WORKFORCE_COUNTS.onLeave : 0}
            />
            <WorkingDaysCard days={LAST_WORKING_DAYS} />
          </>
        )}
      </div>
    </>
  );
}
