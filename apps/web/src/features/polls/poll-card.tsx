import type { Poll } from '@repo/types';
import { useState } from 'react';

import pencilIcon from '@/assets/icons/pencil.svg';
import trashIcon from '@/assets/icons/trash.svg';
import { Button, IconButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EnumBadge } from '@/components/ui/enum-badge';
import { Icon } from '@/components/ui/icon';
import { ProgressBar } from '@/components/ui/progress-bar';
import { useToast } from '@/components/ui/toast-context';
import { useArchivePoll, useCastVote, useClosePoll } from '@/data/queries';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatInstantDateTime, formatMediumDate } from '@/lib/format';

export interface PollCardProps {
  poll: Poll;
  /** Whether the reader may run this poll: close it, withdraw it, edit an unanswered one. */
  canManage: boolean;
  onEdit: (poll: Poll) => void;
}

/**
 * One poll: the question, who asked it, the answers, and the running percentages.
 *
 * The answers stay in the order the poll was written in, never sorted by popularity. A list
 * that reshuffled as votes arrived would put the leading answer under the reader's cursor,
 * and the poll would end up measuring its own display order.
 *
 * Percentages come from the server rather than being worked out here. They are computed by
 * largest remainder so they sum to exactly 100, which independent rounding in a client would
 * not -- and two clients doing their own arithmetic is how the same poll comes to show
 * different figures on two screens.
 */
export function PollCard({ canManage, onEdit, poll }: PollCardProps): React.JSX.Element {
  const cast = useCastVote();
  const close = useClosePoll();
  const archive = useArchivePoll();
  const toast = useToast();

  /*
   * A local override, not a copy of the answer.
   *
   * Cleared once a vote lands, so the radio falls back to `poll.myOptionId` -- the server's
   * account of what this person chose. Holding the selection in state on its own would leave
   * it stale the moment the board refetched.
   */
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = picked ?? poll.myOptionId;
  const unsaved = chosen !== null && chosen !== poll.myOptionId;

  async function submit(): Promise<void> {
    if (!chosen) {
      return;
    }

    try {
      await cast.mutateAsync({ pollId: poll.id, optionId: chosen });
      setPicked(null);
      toast.success('Vote recorded', {
        description: 'You can change it while the poll is open.',
      });
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not record your vote.';
      toast.error('Not recorded', { description: message });
    }
  }

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <h2 className="font-display text-lg leading-snug font-bold tracking-tight text-ink-900">
            {poll.question}
          </h2>
          {/*
            Who asked, on the poll itself rather than in an audit log. A question about the
            office move reads differently depending on whether HR or a colleague is asking,
            and a poll with no visible author invites people to guess.
          */}
          <p className="mt-1.5 text-sm text-ink-500">
            Asked by{' '}
            <span className="font-semibold text-ink-700">
              {poll.createdBy?.fullName ?? 'a former colleague'}
            </span>{' '}
            · {formatMediumDate(poll.createdAt)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <EnumBadge value={poll.status} dot />
          {canManage ? (
            <>
              {/* Only while nothing has been answered: rewording a chosen answer would
                  change what somebody's vote meant. */}
              {poll.editable ? (
                <IconButton label={`Edit ${poll.question}`} onClick={() => onEdit(poll)}>
                  <Icon src={pencilIcon} size={16} />
                </IconButton>
              ) : null}
              <IconButton
                label={`Withdraw ${poll.question}`}
                disabled={archive.isPending}
                onClick={() => {
                  archive.mutate(poll.id);
                }}
              >
                <Icon src={trashIcon} size={16} />
              </IconButton>
            </>
          ) : null}
        </div>
      </div>

      {poll.description ? (
        <p className="mt-3 text-sm leading-relaxed whitespace-pre-line text-ink-600">
          {poll.description}
        </p>
      ) : null}

      <fieldset className="mt-5 flex flex-col gap-3" disabled={!poll.canVote || cast.isPending}>
        <legend className="sr-only">{poll.question}</legend>

        {poll.options.map((option) => {
          const mine = option.id === poll.myOptionId;
          const selected = option.id === chosen;

          return (
            <div
              key={option.id}
              className={cn(
                'flex min-w-0 flex-col gap-2 rounded-xl border p-3 transition-colors',
                selected ? 'border-brand-200 bg-brand-50/60' : 'border-line-300 bg-white',
              )}
            >
              <div className="flex min-w-0 items-center gap-3">
                {/*
                  The label wraps the radio and the answer alone, not the figures beside it:
                  everything inside a label becomes part of the control's spoken name, and
                  "The 12th, your answer, 67 per cent, two votes" is not what somebody
                  navigating by keyboard needs to hear before choosing.
                */}
                <label
                  className={cn(
                    'flex min-w-0 flex-1 items-center gap-3',
                    poll.canVote ? 'cursor-pointer' : 'cursor-default',
                  )}
                >
                  <input
                    type="radio"
                    name={`poll-${poll.id}`}
                    value={option.id}
                    checked={selected}
                    onChange={() => setPicked(option.id)}
                    className="size-4 shrink-0 accent-brand-500"
                  />
                  <span className="min-w-0 flex-1 text-sm font-medium break-words text-ink-800">
                    {option.label}
                    {mine ? (
                      <span className="ml-2 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700 ring-1 ring-brand-100">
                        Your answer
                      </span>
                    ) : null}
                  </span>
                </label>
                {/*
                  The percentage and the count together. The percentage alone is what people
                  quote, and it is also what flatters a small sample -- "100%" of two votes
                  is a fact worth seeing next to the two.
                */}
                <span className="shrink-0 text-sm font-semibold text-ink-700">
                  {option.share}%
                  <span className="ml-1.5 text-xs font-normal text-ink-400">({option.votes})</span>
                </span>
              </div>
              <ProgressBar
                value={option.share}
                max={100}
                accent="var(--color-brand-500)"
                label={`${option.label}: ${String(option.share)} per cent, ${String(option.votes)} vote(s)`}
              />
            </div>
          );
        })}
      </fieldset>

      <div className="mt-5 flex flex-col gap-3 border-t border-line-300 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-ink-500">
          {poll.totalVotes === 1 ? '1 vote' : `${String(poll.totalVotes)} votes`}
          {poll.status === 'OPEN' && poll.closesAt
            ? ` · closes ${formatInstantDateTime(poll.closesAt)}`
            : null}
          {poll.status === 'CLOSED' ? ' · voting closed' : null}
        </p>

        <div className="flex flex-wrap items-center gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">
          {canManage && poll.status === 'OPEN' ? (
            <Button
              variant="secondary"
              className="rounded-lg"
              disabled={close.isPending}
              onClick={() => {
                close.mutate(poll.id);
              }}
            >
              Close voting
            </Button>
          ) : null}

          {/*
            Shown only when there is something to submit. A permanently enabled "Vote" beside
            an answer already recorded invites the click that changes nothing and looks broken
            when it does nothing.
          */}
          {poll.canVote && unsaved ? (
            <Button className="rounded-lg" disabled={cast.isPending} onClick={() => void submit()}>
              {cast.isPending ? 'Saving…' : poll.myOptionId ? 'Change vote' : 'Vote'}
            </Button>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
