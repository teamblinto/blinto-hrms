import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import navAttendance from '@/assets/icons/nav-attendance.svg';
import navCalendar from '@/assets/icons/nav-calendar.svg';
import navLeaves from '@/assets/icons/nav-leaves.svg';
import navPolls from '@/assets/icons/nav-polls.svg';
import navWorkforce from '@/assets/icons/nav-workforce.svg';
import scoreChart from '@/assets/icons/score-chart.svg';
import { ROUTES } from '@/app/navigation';
import { Icon } from '@/components/ui/icon';
import type { CurrentUser } from '@/data/types';
import { AdjustClockInDialog } from '@/features/attendance/adjust-clock-in-dialog';
import { can } from '@/features/auth/permissions';
import { cn } from '@/lib/cn';

interface QuickAction {
  label: string;
  icon: string;
  /** Tailwind background for the round icon chip. */
  chipClassName: string;
  to: string;
  /** Opens a dialog in place instead of going to `to`. */
  dialog?: 'ADJUST_CLOCK_IN';
  /** The primary action, drawn with a brand border. Exactly one is marked. */
  primary?: boolean;
}

/**
 * Four shortcuts, and every one of them goes somewhere that exists.
 *
 * The first three are the design's: Apply Leave, Attendance, Calendar. Attendance opens the
 * person's own history, with its filters and export -- and for HR and administrators the
 * same page, which lets them pick whose.
 *
 * The design's fourth tile is "View Payslip", which is the one thing here with nowhere to
 * lead: payroll runs entirely on fixtures and its route was deliberately removed, so the
 * tile would 404. Rather than ship a dead shortcut it is replaced per person -- Workforce for
 * whoever may open the directory, Polls for everybody else.
 *
 * An administrator's dashboard adds two more, Attendance Scores and Leave Scores, in place of
 * the personal score cards that would otherwise have linked to those lists. Whoever may
 * correct attendance also gets Adjust Clock-in, which opens its dialog in place.
 */
function actionsFor(user: Pick<CurrentUser, 'permissions'>, withScores: boolean): QuickAction[] {
  const shared: QuickAction[] = [
    {
      chipClassName: 'bg-brand-500',
      icon: navLeaves,
      label: 'Apply Leave',
      primary: true,
      to: ROUTES.leaves,
    },
    {
      chipClassName: 'bg-success-600',
      icon: navAttendance,
      label: 'Attendance',
      to: ROUTES.attendance,
    },
    {
      chipClassName: 'bg-warning-600',
      icon: navCalendar,
      label: 'Calendar',
      to: ROUTES.calendar,
    },
  ];

  /*
   * Everybody's scores, for an administrator's dashboard: it shows no personal score cards,
   * so these tiles are the way into the two lists those cards used to link to. Each is
   * offered only to whoever may open the page behind it -- the same capability its route is
   * guarded by -- so a tile can never lead to a redirect.
   */
  const scores: QuickAction[] = withScores
    ? [
        ...(can(user, 'attendance:read:any')
          ? [
              {
                chipClassName: 'bg-brand-800',
                icon: scoreChart,
                label: 'Attendance Scores',
                to: ROUTES.attendanceScores,
              },
            ]
          : []),
        ...(can(user, 'leave:read:any')
          ? [
              {
                chipClassName: 'bg-ink-700',
                icon: scoreChart,
                label: 'Leave Scores',
                to: ROUTES.leaveScores,
              },
            ]
          : []),
      ]
    : [];

  /*
   * Setting somebody's clock-in, for whoever may correct attendance -- HR by default, and
   * anybody an administrator grants it to. A dialog rather than a page: it is three fields,
   * and the person doing it is usually in the middle of something else.
   */
  const corrections: QuickAction[] = can(user, 'attendance:correct')
    ? [
        {
          chipClassName: 'bg-brand-650',
          icon: navAttendance,
          label: 'Adjust Clock-in',
          to: ROUTES.dashboard,
          dialog: 'ADJUST_CLOCK_IN',
        },
      ]
    : [];

  return [
    ...shared,
    can(user, 'user:list')
      ? {
          chipClassName: 'bg-accent-500',
          icon: navWorkforce,
          label: 'Workforce',
          to: ROUTES.workforce,
        }
      : { chipClassName: 'bg-accent-500', icon: navPolls, label: 'Polls', to: ROUTES.polls },
    ...corrections,
    ...scores,
  ];
}

export interface QuickActionsProps {
  user: Pick<CurrentUser, 'permissions'>;
  /** Adds the Attendance Scores and Leave Scores tiles, for the administrator's dashboard. */
  withScores?: boolean;
  className?: string;
}

export function QuickActions({
  className,
  user,
  withScores = false,
}: QuickActionsProps): React.JSX.Element {
  const navigate = useNavigate();
  const actions = actionsFor(user, withScores);
  const [dialog, setDialog] = useState<QuickAction['dialog'] | null>(null);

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
      {/*
        More than four tiles (the administrator's six) are laid out three across from `md`,
        so they fill two even rows rather than four and a straggling two.
      */}
      <div
        className={cn(
          'grid grid-cols-2 gap-3',
          actions.length > 4 ? 'md:grid-cols-3' : 'lg:grid-cols-4',
        )}
      >
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            onClick={() => {
              if (action.dialog) {
                setDialog(action.dialog);
              } else {
                void navigate(action.to);
              }
            }}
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
              A point smaller on a phone. Two tiles share 390px there, and a label is a single
              word that cannot wrap -- so at 14px "Attendance" truncated to "Attend…", which is
              the one thing a shortcut must not do to its own name.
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

      {dialog === 'ADJUST_CLOCK_IN' ? (
        <AdjustClockInDialog onClose={() => setDialog(null)} />
      ) : null}
    </section>
  );
}
