import { useState } from 'react';

import checkCircleDark from '@/assets/icons/check-circle-dark.svg';
import closeDark from '@/assets/icons/close-dark.svg';
import clockIcon from '@/assets/icons/clock.svg';
import { ROUTES } from '@/app/navigation';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Textarea } from '@/components/ui/input';
import { EMPLOYEE_LEAVE_CASE } from '@/data/fixtures';
import { formatOrdinalDate } from '@/lib/format';

import { RejectLeaveDialog } from './reject-leave-dialog';

const MAX_NOTE = 200;

type Decision = 'pending' | 'approved' | 'rejected';

export function EmployeeDetailsPage(): React.JSX.Element {
  const { approver, employee, request, summary } = EMPLOYEE_LEAVE_CASE;
  const [note, setNote] = useState('');
  const [decision, setDecision] = useState<Decision>('pending');
  const [rejectOpen, setRejectOpen] = useState(false);

  return (
    <>
      <Breadcrumbs
        items={[{ label: 'Team Operations', to: ROUTES.teamOperations }, { label: 'Details' }]}
      />

      <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">Employee Details</h1>

      <Card className="p-6">
        <div className="flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-4">
            <Avatar name={employee.name} src={employee.avatarUrl} size={64} />
            <div>
              <p className="text-lg font-semibold text-ink-800">{employee.name}</p>
              <p className="text-base text-ink-500">{employee.role}</p>
              <Badge tone="success" className="mt-1">
                {employee.active ? 'Active' : 'Inactive'}
              </Badge>
            </div>
          </div>

          <div className="border-line-300 sm:border-l sm:pl-6">
            <p className="text-sm text-ink-400">Employee Id:</p>
            <p className="text-base text-ink-800">{employee.employeeId}</p>
          </div>
        </div>
      </Card>

      <div className="grid gap-5 sm:gap-6 xl:gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,330px)]">
        <Card className="flex flex-col gap-6 p-4 sm:p-6">
          <h2 className="text-xl font-semibold text-ink-800">Current Leave Request</h2>

          <dl className="grid gap-4 rounded-lg border border-line-300 p-4 sm:grid-cols-3">
            <div className="border-line-300 sm:border-r">
              <dt className="text-sm text-ink-400">From:</dt>
              <dd className="text-base text-ink-800">{formatOrdinalDate(request.startDate)}</dd>
            </div>
            <div className="border-line-300 sm:border-r">
              <dt className="text-sm text-ink-400">To:</dt>
              <dd className="text-base text-ink-800">{formatOrdinalDate(request.endDate)}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-400">Duration:</dt>
              <dd className="text-base text-ink-800">{`${request.durationDays} Days`}</dd>
            </div>
          </dl>

          <div>
            <h3 className="text-xl font-semibold text-ink-800">Reason</h3>
            <p className="mt-3 rounded-lg border border-line-300 px-4 py-4 text-base text-ink-700">
              {request.reason}
            </p>
          </div>

          <div>
            <h3 className="text-xl font-semibold text-ink-800">Approval By</h3>
            <div className="mt-3 w-fit rounded-lg border border-line-300 px-6 pt-4 pb-0 text-center">
              <Avatar name={approver.name} src={approver.avatarUrl} size={44} className="mx-auto" />
              <p className="mt-2 text-base text-ink-800">{approver.name}</p>
              <p className="text-sm text-ink-400">{approver.title}</p>
              <span className="mt-2 -mb-3 inline-flex items-center gap-2 rounded-full bg-warning-100 px-3 py-1 text-sm text-warning-600">
                <Icon src={clockIcon} size={12} />
                Waiting for approval
              </span>
            </div>
          </div>

          <Field label="Add a note (Optional)">
            {(props) => (
              <div className="relative">
                <Textarea
                  {...props}
                  rows={4}
                  maxLength={MAX_NOTE}
                  placeholder="Briefly describe the reason of the leave"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
                <span className="pointer-events-none absolute right-4 bottom-3 text-xs text-ink-400">
                  {`${note.length}/${MAX_NOTE}`}
                </span>
              </div>
            )}
          </Field>

          {decision === 'pending' ? (
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
              <Button
                variant="secondary"
                className="rounded-lg"
                onClick={() => setRejectOpen(true)}
                leadingIcon={<Icon src={closeDark} size={12} />}
              >
                Reject Request
              </Button>
              <Button
                variant="success"
                className="rounded-lg"
                onClick={() => setDecision('approved')}
                leadingIcon={
                  <Icon src={checkCircleDark} size={14} className="brightness-0 invert" />
                }
              >
                Approve Request
              </Button>
            </div>
          ) : (
            <p
              role="status"
              className={
                decision === 'approved'
                  ? 'rounded-lg bg-success-50 px-4 py-3 text-base text-success-500'
                  : 'rounded-lg bg-danger-50 px-4 py-3 text-base text-danger-700'
              }
            >
              {decision === 'approved'
                ? `Leave request approved for ${employee.name}.`
                : `Leave request rejected for ${employee.name}.`}
            </p>
          )}
        </Card>

        <Card className="h-fit p-6">
          <h2 className="text-xl font-semibold text-ink-800">Leave Summery</h2>

          <ul className="mt-4 flex flex-col gap-4">
            {summary.map((entry) => (
              <li key={entry.label} className="rounded-lg border border-line-300 px-4 py-3">
                <p className="text-sm text-ink-500">{entry.label}</p>
                <p className="mt-1 flex items-center justify-between gap-3">
                  <span className="font-display text-2xl font-bold text-ink-900">
                    {entry.remaining}
                    <span className="text-sm font-normal text-ink-400">{`/${entry.total}`}</span>
                  </span>
                  <Badge tone="neutral" className="px-3">{`Used ${entry.used}`}</Badge>
                </p>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <RejectLeaveDialog
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        onConfirm={() => setDecision('rejected')}
      />
    </>
  );
}
