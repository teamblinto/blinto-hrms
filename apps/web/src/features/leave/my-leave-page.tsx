import { Link } from 'react-router-dom';

import { useDialog } from '@/app/dialog-url';
import { Breadcrumb } from '@/design/breadcrumb';
import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { Kpi } from '@/design/kpi';
import { Meter } from '@/design/meter';
import { useSession } from '@/features/auth';
import { useReports } from '@/features/people';
import { cn } from '@/lib/cn';

import { useLeaveDraft, useLeaveOverview } from './api';
import { useLeaveFormGeneration } from './form-store';
import { LeaveForm } from './leave-form';
import { LeaveHistory } from './leave-history';
import { BalanceRows } from './parts';

/** KPIs (leave.js:21-26). */
function LeaveKpis(): React.JSX.Element {
  const o = useLeaveOverview('me').data;
  const sum = (k: 'left' | 'total' | 'used' | 'booked') =>
    (o?.balances ?? []).reduce((n, x) => n + x[k], 0);
  const s = o?.score;
  const reqs = s?.total ?? 0;

  return (
    <div className="kpis lkpis">
      <Kpi
        label="Leave score"
        value={s?.score === null || !s ? 'No data' : `${String(s.score)}%`}
        note={
          reqs ? (
            <button
              type="button"
              className="link"
              onClick={() =>
                document.querySelector('.hist')?.scrollIntoView({ behavior: 'smooth' })
              }
            >
              See details
            </button>
          ) : undefined
        }
      >
        {reqs ? (
          <Meter
            parts={[['c-blue', s?.good ?? 0, 'Followed policy']]}
            total={reqs}
            label="Requests that followed policy"
          />
        ) : null}
      </Kpi>
      <Kpi label="Days left" value={`${String(sum('left'))} of ${String(sum('total'))}`} />
      <Kpi label="Days taken" value={sum('used') + sum('booked')} />
      <Kpi label="Requests waiting" value={o?.waiting ?? 0} />
    </div>
  );
}

/** My Leave (leave.js:72-84); `/leaves/apply` shows only the form on phones. */
export default function MyLeavePage({
  applying = false,
}: {
  applying?: boolean;
}): React.JSX.Element {
  const { user } = useSession();
  const { href } = useDialog();
  const overview = useLeaveOverview('me');
  const draft = useLeaveDraft();
  const team = useReports().data ?? [];
  const generation = useLeaveFormGeneration();

  return (
    <div className={cn('lpage', applying && 'applying')}>
      <Breadcrumb
        className="ponly"
        items={[{ label: 'My Leave', to: '/leaves' }]}
        current="Apply"
      />
      <div className="head">
        <div>
          <h1>
            {applying ? (
              <>
                <span className="donly">My Leave</span>
                <span className="ponly">Apply for leave</span>
              </>
            ) : (
              'My Leave'
            )}
          </h1>
          <p>Check your balance, request leave and follow your requests.</p>
        </div>
        {applying ? (
          <div className="right ponly">
            <Link className="link" to={href('policy')}>
              Leave policy
            </Link>
          </div>
        ) : null}
      </div>
      <LeaveKpis />
      <div className="grid g-leave">
        <Card title="Leave balances">
          <div className="body lbal">
            <BalanceRows rows={overview.data?.balances ?? []} />
          </div>
        </Card>
        {applying ? null : (
          <div className="ponly mapply">
            <Button cls="pri" icon="plus" href="/leaves/apply">
              Apply for leave
            </Button>
          </div>
        )}
        {draft.isPending ? null : (
          <LeaveForm
            key={generation}
            trial={user.employmentType !== 'FULL_TIME'}
            draft={draft.data ?? null}
          />
        )}
      </div>
      <LeaveHistory me={user} team={team} />
    </div>
  );
}
