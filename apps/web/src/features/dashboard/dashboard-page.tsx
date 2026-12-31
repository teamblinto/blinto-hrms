import { canManage, isLead } from '@repo/domain';
import { Link } from 'react-router-dom';

import { Card } from '@/design/card';
import { WarningNotice } from '@/features/attendance';
import { useActor } from '@/features/auth';
import { UpcomingCard } from '@/features/calendar';
import { TeamLeaveTable } from '@/features/leave';
import { InformationNotice } from '@/features/onboarding';

import { Hero } from './hero';
import { ScoresRow } from './score-cards';
import { ClockTableCard, ColleaguesCard } from './workforce-cards';

/** "Team leave waiting for you" for leads (home.js:69-73). */
function ManagerCard(): React.JSX.Element {
  return (
    <Card
      title="Team leave waiting for you"
      right={
        <Link className="link" to="/team">
          All team requests
        </Link>
      }
    >
      <TeamLeaveTable />
    </Card>
  );
}

/** Dashboard (screens.js:31-35, home.js:49-73, §7.18). */
export default function DashboardPage(): React.JSX.Element {
  const actor = useActor();
  const top = (
    <>
      <div className="toprow">
        <Hero />
      </div>
      <WarningNotice />
      <InformationNotice className="obw" />
    </>
  );

  if (canManage(actor))
    return (
      <>
        {top}
        <div className="grid">
          <ClockTableCard />
          <UpcomingCard />
        </div>
      </>
    );

  return (
    <div className="home">
      {top}
      {isLead(actor) ? <ManagerCard /> : null}
      <ScoresRow />
      <ColleaguesCard />
    </div>
  );
}
