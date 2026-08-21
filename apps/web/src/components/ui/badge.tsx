import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

export type BadgeTone = 'success' | 'warning' | 'danger' | 'neutral' | 'brand';

/*
 * Each tone is a tint plus a hairline ring in the same hue.
 *
 * The ring is what stops a pale pill from dissolving into a white card -- `success-50` on
 * white is barely a shape on its own -- while keeping the fill light enough that a column
 * of statuses does not turn into a column of colour blocks.
 */
const TONES: Record<BadgeTone, string> = {
  brand: 'bg-brand-50 text-brand-650 ring-1 ring-brand-100',
  danger: 'bg-danger-50 text-danger-700 ring-1 ring-danger-500/20',
  neutral: 'bg-surface-subtle text-ink-600 ring-1 ring-line-300',
  success: 'bg-success-50 text-success-500 ring-1 ring-success-500/20',
  warning: 'bg-warning-50 text-warning-500 ring-1 ring-warning-500/25',
};

export interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

/** Pill badge — `Approved` / `Pending` / `Rejected` in the request tables. */
export function Badge({ children, className, tone = 'neutral' }: BadgeProps): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex items-center justify-center rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap',
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

const TAG_TONES: Record<BadgeTone, string> = {
  brand: 'bg-brand-50 text-brand-650 ring-1 ring-brand-100',
  danger: 'bg-danger-50 text-danger-700 ring-1 ring-danger-500/20',
  neutral: 'bg-surface-subtle text-ink-600 ring-1 ring-line-300',
  success: 'bg-success-50 text-success-600 ring-1 ring-success-500/20',
  warning: 'bg-warning-100 text-warning-900 ring-1 ring-warning-600/20',
};

export interface TagProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

/** Compact uppercase tag — `CLOCKED IN` / `ON LEAVE` in the workforce list. */
export function Tag({ children, className, tone = 'neutral' }: TagProps): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md px-2 py-0.5 text-[10px] leading-[15px] font-bold tracking-wide uppercase',
        TAG_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export interface DotLegendProps {
  color: string;
  children: ReactNode;
  className?: string;
}

/** Coloured dot + label, used by the calendar legend and presence counters. */
export function DotLegend({ children, className, color }: DotLegendProps): React.JSX.Element {
  return (
    <span className={cn('inline-flex items-center gap-2 text-sm whitespace-nowrap', className)}>
      <span
        aria-hidden="true"
        className="size-2.5 shrink-0 rounded-full"
        style={{ backgroundColor: color }}
      />
      {children}
    </span>
  );
}
