import { canSeeLeaveQueue, dayLabel, range, typeLabel } from '@repo/domain';

import { Button } from '@/design/button';
import { Chip } from '@/design/chip';
import { Table } from '@/design/table';
import { Who } from '@/design/who';
import { useActor } from '@/features/auth';

import { useLeaveQueue } from './api';
import { SplitNote } from './parts';

/**
 * Body of the dashboard card "Team leave waiting for you" (home.js:69-73): the requests waiting
 * for the signed-in line manager. The dashboard supplies the card and its "All team requests" link.
 */
export function TeamLeaveTable(): React.JSX.Element {
  const actor = useActor();
  const items = (useLeaveQueue(canSeeLeaveQueue(actor)).data?.items ?? []).filter(
    (r) => r.status === 'PENDING_MANAGER' && r.canDecide,
  );

  return (
    <Table
      columns={[
        { label: 'Employee' },
        { label: 'Leave type' },
        { label: 'Date' },
        { label: 'Duration' },
        { label: 'Policy checks' },
        { label: 'Action', className: 'num' },
      ]}
      rows={items.map((r) => ({
        key: r.id,
        cells: [
          <Who key="w" person={r.person} sub={r.person.jobTitle ?? ''} />,
          <>
            {typeLabel(r.typeName)}
            {r.urgency === 'EMERGENCY' ? (
              <>
                {' '}
                <Chip kind="bad">Emergency</Chip>
              </>
            ) : null}
          </>,
          range(r),
          <>
            {dayLabel(r.days)}
            <SplitNote r={r} />
          </>,
          r.openChecksCount ? (
            <Chip key="c" kind="warn">{`${String(r.openChecksCount)} to review`}</Chip>
          ) : (
            <Chip key="c" kind="ok">
              No issues
            </Chip>
          ),
          <Button key="b" cls="sm pri" href={`/team/${r.id}`}>
            Review
          </Button>,
        ],
      }))}
      empty="No team requests waiting"
    />
  );
}
