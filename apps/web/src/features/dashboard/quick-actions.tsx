import { useNavigate } from 'react-router-dom';

import navAnnouncements from '@/assets/icons/nav-announcements.svg';
import navCalendar from '@/assets/icons/nav-calendar.svg';
import navLeaves from '@/assets/icons/nav-leaves.svg';
import navPolls from '@/assets/icons/nav-polls.svg';
import navTeamOperations from '@/assets/icons/nav-team-operations.svg';
import navWorkforce from '@/assets/icons/nav-workforce.svg';
import { isManager, ROUTES } from '@/app/navigation';
import { Icon } from '@/components/ui/icon';
import type { Role } from '@/data/types';
import { cn } from '@/lib/cn';

interface QuickAction {
  label: string;
  icon: string;
  /** Tailwind background for the round icon chip. */
  chipClassName: string;
  to: string;
  /** The primary action, drawn with a brand border. Exactly one is marked. */
  primary?: boolean;
}

/**
 * Four shortcuts, and every one of them goes somewhere that exists.
 *
 * The design's fourth tile is "View Payslip", which is the one thing here with nowhere to
 * lead: payroll runs entirely on fixtures and its route was deliberately removed, so the
 * tile would 404. Rather than ship a dead shortcut it is replaced per role — Workforce for
 * the people who manage it, Polls for everybody else — and "Attendance" points at Team
 * Operations, which is where the late report and the attendance export actually live.
 *
 * Role-aware for the same reason: an employee has no Team Operations to shortcut to, and a
 * tile that bounces them back to the dashboard is worse than a different tile.
 */
function actionsFor(role: Role): QuickAction[] {
  const applyLeave: QuickAction = {
    chipClassName: 'bg-brand-500',
    icon: navLeaves,
    label: 'Apply Leave',
    primary: true,
    to: ROUTES.leaves,
  };
  const calendar: QuickAction = {
    chipClassName: 'bg-warning-600',
    icon: navCalendar,
    label: 'Calendar',
    to: ROUTES.calendar,
  };

  if (isManager(role)) {
    return [
      applyLeave,
      {
        chipClassName: 'bg-success-600',
        icon: navTeamOperations,
        label: 'Attendance',
        to: ROUTES.teamOperations,
      },
      calendar,
      {
        chipClassName: 'bg-accent-500',
        icon: navWorkforce,
        label: 'Workforce',
        to: ROUTES.workforce,
      },
    ];
  }

  return [
    applyLeave,
    {
      chipClassName: 'bg-success-600',
      icon: navAnnouncements,
      label: 'Announcements',
      to: ROUTES.announcements,
    },
    calendar,
    { chipClassName: 'bg-accent-500', icon: navPolls, label: 'Polls', to: ROUTES.polls },
  ];
}

export interface QuickActionsProps {
  role: Role;
  className?: string;
}

export function QuickActions({ className, role }: QuickActionsProps): React.JSX.Element {
  const navigate = useNavigate();

  return (
    <section
      className={cn(
        'flex flex-col gap-3 rounded-2xl border border-line-200 bg-surface-subtle p-4',
        className,
      )}
      aria-labelledby="quick-actions-heading"
    >
      <h2 id="quick-actions-heading" className="text-lg font-medium text-ink-900">
        Quick Actions
      </h2>

      {/*
        Two up on a phone, four across from `lg`. A single column would push the panel below
        it most of a screen down, and four tiles at 360px would each be narrower than their
        own label.
      */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {actionsFor(role).map((action) => (
          <button
            key={action.label}
            type="button"
            onClick={() => void navigate(action.to)}
            className={cn(
              'group flex items-center gap-2 rounded-xl border bg-white px-2.5 py-3 text-left shadow-card sm:gap-2.5 sm:pr-3 sm:pl-4',
              'transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-card-hover',
              action.primary ? 'border-brand-500' : 'border-line-200 hover:border-brand-200',
            )}
          >
            <span
              className={cn(
                'flex size-7 shrink-0 items-center justify-center rounded-full',
                action.chipClassName,
              )}
            >
              {/*
                The nav glyphs again, turned white for a coloured chip. `brightness-0` flattens
                the exported `#45474C` to black and `invert` takes it to white, which keeps one
                asset per icon instead of a second export per background.
              */}
              <Icon src={action.icon} size={16} className="brightness-0 invert" />
            </span>
            {/*
              A point smaller on a phone. Two tiles share 390px there, and "Announcements" is
              a single long word that cannot wrap -- so at 14px it truncated to "Announce…",
              which is the one thing a shortcut must not do to its own name.
            */}
            <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink-900 sm:text-sm">
              {action.label}
            </span>
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              width={20}
              height={20}
              fill="none"
              stroke="currentColor"
              strokeWidth={1.6}
              strokeLinecap="round"
              strokeLinejoin="round"
              // Dropped on a phone, where two tiles share 390px and the 20px it costs is the
              // difference between "Attendance" and "Attend…". It says nothing the tile does
              // not already say by being a button.
              className="hidden shrink-0 text-ink-400 transition-transform duration-200 ease-out group-hover:translate-x-0.5 sm:block"
            >
              <path d="m7.5 4.5 5.5 5.5-5.5 5.5" />
            </svg>
          </button>
        ))}
      </div>
    </section>
  );
}
