import { useCallback, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';

import { useCurrentUser } from '@/features/auth/session-context';
import { useNotificationStream } from '@/features/notifications/use-notification-stream';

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

  // One connection for the whole signed-in session, opened here because this is the only
  // component that wraps every authenticated screen.
  useNotificationStream(true);

  return (
    // A faintly tinted page, not white. Cards are white, so a white page leaves them with
    // nothing to sit on -- the tint is what turns a list of panels into a layout.
    <div className="min-h-screen bg-surface-muted">
      <Sidebar role={user.role} open={sidebarOpen} onNavigate={closeSidebar} />

      {sidebarOpen ? (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={closeSidebar}
          className="animate-fade-in fixed inset-0 z-30 bg-ink-900/40 backdrop-blur-sm lg:hidden"
        />
      ) : null}

      <div className="flex min-h-screen min-w-0 flex-col lg:pl-sidebar">
        {/*
          Sticky, and above the content column.

          The z-index here is load-bearing rather than decorative: `main` below animates on every
          navigation, and a transform makes it its own stacking context, so without a
          z-index here the notification panel -- absolutely positioned inside this header --
          would be painted beneath content that merely comes later in the DOM. Its own
          `z-50` cannot help, because that only orders it within this header.

          `z-20` specifically: below the mobile drawer's dim overlay (`z-30`) and the drawer
          itself (`z-40`), so opening the navigation still covers the bar rather than leaving
          it floating above the dimmed page. Anything in `main` has no z-index at all, which
          is why one level is enough to win there.
        */}
        <header className="sticky top-0 z-20 min-w-0 bg-surface-muted/85 px-4 pt-4 pb-3 backdrop-blur-sm sm:px-8 sm:pt-6">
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
          //
          // `animate-rise` plays on every navigation because the `key` above remounts this
          // subtree, so each screen arrives with a short upward fade instead of snapping in.
          className="animate-rise flex min-w-0 flex-1 flex-col gap-5 px-4 py-6 sm:gap-8 sm:px-8 sm:py-8 [&>*]:min-w-0"
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
}
