import type { ReactNode } from 'react';

/** `.empty` (ui.js:112): an empty state line. */
export function Empty({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="empty">
      <b>{children}</b>
    </div>
  );
}
