import { canManage, shiftText } from '@repo/domain';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';

import { Segmented } from '@/design/segmented';
import { useActor } from '@/features/auth';

import { useLateOverview, useOfficeTime } from './api';

type Tab = 'team' | 'late' | 'time';
const PATH: Record<Tab, string> = {
  team: '/team-attendance',
  late: '/team-attendance/late',
  time: '/team-attendance/office-time',
};

/** Team attendance header: Team | Late arrivals | Office time (`attTabs`, late.js). */
export function TeamHead({ tab, extra }: { tab: Tab; extra?: ReactNode }): React.JSX.Element {
  const actor = useActor();
  const navigate = useNavigate();
  const { data } = useOfficeTime();
  const late = useLateOverview().data?.warnings ?? [];
  const decide = late.filter((w) => w.status === 'EXPLAINED' && w.canDecide).length;

  // `.head.wfhead`: the tabs sit in `.right`, first on phones.
  return (
    <div className="head wfhead">
      <div>
        <h1>Team attendance</h1>
        <p>{data ? shiftText(data.current) : '\u00A0'}</p>
      </div>
      <div className="right">
        {extra}
        <Segmented<Tab>
          label="Team attendance view"
          options={[
            { value: 'team', label: 'Team' },
            { value: 'late', label: `Late arrivals${decide ? ` ${String(decide)}` : ''}` },
            ...(canManage(actor) ? [{ value: 'time' as const, label: 'Office time' }] : []),
          ]}
          value={tab}
          onChange={(v) => {
            void navigate(PATH[v]);
          }}
        />
      </div>
    </div>
  );
}
