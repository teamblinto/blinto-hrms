import type { TodayMember, TodayState } from '@repo/types';

import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/cn';
import { formatInstantTime } from '@/lib/format';

import { membersFor, type TodayFilter } from './today-grouping';

const LABELS: Record<TodayState, { label: string; tone: 'success' | 'warning' | 'neutral' }> = {
  LEFT: { label: 'Clocked out', tone: 'neutral' },
  NOT_CHECKED_IN: { label: 'Not checked in', tone: 'warning' },
  NOT_EXPECTED: { label: 'Not rostered', tone: 'neutral' },
  ON_LEAVE: { label: 'On leave', tone: 'warning' },
  STILL_IN: { label: 'Working', tone: 'success' },
};

const HEADINGS: Record<Exclude<TodayFilter, null>, string> = {
  LATE: 'Arrived late',
  NOT_CHECKED_IN: 'Not checked in',
  ON_LEAVE: 'On leave',
  PRESENT: 'Present today',
};

export interface TeamTodayCardProps {
  members: TodayMember[];
  filter: TodayFilter;
  onClearFilter: () => void;
  className?: string;
}

/**
 * Who is where today — the list the four figures are counted from.
 *
 * The same array the cards count, filtered rather than re-fetched, so a card saying twelve
 * and a list of eleven is not a state this page can reach. Each row carries what its own
 * state needs and nothing else: an arrival time for somebody present, the leave type for
 * somebody away, a name alone for somebody who has not come in, since there is nothing else
 * to say about them yet.
 */
export function TeamTodayCard({
  className,
  filter,
  members,
  onClearFilter,
}: TeamTodayCardProps): React.JSX.Element {
  const shown = membersFor(members, filter);

  return (
    <Card className={cn('flex flex-col overflow-hidden', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3 p-5 pb-3">
        <div className="min-w-0">
          <h2 className="font-display text-xl leading-tight font-semibold tracking-tight text-ink-900">
            Team Today
          </h2>
          <p className="mt-1 text-sm text-ink-500">
            {filter === null
              ? 'Everybody, with where they stand right now.'
              : `${HEADINGS[filter]} — ${String(shown.length)} ${shown.length === 1 ? 'person' : 'people'}.`}
          </p>
        </div>

        {filter === null ? null : (
          <button
            type="button"
            onClick={onClearFilter}
            className="shrink-0 rounded-lg border border-line-200 bg-white px-2.5 py-1.5 text-sm font-medium text-ink-500 shadow-card transition-all duration-200 ease-out hover:border-brand-200 hover:text-brand-600"
          >
            Show everybody
          </button>
        )}
      </div>

      {shown.length === 0 ? (
        <p className="px-5 pb-8 text-center text-sm text-ink-400">Nobody in this group today.</p>
      ) : (
        <ul className="flex max-h-96 flex-col gap-1 overflow-y-auto px-3 pb-4">
          {shown.map((member) => (
            <li
              key={member.employee.id}
              className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-ink-50"
            >
              <Avatar
                name={member.employee.fullName}
                src={member.employee.avatarUrl ?? undefined}
                size={36}
              />

              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-ink-800">
                  {member.employee.fullName}
                </span>
                <span className="block truncate text-xs text-ink-400">{detailFor(member)}</span>
              </span>

              <span className="flex shrink-0 items-center gap-1.5">
                {/*
                  Late sits beside the state rather than replacing it: somebody can be late
                  and still working, and collapsing the two would lose whichever the reader
                  happened to need.
                */}
                {member.late ? <Badge tone="danger">Late</Badge> : null}
                <Badge tone={LABELS[member.state].tone}>{LABELS[member.state].label}</Badge>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** The one line under a name: whatever their state actually has to say. */
function detailFor(member: TodayMember): string {
  if (member.state === 'ON_LEAVE') {
    return member.leaveTypeName ?? 'On approved leave';
  }

  if (member.firstClockInAt) {
    const arrived = `In ${formatInstantTime(member.firstClockInAt)}`;
    const lateness = member.minutesLate === null ? '' : ` · ${String(member.minutesLate)}m late`;
    const out = member.lastClockOutAt ? ` · out ${formatInstantTime(member.lastClockOutAt)}` : '';

    return `${arrived}${lateness}${out}`;
  }

  if (member.state === 'NOT_EXPECTED') {
    return 'Not rostered today';
  }

  return member.shiftStartTime ? `Due at ${member.shiftStartTime.slice(0, 5)}` : 'No shift set';
}
