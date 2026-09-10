import { useCallback, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';

import { useCurrentUser } from '@/features/auth/session-context';
import { useNotificationStream } from '@/features/notifications/use-notification-stream';

import { Sidebar } from './sidebar';
import { Topbar } from './topbar';

const COLLAPSE_KEY = 'blinto.sidebar.collapsed';

/**
 * Whether the sidebar was left collapsed.
 *
 * Read once, synchronously, as the initial state rather than in an effect: applying it
 * afterwards would render the full sidebar and then snap it shut on the first paint, which
 * is the flicker that makes a remembered preference feel like a bug.
 *
 * Wrapped because storage throws outright in some contexts — a private window with site data
 * blocked, a thumbnailer — and a navigation frame must not fail to render over a preference.
 */
function storedCollapsed(): boolean {
  try {
    return globalThis.localStorage?.getItem(COLLAPSE_KEY) === 'true';
  } catch {
    return false;
  }
}

/**
 * The application frame: a window-wide bar, and beneath it a sidebar beside the page.
 *
 * Three states rather than two, which is what the design's pair of frames describes. From
 * `lg` up the sidebar is either its full 240px or an 84px rail, and the choice is remembered.
 * Below `lg` neither fits beside content, so it becomes an overlay drawer and the same
 * control opens it.
 */
export function AppShell(): React.JSX.Element {
  const user = useCurrentUser();
  const [collapsed, setCollapsed] = useState(storedCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const location = useLocation();

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  /**
   * One control for both behaviours, decided at the moment of the click.
   *
   * Read from the viewport rather than from a breakpoint hook so there is one source of
   * truth with the CSS: `lg` is 64rem, and the sidebar is in the flow at exactly the widths
   * this matches. Below that the drawer is what the button opens; above it, the rail.
   */
  const toggleSidebar = useCallback(() => {
    if (globalThis.matchMedia('(min-width: 64rem)').matches) {
      setCollapsed((current) => {
        const next = !current;

        try {
          globalThis.localStorage?.setItem(COLLAPSE_KEY, String(next));
        } catch {
          // A preference that cannot be saved is still a preference for this session.
        }

        return next;
      });

      return;
    }

    setDrawerOpen((current) => !current);
  }, []);

  // Escape closes the drawer, which is what anybody expects of something covering the page.
  useEffect(() => {
    if (!drawerOpen) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setDrawerOpen(false);
      }
    };

    globalThis.addEventListener('keydown', onKeyDown);

    return () => globalThis.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  // One connection for the whole signed-in session, opened here because this is the only
  // component that wraps every authenticated screen.
  useNotificationStream(true);

  return (
    <div className="min-h-screen bg-white">
      {/*
        Sticky, and above the content column.

        The z-index is load-bearing rather than decorative: `main` below animates on every
        navigation, and a transform makes it its own stacking context, so without one here
        the notification panel — absolutely positioned inside this header — would be painted
        beneath content that merely comes later in the DOM.

        `z-30` sits above the sticky sidebar and below the mobile drawer (`z-40`), so opening
        the navigation covers the bar rather than leaving it floating over a dimmed page.
      */}
      <header className="sticky top-0 z-30 h-topbar border-b border-line-200 bg-white px-4 sm:px-6">
        <div className="flex h-full items-center">
          <div className="min-w-0 flex-1">
            <Topbar
              user={user}
              collapsed={collapsed}
              drawerOpen={drawerOpen}
              onToggleSidebar={toggleSidebar}
            />
          </div>
        </div>
      </header>

      {drawerOpen ? (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={closeDrawer}
          className="animate-fade-in fixed inset-0 z-30 bg-ink-900/40 backdrop-blur-sm lg:hidden"
        />
      ) : null}

      <div className="flex items-start gap-6 px-4 sm:px-6">
        <Sidebar
          role={user.role}
          collapsed={collapsed}
          open={drawerOpen}
          onNavigate={closeDrawer}
        />

        <main
          // Remounting on navigation resets scroll and any transient page state.
          key={location.pathname}
          // `*:min-w-0` stops a wide child (long table, nowrap legend) from widening the
          // column past the viewport — flex items default to `min-width: auto`, which is
          // min-content.
          //
          // `animate-rise` plays on every navigation because the `key` above remounts this
          // subtree, so each screen arrives with a short upward fade instead of snapping in.
          className="animate-rise flex min-w-0 flex-1 flex-col gap-4 py-6 sm:gap-6 *:min-w-0"
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
}
