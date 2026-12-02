import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { cn } from '@/lib/cn';

import { Icon } from './icons';

/** `.crumb` (leave.js:72, 111; people.js:34): links back, then the current page. */
export function Breadcrumb({
  items,
  current,
  className,
}: {
  items: readonly { label: ReactNode; to: string }[];
  current: ReactNode;
  /** `ponly` for the phone-only crumb of the apply screen. */
  className?: string;
}): React.JSX.Element {
  return (
    <nav className={cn('crumb', className)} aria-label="Breadcrumb">
      {items.map((item) => (
        <Fragment key={item.to}>
          <Link to={item.to}>{item.label}</Link>
          <Icon name="chevright" size={14} />
        </Fragment>
      ))}
      <b>{current}</b>
    </nav>
  );
}
