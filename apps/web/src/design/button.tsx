import type { ComponentProps, ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { cn } from '@/lib/cn';

import { Icon, type IconName } from './icons';

interface CommonProps {
  /** Prototype `cls`: any of `pri`, `danger`, `sm`, `lg`, space separated. */
  cls?: string;
  icon?: IconName;
  children: ReactNode;
}

export type ButtonProps = CommonProps &
  (
    | ({ href: string } & Omit<ComponentProps<typeof Link>, 'to' | 'className' | 'children'>)
    | ({ href?: undefined } & Omit<ComponentProps<'button'>, 'className' | 'children'>)
  );

/** `btn()` (ui.js:110): a `.btn`, rendered as a router link when it has an `href`. */
export function Button({ cls, icon, children, ...rest }: ButtonProps): React.JSX.Element {
  const className = cn('btn', cls);
  const inner = (
    <>
      {icon ? <Icon name={icon} size={15} /> : null}
      {children}
    </>
  );

  if (rest.href !== undefined) {
    const { href, ...link } = rest;

    return (
      <Link className={className} to={href} {...link}>
        {inner}
      </Link>
    );
  }

  const { type = 'button', ...button } = rest;

  return (
    <button className={className} type={type} {...button}>
      {inner}
    </button>
  );
}
