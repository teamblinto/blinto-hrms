import type { NotificationCategory } from '@repo/types';

import { cn } from '@/lib/cn';

/**
 * Category glyphs, drawn inline rather than imported from `assets/icons`.
 *
 * The imported SVGs are rendered through `<img>`, which cannot be recoloured — and colour
 * is the whole point here: a leave notice and a clock-in should be distinguishable before
 * either title is read. Inline paths inherit `currentColor`, so one component covers all
 * five categories and each takes its tone from the surrounding chip.
 *
 * Deliberately simple 24px line glyphs on a 1.75 stroke: at the 16px they render at,
 * anything more detailed turns to mud.
 */
const PATHS: Record<NotificationCategory, React.JSX.Element> = {
  // Calendar with a tick — a request that is answered, approved, or declined.
  LEAVE: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M8 3v4M16 3v4M3 10h18" />
      <path d="m9 15 2 2 4-4" />
    </>
  ),
  // Megaphone — a broadcast.
  ANNOUNCEMENT: (
    <>
      <path d="M4 10v4a1 1 0 0 0 1 1h2l4 4V5L7 9H5a1 1 0 0 0-1 1Z" />
      <path d="M15 8.5a4 4 0 0 1 0 7" />
      <path d="M18 6a7 7 0 0 1 0 12" />
    </>
  ),
  // Plain calendar — an event or a holiday.
  CALENDAR: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M8 3v4M16 3v4M3 10h18" />
      <circle cx="8.5" cy="14.5" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  // Clock — a clock-in or clock-out.
  ATTENDANCE: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  // Two people — somebody joined, or is waiting to.
  WORKFORCE: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M3 20a6 6 0 0 1 12 0" />
      <path d="M16 5.5a3.5 3.5 0 0 1 0 6.5" />
      <path d="M18 20a6 6 0 0 0-2.5-4.9" />
    </>
  ),
};

/**
 * Tint per category.
 *
 * Chosen so the two high-volume categories are the quietest: attendance fires for every
 * person every day, so it gets neutral grey, while leave — the one that usually needs a
 * decision — gets the brand colour. Colour here ranks importance, not just kind.
 */
const TONES: Record<NotificationCategory, string> = {
  ANNOUNCEMENT: 'bg-warning-50 text-warning-600',
  ATTENDANCE: 'bg-surface-subtle text-ink-500',
  CALENDAR: 'bg-success-50 text-success-500',
  LEAVE: 'bg-brand-50 text-brand-600',
  WORKFORCE: 'bg-brand-50 text-brand-700',
};

export interface CategoryIconProps {
  category: NotificationCategory;
  className?: string;
}

/** The tinted disc that opens a notification row. */
export function CategoryIcon({ category, className }: CategoryIconProps): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-9 shrink-0 items-center justify-center rounded-xl',
        TONES[category],
        className,
      )}
    >
      <svg
        viewBox="0 0 24 24"
        width={16}
        height={16}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {PATHS[category]}
      </svg>
    </span>
  );
}
