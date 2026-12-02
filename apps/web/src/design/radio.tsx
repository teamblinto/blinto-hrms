import type { ComponentProps, ReactNode } from 'react';

/** `.radio` (leave.js:38, people.js): a radio with its label. Spread `register()` into it. */
export function Radio({
  children,
  ...input
}: Omit<ComponentProps<'input'>, 'type' | 'children'> & {
  children: ReactNode;
}): React.JSX.Element {
  return (
    <label className="radio">
      <input type="radio" {...input} />
      <span />
      {children}
    </label>
  );
}
