import { NavLink, useNavigate } from 'react-router-dom';

import logo from '@/assets/icons/logo-blinto.svg';
import { navItemsFor, ROUTES } from '@/app/navigation';
import { useNotificationCounts } from '@/data/queries';
import { useSession } from '@/features/auth/session-context';
import type { Role } from '@/data/types';
import { cn } from '@/lib/cn';

export interface SidebarProps {
  role: Role;
  /** Mobile drawer state — the sidebar is permanently visible from `lg` up. */
  open: boolean;
  onNavigate: () => void;
}

/*
 * A nav item, active or not.
 *
 * The active state is a white card with a brand accent bar down its left edge. The bar is
 * what makes "where am I" answerable from the corner of the eye -- a background change
 * alone is easy to miss in a list of eight, and the vertical rule reads as a position in a
 * way a fill does not.
 *
 * Inactive items shift 2px right on hover rather than only tinting: the movement points
 * toward the content the item leads to.
 */
function itemClass({ isActive }: { isActive: boolean }): string {
  return cn(
    'relative block rounded-xl px-4 py-2.5 text-base transition-all duration-200 ease-out',
    'before:absolute before:top-1/2 before:left-0 before:h-0 before:w-0.75 before:-translate-y-1/2',
    'before:rounded-r-full before:bg-brand-500 before:transition-all before:duration-200',
    isActive
      ? 'bg-white font-semibold text-brand-700 shadow-card before:h-5'
      : 'text-ink-700 hover:translate-x-0.5 hover:bg-white/80 hover:text-ink-900',
  );
}

export function Sidebar({ onNavigate, open, role }: SidebarProps): React.JSX.Element {
  const counts = useNotificationCounts();
  const { signOut } = useSession();
  const navigate = useNavigate();

  return (
    <aside
      id="app-sidebar"
      className={cn(
        'fixed inset-y-0 left-0 z-40 flex w-sidebar flex-col justify-between overflow-y-auto',
        // A hairline right border as well as the tint: without it the sidebar and the page
        // are two whites meeting with nothing to separate them on a bright display.
        'scrollbar-thin border-r border-line-200 bg-surface-muted p-6 lg:p-8',
        'transition-transform duration-300 ease-out lg:translate-x-0',
        open ? 'translate-x-0 shadow-float' : '-translate-x-full',
      )}
    >
      <div className="flex flex-col gap-12">
        <NavLink to={ROUTES.dashboard} onClick={onNavigate} aria-label="Blinto home">
          <img
            src={logo}
            alt="Blinto"
            width={168}
            height={40}
            className="h-10 w-auto transition-opacity duration-200 hover:opacity-80"
          />
        </NavLink>

        <nav aria-label="Main">
          <ul className="flex flex-col gap-1">
            {navItemsFor(role).map((item) => {
              const unread = item.category ? (counts.data?.byCategory[item.category] ?? 0) : 0;

              return (
                <li key={item.to}>
                  <NavLink to={item.to} onClick={onNavigate} className={itemClass}>
                    <span className="flex items-center justify-between gap-2">
                      {item.label}
                      {/* Unread in this section. Cleared by visiting the page, which is
                          what the number is claiming there is a reason to do. */}
                      {unread > 0 ? (
                        <span
                          aria-label={`${String(unread)} unread`}
                          className="flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-500 px-1.5 text-xs font-bold text-white shadow-brand"
                        >
                          {unread > 9 ? '9+' : unread}
                        </span>
                      ) : null}
                    </span>
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>

      {/*
        Settings and sign-out sit together at the foot of the sidebar, away from the sections.
        Neither is a place in the app the way the nav items are, and sign-out in particular
        wants distance from anything clicked routinely.
      */}
      <div className="flex flex-col gap-1">
        <NavLink
          to={ROUTES.settings}
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              'rounded-xl px-4 py-2.5 text-base transition-all duration-200 ease-out',
              isActive
                ? 'bg-white font-semibold text-brand-700 shadow-card'
                : 'text-ink-700 hover:translate-x-0.5 hover:bg-white/80 hover:text-ink-900',
            )
          }
        >
          Settings
        </NavLink>

        <button
          type="button"
          onClick={() => {
            onNavigate();
            // Replaced rather than pushed, so Back does not return to a page the session no
            // longer reaches and bounce straight out again.
            void signOut().then(() => navigate(ROUTES.login, { replace: true }));
          }}
          className={cn(
            'rounded-xl px-4 py-2.5 text-left text-base transition-all duration-200 ease-out',
            // Danger colouring only on hover: it is a destructive action, but a red item
            // sitting in the sidebar all day reads as a warning about something being wrong.
            'text-ink-700 hover:translate-x-0.5 hover:bg-danger-50 hover:text-danger-700',
          )}
        >
          Log out
        </button>
      </div>
    </aside>
  );
}
