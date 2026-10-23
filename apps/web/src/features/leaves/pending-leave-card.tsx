import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast-context';
import { useReviewLeaveRequest } from '@/data/queries';
import type { TeamLeaveRequest } from '@/data/types';
import { describeDuration } from './leave-duration';
import { RejectLeaveDialog } from './reject-leave-dialog';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatShortDate } from '@/lib/format';

export interface PendingLeaveCardProps {
  requests: TeamLeaveRequest[];
  /** Everything waiting, not just what is shown — it is what "See All" is offering. */
  totalPending: number;
  /**
   * How many to show before deferring to the full queue, and where that is.
   *
   * The dashboard passes both: it is a summary panel, and the point is that somebody signing
   * in sees a decision is waiting and can take it without navigating, not that they work
   * through thirty here. Employee Leaves passes neither, because it *is* the full queue and
   * a button offering to take the reader where they already are is noise.
   */
  limit?: number;
  seeAllHref?: string;
  className?: string;
  /** Requests in a team conflict group, flagged so HR looks before approving. */
  conflictIds?: ReadonlySet<string>;
}

/**
 * Leave waiting on a decision, with the decision attached.
 *
 * Not in the design, and added because the dashboard is the first thing HR opens: an
 * application that sits unseen until somebody thinks to visit Team Operations is an employee
 * waiting a day longer than they needed to.
 *
 * It holds both kinds of queue item, exactly as Team Operations does — a request awaiting
 * approval and an approved leave awaiting its cancellation. The buttons are named for what
 * they do rather than for the endpoint they hit, because "Approve" over a cancellation reads
 * as the opposite of its effect.
 *
 * Rendered only over a non-empty queue, which is the caller's job and why there is no empty
 * state here. A dashboard panel announcing that it has nothing to announce costs a screenful
 * above the fold every day to say what its own absence says for free; Team Operations keeps
 * its empty state, because somebody who navigates there has asked the question.
 */
