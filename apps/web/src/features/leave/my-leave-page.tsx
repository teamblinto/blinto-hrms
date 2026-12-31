import { dayLabel, fmt, typeLabel } from '@repo/domain';
import type { LeaveOverview } from '@repo/types';
import { Link } from 'react-router-dom';

import { useDialog } from '@/app/dialog-url';
import { Breadcrumb } from '@/design/breadcrumb';
import { Button } from '@/design/button';
import { Call } from '@/design/call';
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
        value={s ? `${String(s.score)}%` : ''}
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
        <Meter
          parts={[['c-blue', reqs ? (s?.good ?? 0) : 1, 'Followed policy']]}
          total={reqs || 1}
          label="Requests that followed policy"
        />
      </Kpi>
      <Kpi label="Days left" value={`${String(sum('left'))} of ${String(sum('total'))}`} />
      <Kpi label="Days taken" value={sum('used') + sum('booked')} />
      <Kpi label="Requests waiting" value={o?.waiting ?? 0} />
    </div>
  );
}

/** `leaveBalances()` (leave.js): the balances, planned changes and leave given each time. */
function LeaveBalances({ o }: { o: LeaveOverview | undefined }): React.JSX.Element {
  return (
    <Card title="Leave balances">
      <div className="body lbal">
        <BalanceRows rows={o?.balances ?? []} />
      </div>
      {o?.planned.length ? (
        <div className="lnext">
          {o.planned.map((x) => (
            <Call key={x.type} kind="info">
              {`${typeLabel(x.name)} changes from ${String(x.before)} to ${dayLabel(x.after)} on ${fmt(x.startsOn)}.`}
            </Call>
          ))}
        </div>
      ) : null}
      {o?.events.length ? (
        <div className="lother">
          <h3>Other leave you can take</h3>
          <ul>
            {o.events.map((c) => (
              <li key={c.type}>
                <span>{typeLabel(c.name)}</span>
                <b>{dayLabel(c.days)} each time</b>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Card>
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
        <LeaveBalances o={overview.data} />
        {applying ? null : (
          <div className="ponly mapply">
            <Button cls="pri" icon="plus" href="/leaves/apply">
              Apply for leave
            </Button>
          </div>
        )}
        {draft.isPending || !overview.data ? null : (
          <LeaveForm
            key={generation}
            trial={user.employmentType !== 'FULL_TIME'}
            types={overview.data.types}
            draft={draft.data ?? null}
          />
        )}
      </div>
      <LeaveHistory me={user} team={team} />
    </div>
  );
}
