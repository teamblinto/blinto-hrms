import { dayLabel, finalBy, fmt, leaveTypeName, range, typeLabel } from '@repo/domain';
import type { LeaveRequestItem, PersonRef } from '@repo/types';
import { useState } from 'react';

import { useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { Chip } from '@/design/chip';
import { useConfirm } from '@/design/confirm-context';
import { Table } from '@/design/table';
import { useToast } from '@/design/toast-context';
import { errorText } from '@/lib/api-client';

import { useLeaveHistory, useLeaveOverview, useRequestAction } from './api';
import { FilterSelect, SearchBox } from './filters';
import { BalanceRows, PolicyCellView, SickTag, StatusChip } from './parts';
import { decisionOf } from './text';

const TYPES = [
  'Annual',
  'Casual',
  'Sick',
  'Maternity',
  'Paternity',
  'Bereavement',
  'Wedding',
  'Leave without pay',
];

/** Note column (leave.js:76). */
function note(r: LeaveRequestItem, own: boolean): React.JSX.Element | string {
  const pending = r.status === 'PENDING_MANAGER' || r.status === 'PENDING_FINAL';
  if (!own) return !pending ? (r.autoApproved ? 'No approval needed' : decisionOf(r)) : '';
  if (r.status === 'REJECTED')
    return (
      <>
        {decisionOf(r)}{' '}
        {r.reviewState && r.reviewState !== 'REOPENED' ? (
          r.reviewState === 'KEPT' ? (
            <Chip kind="neutral">Review closed, still rejected</Chip>
          ) : (
            <Chip kind="info">Review requested</Chip>
          )
        ) : null}
      </>
    );
  if (pending) return '';
  return r.autoApproved ? 'No approval needed' : decisionOf(r);
}

/** Which button the Action column shows (leave.js:78). */
const actionOf = (r: LeaveRequestItem): 'review' | 'withdraw' | null =>
  r.status === 'REJECTED' && !(r.reviewState && r.reviewState !== 'REOPENED')
    ? 'review'
    : r.canWithdraw
      ? 'withdraw'
      : null;

/** Action column, own history only (leave.js:78): Ask for review or Withdraw. */
function Action({
  r,
  kind,
}: {
  r: LeaveRequestItem;
  kind: 'review' | 'withdraw';
}): React.JSX.Element {
  const toast = useToast();
  const confirm = useConfirm();
  const review = useRequestAction('review');
  const withdraw = useRequestAction('withdraw');

  if (kind === 'review')
    return (
      <Button
        cls="sm pri"
        onClick={() => {
          review.mutateAsync(r.id).then(
            () => {
              toast(`Review requested from ${finalBy(r.person)}`);
            },
            (cause: unknown) => {
              toast(errorText(cause));
            },
          );
        }}
      >
        Ask for review
      </Button>
    );
  return (
    <Button
      cls="sm pri"
      onClick={() => {
        // app.js:103
        const approved = r.status === 'APPROVED';
        void confirm({
          title: approved ? 'Withdraw approved leave?' : 'Withdraw leave request?',
          text: approved
            ? 'The leave is cancelled and the days go back to your balance. Your line manager and HR will see it as withdrawn.'
            : 'It leaves the approval queue and no balance is deducted.',
          yes: 'Withdraw',
        }).then(async (yes) => {
          if (!yes) return;
          try {
            await withdraw.mutateAsync(r.id);
            toast(approved ? 'Leave withdrawn' : 'Request withdrawn');
          } catch (cause) {
            toast(errorText(cause));
          }
        });
      }}
    >
      Withdraw
    </Button>
  );
}

/** "My leave history" / "{name}, leave history" (leave.js:73-83). */
export function LeaveHistory({
  me,
  team,
}: {
  me: PersonRef;
  /** People whose leave the viewer may read (employee picker); empty hides it. */
  team: readonly PersonRef[];
}): React.JSX.Element {
  const { href } = useDialog();
  const [lemp, setLemp] = useState('');
  const [st, setSt] = useState('');
  const [lt, setLt] = useState('');
  const [ly, setLy] = useState('');
  const [q, setQ] = useState('');
  const p = team.find((x) => x.id === lemp) ?? me;
  const own = p.id === me.id;
  const history = useLeaveHistory(p.id);
  const overview = useLeaveOverview(own ? 'me' : p.id);
  const types = p.employmentType === 'FULL_TIME' ? TYPES : ['Casual'];
  const all = history.data ?? [];
  const years = [...new Set(all.map((r) => r.from.slice(0, 4)))].sort().reverse();
  const list = all.filter(
    (r) =>
      (!ly || r.from.startsWith(ly)) &&
      (!lt || leaveTypeName(r.type) === lt) &&
      (!st || r.statusText === st) &&
      (!q ||
        `${leaveTypeName(r.type)} ${r.reason} ${range(r)}`.toLowerCase().includes(q.toLowerCase())),
  );

  return (
    <Card
      title={own ? 'My leave history' : `${p.fullName}, leave history`}
      className="hist"
      right={
        <>
          {team.length ? (
            <FilterSelect
              label="Employee"
              empty="My leave"
              dataFilter="lemp"
              options={team.map((x) => ({ value: x.id, label: x.fullName }))}
              value={own ? '' : p.id}
              onChange={(x) => {
                setLemp(x);
                if (x && !team.find((y) => y.id === x && y.employmentType === 'FULL_TIME'))
                  setLt('');
              }}
            />
          ) : null}
          <FilterSelect
            label="All statuses"
            options={[
              'Pending manager',
              `Pending ${finalBy(p)} approval`,
              'Approved',
              'Rejected',
              'Withdrawn',
            ]}
            value={st}
            onChange={setSt}
          />
          {types.length > 1 ? (
            <FilterSelect label="All leave types" options={types} value={lt} onChange={setLt} />
          ) : null}
          {years.length > 1 ? (
            <FilterSelect label="All years" options={years} value={ly} onChange={setLy} />
          ) : null}
          <SearchBox placeholder="Search leave" value={q} onChange={setQ} />
        </>
      }
    >
      {own ? null : (
        <div className="body lbal lbal-row">
          <BalanceRows rows={overview.data?.balances ?? []} />
        </div>
      )}
      <Table
        columns={[
          { label: 'Leave type' },
          { label: 'Date' },
          { label: 'Duration' },
          { label: 'Status' },
          { label: 'Policy', className: 'wrap' },
          { label: 'Note', className: 'wrap' },
          ...(own ? [{ label: 'Action', className: 'num' }] : []),
        ]}
        rows={list.map((r) => {
          const act = actionOf(r);
          return {
            key: r.id,
            cells: [
              <>
                <strong>{typeLabel(r.type)}</strong>
                <small>Applied {r.appliedOn ? fmt(r.appliedOn) : ''}</small>
                <SickTag r={r} />
              </>,
              range(r),
              r.half ? 'Half day' : dayLabel(r.days),
              <StatusChip key="s" status={r.status} text={r.statusText} />,
              <PolicyCellView
                key="p"
                policy={r.policy}
                excuseHref={href('excuse', { id: r.id })}
              />,
              note(r, own),
              ...(own ? [act ? <Action key="a" r={r} kind={act} /> : ''] : []),
            ],
          };
        })}
        empty={all.length ? 'No matching requests' : 'No leave requests yet'}
      />
      <div className="foot">
        Showing {list.length} of {all.length} requests
      </div>
    </Card>
  );
}
