import workforceHeading from '@/assets/icons/workforce-heading.svg';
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
    <Card className={cn('flex flex-col overflow-hidden', className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-300 p-5">
        <h2 className="flex items-center gap-2 font-display text-xl font-bold tracking-tight text-ink-800 sm:text-[22px]">
          <Icon src={workforceHeading} size={24} className="h-3 w-6" />
          Workforce Status
        </h2>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-bold">
          <DotLegend color="var(--color-brand-650)" className="text-xs text-brand-650">
            {`${String(presentCount)} Present`}
          </DotLegend>
          <DotLegend color="var(--color-ink-400)" className="text-xs font-semibold text-ink-600">
            {`${String(onLeaveCount)} On Leave`}
          </DotLegend>
        </div>
      </div>

      {/*
        Bounded and scrollable rather than growing with the roster.

        The card sits in a row of two or three that all stretch to the tallest of them, so
        thirty employees would drag its neighbours down with it. A ceiling keeps the dashboard
        the shape it was designed as, and the people worth seeing are sorted to the top of the
        list anyway.

        A plain max-height rather than flex-1, deliberately. Filling the leftover space would
        look tidier when a neighbouring card is taller, but it makes the height depend on how
        the grid row resolves -- and a flex item with a zero basis and no minimum can collapse
        outright in a container whose own height came from its content. The cap alone always
        behaves the same way: grow to the content, stop, then scroll.
      */}
      <ul className="scrollbar-thin max-h-[22rem] flex-1 overflow-y-auto">
        {members.map((member) => {
          // Present is the thing this panel is for, so it is the only state drawn at full
          // strength. Everyone else recedes rather than disappears -- they are still on the
          // roster, they are just not the answer to "who is in".
          const present = member.state === 'clocked-in';
          const tag = PRESENCE_TAG[member.state];

          return (
            <li
              key={member.id}
              className="flex items-center justify-between gap-4 border-t border-line-300 p-4 first:border-t-0"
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
                      'truncate text-[13px] leading-4.5',
                      present ? 'font-bold text-ink-800' : 'font-medium text-ink-400',
                    )}
                  >
                    {member.name}
                  </p>
                  <p className={cn('truncate text-xs', present ? 'text-ink-600' : 'text-ink-300')}>
                    {member.title}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 flex-col items-end gap-1">
                <Tag tone={tag.tone}>{tag.label}</Tag>
                <span
                  className={cn('text-xs font-semibold', present ? 'text-ink-600' : 'text-ink-400')}
                >
                  {member.detail}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
