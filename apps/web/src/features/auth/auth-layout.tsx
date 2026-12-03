import type { ReactNode } from 'react';

import { Logo } from '@/design/logo';

/** The sign-in frame (screens.js:108): brand panel and the form panel. */
export function AuthLayout({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="login">
      <aside>
        <Logo />
        <h2>HR Management Platform</h2>
        <p>Daily attendance, leave management and the company calendar in one place.</p>
      </aside>
      <div className="panel">{children}</div>
    </div>
  );
}
