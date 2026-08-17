import { Fragment } from 'react';
import { Link } from 'react-router-dom';

import chevronRight from '@/assets/icons/chevron-right-small.svg';
import { cn } from '@/lib/cn';

import { Icon } from './icon';

export interface Crumb {
  label: string;
  to?: string;
}

export function Breadcrumbs({
  className,
  items,
}: {
  className?: string;
  items: Crumb[];
}): React.JSX.Element {
  return (
    <nav aria-label="Breadcrumb" className={className}>
      <ol className="flex flex-wrap items-center gap-2 text-base">
        {items.map((item, index) => {
          const isLast = index === items.length - 1;

          return (
            <Fragment key={item.label}>
              <li>
                {item.to && !isLast ? (
                  <Link to={item.to} className="text-ink-400 hover:text-brand-500 hover:underline">
                    {item.label}
                  </Link>
                ) : (
                  <span
                    aria-current={isLast ? 'page' : undefined}
                    className={cn(isLast ? 'text-ink-800' : 'text-ink-400')}
                  >
                    {item.label}
                  </span>
                )}
              </li>
              {isLast ? null : (
                <li aria-hidden="true">
                  <Icon src={chevronRight} size={8} />
                </li>
              )}
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
