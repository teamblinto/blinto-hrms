import { canManage, shiftText } from '@repo/domain';
import { useNavigate } from 'react-router-dom';

import { Segmented } from '@/design/segmented';
import { useActor } from '@/features/auth';

import { useOfficeTime } from './api';

/** Team attendance header with the Team | Office time switch for canManage (attendance.js:98-100). */
export function TeamHead({ tab }: { tab: 'team' | 'time' }): React.JSX.Element {
  const actor = useActor();
  const navigate = useNavigate();
  const { data } = useOfficeTime();

  // `.head.wfhead` (attendance.js:123): the tabs sit in `.right`, first on phones.
  return (
    <div className="head wfhead">
      <div>
        <h1>Team attendance</h1>
        <p>{data ? shiftText(data.current) : ' '}</p>
      </div>
      {canManage(actor) ? (
        <div className="right">
          <Segmented
            label="Team attendance view"
            options={[
              { value: 'team', label: 'Team' },
              { value: 'time', label: 'Office time' },
            ]}
            value={tab}
            onChange={(v) => {
              void navigate(v === 'time' ? '/team-attendance/office-time' : '/team-attendance');
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
