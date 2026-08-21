import type { HTMLAttributes, ReactNode } from 'react';

import { cn } from '@/lib/cn';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  /**
   * Lifts on hover and takes a pointer cursor. For a card that is itself a target -- a tile
   * you click, a row you open -- and deliberately off by default: a page of cards that all
   * rise under the pointer looks restless, and the movement stops meaning "this does
   * something".
   */
  interactive?: boolean;
}

/**
 * The surface everything sits on.
 *
 * A lighter border than the rest of the interface (`line-300` rather than `line-400`), on
 * purpose: once a card carries a shadow, the border is only there to keep the edge crisp
 * where a white card meets white page, and a heavier line on top of a shadow reads as two
 * competing edges.
 */
export function Card({
  children,
  className,
  interactive = false,
  ...rest
}: CardProps): React.JSX.Element {
  return (
    <div
      className={cn(
        'min-w-0 rounded-2xl border border-line-300 bg-white shadow-card',
        interactive &&
          'cursor-pointer transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-card-hover',
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export interface CardHeaderProps {
  title: ReactNode;
  action?: ReactNode;
  description?: ReactNode;
  className?: string;
  /** `lg` matches the oversized panel titles ("Today's Status"). */
  size?: 'md' | 'lg';
}

export function CardHeader({
  action,
  className,
  description,
  size = 'md',
  title,
}: CardHeaderProps): React.JSX.Element {
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        <h2
          className={cn(
            // `tracking-tight` on the display face only: Plus Jakarta Sans sets loose at
            // large sizes, and a heading that reads as one word is what makes a panel
            // header look designed rather than defaulted.
            'font-display font-bold tracking-tight text-ink-900',
            size === 'lg' ? 'text-3xl leading-tight' : 'text-[22px] leading-[1.4]',
          )}
        >
          {title}
        </h2>
        {description ? (
          <p className="mt-1 text-sm leading-relaxed text-ink-400">{description}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
