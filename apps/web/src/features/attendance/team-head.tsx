import { canManage, shiftText } from '@repo/domain';
import { useNavigate } from 'react-router-dom';

import { PageHead } from '@/design/page-head';
import { Segmented } from '@/design/segmented';
import { useActor } from '@/features/auth';

import { useOfficeTime } from './api';

/** Team attendance header with the Team | Office time switch for canManage (attendance.js:98-100). */
export function TeamHead({ tab }: { tab: 'team' | 'time' }): React.JSX.Element {
  const actor = useActor();
  const navigate = useNavigate();
  const { data } = useOfficeTime();

  return (
    <PageHead
      title="Team attendance"
      sub={data ? shiftText(data.current) : ' '}
      right={
        canManage(actor) ? (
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
        ) : undefined
      }
    />
  );
}
