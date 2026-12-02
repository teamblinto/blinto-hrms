import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

/** `card(title, body, right, cls)` (ui.js:111). */
export function Card({
  title,
  right,
  className,
  children,
}: {
  title: ReactNode;
  right?: ReactNode;
  className?: string;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <section className={cn('card', className)}>
      <header>
        <h2>{title}</h2>
        {right ? <div className="right">{right}</div> : null}
      </header>
      {children}
    </section>
  );
}