export function PendingLeaveCard({
  className,
  conflictIds,
  limit,
  requests,
  seeAllHref,
  totalPending,
}: PendingLeaveCardProps): React.JSX.Element {
  const navigate = useNavigate();
  const toast = useToast();
  const review = useReviewLeaveRequest();
  const [rejecting, setRejecting] = useState<string | null>(null);

  const visible = limit === undefined ? requests : requests.slice(0, limit);
  const remaining = Math.max(0, totalPending - visible.length);

  function decide(id: string, decision: 'approve' | 'reject', comment?: string): void {
    // Captured before the mutation: a successful decision removes the row from the queue, so
    // by the time the callback runs there is nothing left to read the name from.
    const row = requests.find((request) => request.id === id);
    const name = row?.employee.name ?? 'the employee';
    const cancellation = row?.isCancellation ?? false;

    review.mutate(
      { cancellation, decision, id, ...(comment === undefined ? {} : { comment }) },
      {
        onError: (error) => {
          toast.error('That decision was not recorded', {
            description:
              error instanceof ApiError
                ? error.code === 'TEAM_CAPACITY_REACHED'
                  ? `${error.message} Open the request from Team Conflicts to authorise an exception.`
                  : error.message
                : 'Could not record that decision.',
          });
        },
        onSettled: () => {
          setRejecting(null);
        },
        onSuccess: () => {
          toast.success(
            cancellation
              ? decision === 'approve'
                ? 'Leave cancelled'
                : 'Cancellation declined'
              : decision === 'approve'
                ? 'Leave approved'
                : 'Leave declined',
            {
              description: cancellation
                ? decision === 'approve'
                  ? `${name} has been notified and the days are back on their balance.`
                  : `${name} has been notified that the leave still stands.`
                : decision === 'approve'
                  ? `${name} has been notified and the days are deducted once from ${row?.chargedLeaveTypeName ?? 'their balance'}.`
                  : `${name} has been notified, with the reason you gave.`,
            },
          );
        },
      },
    );
  }

  return (
    <Card className={cn('flex flex-col overflow-hidden', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3 p-5">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-2.5 font-display text-xl leading-tight font-semibold tracking-tight text-ink-900 sm:text-2xl">
            Leave Applications
            <span className="rounded-full bg-warning-50 px-2.5 py-1 text-xs font-bold text-warning-600 tabular-nums ring-1 ring-warning-500/25">
              {`${String(totalPending)} waiting`}
            </span>
          </h2>
          <p className="mt-1 text-sm text-ink-500">Waiting on your decision, emergencies first.</p>
        </div>

        {/* Offered whenever there is a queue at all, not only when it overflows: the full
            screen carries filters and history this panel deliberately does not. */}
        {seeAllHref ? (
          <button
            type="button"
            onClick={() => void navigate(seeAllHref)}
            className="shrink-0 rounded-lg border border-line-200 bg-white px-2.5 py-1.5 text-sm font-medium text-ink-500 shadow-card transition-all duration-200 ease-out hover:border-brand-200 hover:text-brand-600"
          >
            {remaining > 0 ? `See All (${String(remaining)} more)` : 'See All'}
          </button>
        ) : null}
      </div>

      <ul className="flex flex-col gap-3 px-5 pb-5">
        {visible.map((request) => (
          <li
            key={request.id}
            className="flex flex-col gap-4 rounded-xl border border-line-200 p-4 transition-colors duration-200 hover:border-brand-200 lg:flex-row lg:items-center lg:justify-between"
          >
            <div className="flex min-w-0 items-start gap-3">
              <button
                type="button"
                // The person, not the request: this opens their record. The decision itself
                // is taken with the buttons beside it.
                onClick={() => void navigate(`/workforce/${request.employee.id}`)}
                className="shrink-0 rounded-full"
                aria-label={`Open ${request.employee.name}'s record`}
              >
                <Avatar name={request.employee.name} src={request.employee.avatarUrl} size={40} />
              </button>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="truncate text-sm font-bold text-ink-800">
                    {request.employee.name}
                  </span>
                  <Badge tone={request.isCancellation ? 'warning' : 'brand'}>
                    {request.isCancellation ? 'Wants to cancel' : request.label}
                  </Badge>
                  {conflictIds?.has(request.id) ? (
                    <Badge tone="danger">{`Team conflict${request.teamName ? ` · ${request.teamName}` : ''}`}</Badge>
                  ) : null}
                  {request.policyVerdict === 'OUT_OF_POLICY' && !request.isCancellation ? (
                    <Badge tone="warning">Late request · −10</Badge>
                  ) : null}
                </div>

                <p className="mt-0.5 text-xs text-ink-400">
                  {request.employee.title || 'Employee'}
                </p>

                <p className="mt-1.5 text-sm text-ink-700">
                  <span className="font-semibold">{describeDuration(request)}</span>
                  <span className="text-ink-400">
                    {` · ${formatShortDate(request.startDate)} – ${formatShortDate(request.endDate)}`}
                  </span>
                  {request.isCancellation ? null : (
                    <span className="text-ink-400">{` · from ${request.chargedLeaveTypeName}`}</span>
                  )}
                </p>

                {/*
                    For a cancellation the reason that matters is why they want it undone; the
                    original reason for the leave is no longer the question being asked.
                  */}
                <p className="mt-1 line-clamp-2 text-sm text-ink-500">
                  {request.isCancellation
                    ? (request.cancellationReason ?? 'No reason given.')
                    : request.reason}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2 lg:flex-nowrap">
              <Button
                variant="secondary"
                size="sm"
                className="min-w-[104px] flex-1 rounded-lg lg:flex-none"
                disabled={review.isPending}
                onClick={() => setRejecting(request.id)}
              >
                {request.isCancellation ? 'Keep leave' : 'Decline'}
              </Button>
              <Button
                size="sm"
                className="min-w-[104px] flex-1 rounded-lg lg:flex-none"
                disabled={review.isPending}
                onClick={() => decide(request.id, 'approve')}
              >
                {request.isCancellation ? 'Cancel leave' : 'Approve'}
              </Button>
            </div>
          </li>
        ))}
      </ul>

      {/* The API requires a reason on rejection, so the dialog collects one first. */}
      <RejectLeaveDialog
        open={rejecting !== null}
        mode={
          requests.find((request) => request.id === rejecting)?.isCancellation
            ? 'cancellation'
            : 'request'
        }
        onClose={() => setRejecting(null)}
        onConfirm={(comment) => {
          if (rejecting) {
            decide(rejecting, 'reject', comment);
          }
        }}
      />
    </Card>
  );
}
