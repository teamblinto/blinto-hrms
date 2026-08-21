import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

export interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** Buttons for the page as a whole — export, create, broadcast. */
  actions?: ReactNode;
  className?: string;
}

/**
 * The title block every screen opens with.
 *
 * It exists because the pages disagreed: one title was `text-4xl`, the next `text-3xl`, the
 * next `text-2xl`, and moving between them made the application feel like several
 * applications. Size is the loudest signal in a layout, so the page title has to be the
 * same size on every page or it stops meaning "page title".
 *
 * `text-3xl` is the settled scale — large enough to head a screen, small enough that it
 * does not compete with the metric tiles usually sitting directly beneath it.
 */
export function PageHeader({
  actions,
  className,
  description,
  title,
}: PageHeaderProps): React.JSX.Element {
  return (
    // Stacked on a phone, side by side from `sm`. Wrapping alone put the buttons on their own
    // line but kept them right-aligned under a left-aligned title, which reads as a mistake.
    <div
      className={cn(
        'flex flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:gap-4',
        className,
      )}
    >
      <div className="min-w-0">
        <h1 className="font-display text-2xl leading-tight font-bold tracking-tight text-ink-900 sm:text-3xl">
          {title}
        </h1>
        {description ? (
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-500 sm:text-base">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        // `[&>*]:flex-1` on a phone: two buttons share the width evenly instead of one
        // stretching and the other shrinking to its text.
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:gap-3 [&>*]:flex-1 sm:[&>*]:flex-none">
          {actions}
        </div>
      ) : null}
    </div>
  );
}

export interface SectionHeadingProps {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}

/**
 * A heading for a block inside a page — "Request History", "Leave Requests".
 *
 * One step down from {@link PageHeader} and no further: two heading sizes are enough to
 * establish a hierarchy, and a third only gives future screens something else to disagree
 * about.
 */
export function SectionHeading({
  action,
  className,
  description,
  title,
}: SectionHeadingProps): React.JSX.Element {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-3 sm:gap-4', className)}>
      <div className="min-w-0">
        <h2 className="font-display text-lg leading-tight font-bold tracking-tight text-ink-900 sm:text-xl">
          {title}
        </h2>
        {description ? <p className="mt-1 text-sm text-ink-400">{description}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}
