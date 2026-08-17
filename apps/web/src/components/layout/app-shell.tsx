import { useCallback, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';

import { useCurrentUser } from '@/features/auth/session-context';

import { Sidebar } from './sidebar';
import { Topbar } from './topbar';

/**
 * Two-column application frame: a fixed 232px sidebar from `lg` up, collapsing
 * to an overlay drawer below that, with the top bar pinned inside the content
 * column exactly as the design lays it out.
 */
export function AppShell(): React.JSX.Element {
  const user = useCurrentUser();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();

  const closeSidebar = useCallback(() => setSidebarOpen(false), []);

  return (
    <div className="min-h-screen bg-white">
      <Sidebar role={user.role} open={sidebarOpen} onNavigate={closeSidebar} />

      {sidebarOpen ? (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={closeSidebar}
          className="fixed inset-0 z-30 bg-ink-900/30 lg:hidden"
        />
      ) : null}

      <div className="flex min-h-screen min-w-0 flex-col lg:pl-sidebar">
        <header className="min-w-0 px-4 pt-6 sm:px-8">
          <Topbar
            user={user}
            sidebarOpen={sidebarOpen}
            onOpenSidebar={() => setSidebarOpen(true)}
          />
        </header>

        <main
          // Remounting on navigation resets scroll and any transient page state.
          key={location.pathname}
          // `[&>*]:min-w-0` stops a wide child (long table, nowrap legend) from
          // widening the column past the viewport — flex items default to
          // `min-width: auto`, which is min-content.
          className="flex min-w-0 flex-1 flex-col gap-8 px-4 py-8 sm:px-8 [&>*]:min-w-0"
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
}
