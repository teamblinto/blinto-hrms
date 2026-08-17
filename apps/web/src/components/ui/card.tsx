import type { HTMLAttributes, ReactNode } from 'react';

import { cn } from '@/lib/cn';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export function Card({ children, className, ...rest }: CardProps): React.JSX.Element {
  return (
    <div
      className={cn('min-w-0 rounded-xl border border-line-400 bg-white shadow-card', className)}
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
            'font-semibold text-ink-800',
            size === 'lg' ? 'text-3xl leading-tight' : 'text-[22px] leading-[1.4]',
          )}
        >
          {title}
        </h2>
        {description ? <p className="mt-1 text-sm text-ink-400">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
