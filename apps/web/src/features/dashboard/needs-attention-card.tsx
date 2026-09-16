import { Link } from 'react-router-dom';

import type { TodayAttention } from '@repo/types';

import { ROUTES } from '@/app/navigation';
import { Avatar } from '@/components/ui/avatar';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/cn';

export interface NeedsAttentionCardProps {
  attention: TodayAttention;
  className?: string;
}

/**
 * The current exceptions, in the order somebody would act on them.
 *
 * People first, paperwork second. Somebody expected an hour ago and still not here is a
 * phone call; a day awaiting a correction and a signup awaiting a decision are both jobs that
 * keep. Deliberately no leave queue: the Leave Applications panel above owns that, and the
 * same decision in two places on one screen is how both stop being trusted.
 *
 * The missing are only listed once their own shift has started, which the server decides --
 * flagging an eleven o'clock starter at nine would make this list something to scroll past.
 */
export function NeedsAttentionCard({
  attention,
  className,
}: NeedsAttentionCardProps): React.JSX.Element {
  const jobs = [
    {
      count: attention.reviewCount,
      key: 'review',
      label: attention.reviewCount === 1 ? 'day awaiting review' : 'days awaiting review',
      note: 'Closed automatically because nobody clocked out.',
      to: ROUTES.attendance,
    },
    {
      count: attention.signupCount,
      key: 'signups',
      label: attention.signupCount === 1 ? 'signup to approve' : 'signups to approve',
      note: 'People who have signed in but hold no account yet.',
      to: ROUTES.workforce,
    },
  ].filter((job) => job.count > 0);

  return (
    <Card className={cn('flex flex-col overflow-hidden', className)}>
      <div className="p-5 pb-3">
        <h2 className="font-display text-xl leading-tight font-semibold tracking-tight text-ink-900">
          Needs Attention
        </h2>
        <p className="mt-1 text-sm text-ink-500">Today’s exceptions, most urgent first.</p>
      </div>

      {attention.missing.length > 0 ? (
        <div className="px-5 pb-2">
          <h3 className="text-xs font-semibold tracking-wide text-danger-700 uppercase">
            {attention.missing.length === 1
              ? '1 person is not in yet'
              : `${String(attention.missing.length)} people are not in yet`}
          </h3>
          <ul className="mt-2 flex flex-col gap-1">
            {attention.missing.map((member) => (
              <li key={member.employee.id} className="flex items-center gap-2.5">
                <Avatar
                  name={member.employee.fullName}
                  src={member.employee.avatarUrl ?? undefined}
                  size={28}
                />
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink-800">
                  {member.employee.fullName}
                </span>
                {member.shiftStartTime ? (
                  <span className="shrink-0 text-xs text-ink-400 tabular-nums">
                    {`due ${member.shiftStartTime.slice(0, 5)}`}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {jobs.length > 0 ? (
        <ul className="flex flex-col gap-2 px-5 pt-2 pb-5">
          {jobs.map((job) => (
            <li key={job.key}>
              <Link
                to={job.to}
                className="flex items-center gap-3 rounded-xl border border-line-200 px-3 py-2.5 transition-colors duration-200 hover:border-brand-200 hover:bg-ink-50"
              >
                <span className="font-display text-lg font-semibold text-ink-900 tabular-nums">
                  {job.count}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink-800">{job.label}</span>
                  <span className="block truncate text-xs text-ink-400">{job.note}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="pb-5" />
      )}
    </Card>
  );
}
