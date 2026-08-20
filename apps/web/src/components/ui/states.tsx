import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

/**
 * The three things a screen can be showing besides its content: waiting, broken, or empty.
 *
 * Gathered here because the pages were each improvising — one rendered a grey sentence
 * while loading, another a red one on failure — and an interface that improvises these
 * states looks unfinished precisely at the moments a user is already unsure whether it is
 * working.
 */

export interface SkeletonProps {
  className?: string;
}

/** One shimmering placeholder block. Sized by the caller, because shape is context. */
export function Skeleton({ className }: SkeletonProps): React.JSX.Element {
  return <span className={cn('block animate-pulse rounded-lg bg-surface-subtle', className)} />;
}

export interface LoadingStateProps {
  /** Roughly how many card-shaped blocks to stand in for. */
  cards?: number;
  className?: string;
}

/**
 * Placeholder cards while a page's first request is in flight.
 *
 * Shaped like the layout that replaces them rather than a spinner, so the page does not
 * visibly jump when the data lands — the eye has already settled where the content will be.
 * Announced politely to assistive technology, since the visual cue carries no text.
 */
export function LoadingState({ cards = 2, className }: LoadingStateProps): React.JSX.Element {
  return (
    <div
      role="status"
      aria-label="Loading"
      className={cn('grid gap-8 xl:grid-cols-2', className)}
    >
      {Array.from({ length: cards }, (_, index) => (
        <div
          key={index}
          className="rounded-2xl border border-line-300 bg-white p-6 shadow-card"
        >
          <Skeleton className="h-4 w-2/5" />
          <Skeleton className="mt-4 h-10 w-3/5" />
          <div className="mt-6 space-y-3">
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-5/6" />
            <Skeleton className="h-3 w-4/6" />
          </div>
        </div>
      ))}
    </div>
  );
}

export interface ErrorStateProps {
  title?: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}

/**
 * A failed load.
 *
 * Deliberately not red-on-white text: a whole screen failing is not the same event as a
 * form field being wrong, and styling them alike trains people to ignore both. This states
 * what happened and what to do, inside the same card shape the content would have used.
 */
export function ErrorState({
  action,
  className,
  description = 'Something went wrong on our side. Refreshing usually fixes it.',
  title = 'Could not load this page',
}: ErrorStateProps): React.JSX.Element {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center gap-3 rounded-2xl border border-line-300 bg-white px-6 py-14 text-center shadow-card',
        className,
      )}
    >
      <span className="flex size-12 items-center justify-center rounded-2xl bg-danger-50 text-danger-700">
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          width={22}
          height={22}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.7}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M10.3 3.9 2.4 17.5A1.8 1.8 0 0 0 4 20.2h16a1.8 1.8 0 0 0 1.6-2.7L13.7 3.9a1.8 1.8 0 0 0-3.4 0Z" />
          <path d="M12 9v4M12 17h.01" />
        </svg>
      </span>
      <p className="font-display text-lg font-bold tracking-tight text-ink-900">{title}</p>
      <p className="max-w-sm text-sm leading-relaxed text-ink-500">{description}</p>
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export interface EmptyStateProps {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}

/**
 * Nothing here yet — and that being normal, not an error.
 *
 * Kept visually quieter than {@link ErrorState} on purpose: an empty leave history on a new
 * account is the expected state, and dressing it in warning colours would make a working
 * system look faulty on its first day.
 */
export function EmptyState({
  action,
  className,
  description,
  title,
}: EmptyStateProps): React.JSX.Element {
  return (
    <div className={cn('flex flex-col items-center gap-3 px-6 py-14 text-center', className)}>
      <span className="flex size-12 items-center justify-center rounded-2xl bg-surface-subtle text-ink-400">
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          width={22}
          height={22}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5Z" />
          <path d="M4 7.5 12 12l8-4.5M12 12v9" />
        </svg>
      </span>
      <p className="font-display text-base font-bold tracking-tight text-ink-800">{title}</p>
      {description ? (
        <p className="max-w-sm text-sm leading-relaxed text-ink-400">{description}</p>
      ) : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
