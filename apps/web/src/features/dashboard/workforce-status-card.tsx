import usersIcon from '@/assets/icons/users.svg';
import { Avatar } from '@/components/ui/avatar';
import { DotLegend, Tag } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import type { WorkforceMember } from '@/data/types';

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

        <ul>
          {members.map((member) => (
            <li
              key={member.id}
              className="flex items-center justify-between gap-4 border-b border-line-300 py-3 last:border-b-0"
            >
              <div className="flex min-w-0 items-center gap-3">
                <Avatar name={member.name} src={member.avatarUrl} size={40} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-ink-800">{member.name}</p>
                  <p className="truncate text-xs text-ink-400">{member.title}</p>
                </div>
              </div>

              <div className="flex shrink-0 flex-col items-end gap-1">
                <Tag tone={member.state === 'clocked-in' ? 'success' : 'neutral'}>
                  {member.state === 'clocked-in' ? 'Clocked in' : 'On leave'}
                </Tag>
                <span className="text-xs text-ink-600">{member.detail}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
