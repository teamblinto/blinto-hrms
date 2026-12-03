import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

/** `.head`: the page title row, with an optional sub-title and right-hand actions. */
export function PageHead({
  title,
  sub,
  right,
  rightClassName,
}: {
  title: ReactNode;
  sub?: ReactNode;
  right?: ReactNode;
  /** Extra classes for the right slot, e.g. `ponly` (leave.js:72). */
  rightClassName?: string;
}): React.JSX.Element {
  return (
    <div className="head">
      {sub ? (
        <div>
          <h1>{title}</h1>
          <p>{sub}</p>
        </div>
      ) : (
        <h1>{title}</h1>
      )}
      {right ? <div className={cn('right', rightClassName)}>{right}</div> : null}
    </div>
  );
}
