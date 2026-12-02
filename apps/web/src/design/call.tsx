import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

import { Icon } from './icons';

export type CallKind = 'ok' | 'warn' | 'bad' | 'info';

/** `call([kind, text])` (ui.js:109): an inline notice. */
export function Call({
  kind,
  children,
  className,
}: {
  kind: CallKind;
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <div className={cn('call', kind !== 'warn' && kind, className)}>
      <Icon name={kind === 'ok' ? 'done' : kind === 'info' ? 'info' : 'warning'} size={16} />
      <span>{children}</span>
    </div>
  );
}
