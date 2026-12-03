import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@/lib/cn';

/** `.check` (attendance.js:138): a checkbox with its label. Spread `register()` into it. */
export function Checkbox({
  children,
  className,
  ...input
}: Omit<ComponentProps<'input'>, 'type' | 'children'> & {
  children: ReactNode;
}): React.JSX.Element {
  return (
    <label className={cn('check', className)}>
      <input type="checkbox" {...input} />
      <span>{children}</span>
    </label>
  );
}
