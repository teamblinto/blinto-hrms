import usersIcon from '@/assets/icons/users.svg';
import { Avatar } from '@/components/ui/avatar';
import { DotLegend, Tag } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import type { AttendanceState, WorkforceMember } from '@/data/types';
import { cn } from '@/lib/cn';

/**
 * The tag beside each name, one per presence.
 *
 * Only the person who is actually in gets a colour. Everything else is the same quiet grey,
 * because the panel exists to pick the present out of the absent -- five tones would make
 * every row shout equally and answer nothing at a glance.
 */
const PRESENCE_TAG = {
  'clocked-in': { label: 'Clocked in', tone: 'success' },
  'clocked-out': { label: 'Clocked out', tone: 'neutral' },
  'on-leave': { label: 'On leave', tone: 'neutral' },
  'not-started': { label: 'Not in', tone: 'neutral' },
} as const satisfies Record<AttendanceState, { label: string; tone: 'success' | 'neutral' }>;

export interface WorkforceStatusCardProps {
  members: WorkforceMember[];
  presentCount: number;
  onLeaveCount: number;
  className?: string;
}

export function WorkforceStatusCard({
  className,
  members,
  onLeaveCount,
  presentCount,
}: WorkforceStatusCardProps): React.JSX.Element {
  return (
    <Card className={className}>
      <div className="flex h-full flex-col p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-300 pb-4">
          <h2 className="flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-ink-800 sm:text-2xl">
            <Icon src={usersIcon} size={20} className="h-3 w-5" />
            Workforce Status
          </h2>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold">
            <DotLegend color="var(--color-brand-500)" className="text-xs text-brand-500">
              {`${presentCount} Present`}
            </DotLegend>
            <DotLegend
              color={onLeaveCount > 0 ? 'var(--color-warning-600)' : 'var(--color-ink-400)'}
              className="text-xs text-ink-600"
            >
              {`${onLeaveCount} On Leave`}
            </DotLegend>
          </div>
        </div>

        {/*
          Bounded and scrollable rather than growing with the roster.

          The card sits in a two-up grid beside Late Today, and both stretch to the taller of
          them: thirty employees made this one several screens long and dragged its neighbour
          down with it. A ceiling keeps the dashboard the shape it was designed as, and the
          people worth seeing are sorted to the top of the list anyway.

          A plain max-height rather than flex-1, deliberately. Filling the leftover space
          would look tidier when the neighbouring card is taller, but it makes the height
          depend on how the grid row resolves -- and a flex item with a zero basis and no
          minimum can collapse outright in a container whose own height came from its
          content. The cap alone always behaves the same way: grow to the content, stop, then
          scroll. About five rows at 66px each.

          The negative margin and matching padding keep the scrollbar clear of the text
          rather than overlapping the tags on the right.

          Shorter on a phone, and that is the opposite of what it looks like it should be.
          The cards sit side by side from sm up, where the cap stops one stretching the other;
          below sm they stack, so a card's height is simply how far somebody has to scroll to
          reach the next one. Four cards at half a screen each is a long way down, so the list
          gives up a row rather than the page giving up its shape. Nothing is lost either way
          -- the list still scrolls, and the people who are actually in are sorted to the top
          of it.
        */}
        <ul className="scrollbar-thin -mr-2 max-h-64 overflow-y-auto pr-2 sm:max-h-80">
          {members.map((member) => {
            // Present is the thing this panel is for, so it is the only state drawn at full
            // strength. Everyone else recedes rather than disappears -- they are still on the
            // roster, they are just not the answer to "who is in".
            const present = member.state === 'clocked-in';
            const tag = PRESENCE_TAG[member.state];

            return (
              <li
                key={member.id}
                className="flex items-center justify-between gap-4 border-b border-line-300 py-3 last:border-b-0"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar
                    name={member.name}
                    src={member.avatarUrl}
                    size={40}
                    className={cn(!present && 'opacity-55')}
                  />
                  <div className="min-w-0">
                    <p
                      className={cn(
                        'truncate text-sm',
                        present ? 'font-bold text-ink-800' : 'font-medium text-ink-400',
                      )}
                    >
                      {member.name}
                    </p>
                    <p
                      className={cn('truncate text-xs', present ? 'text-ink-400' : 'text-ink-300')}
                    >
                      {member.title}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1">
                  <Tag tone={tag.tone}>{tag.label}</Tag>
                  <span className={cn('text-xs', present ? 'text-ink-600' : 'text-ink-400')}>
                    {member.detail}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}
