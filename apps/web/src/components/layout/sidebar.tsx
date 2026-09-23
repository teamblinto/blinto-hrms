import { NavLink, useNavigate } from 'react-router-dom';

import navLogout from '@/assets/icons/nav-logout.svg';
import navSettings from '@/assets/icons/nav-settings.svg';
import { navItemsFor, ROUTES } from '@/app/navigation';
import { Icon } from '@/components/ui/icon';
import { usePendingLeaveRequests, useNotificationCounts } from '@/data/queries';
import { can } from '@/features/auth/permissions';
import { useSession } from '@/features/auth/session-context';
import type { CurrentUser } from '@/data/types';
import { cn } from '@/lib/cn';

export interface SidebarProps {
  /** Whose sidebar: the entries drawn are the ones their permissions open. */
  user: Pick<CurrentUser, 'permissions'>;
  /**
   * Collapsed to the icon rail. Desktop only — the mobile drawer always shows labels,
   * because it is summoned deliberately and then covers the page either way.
   */
  collapsed: boolean;
  /** Mobile drawer state — the sidebar is permanently visible from `lg` up. */
  open: boolean;
  onNavigate: () => void;
}

/**
 * A nav item, in whichever of its three states.
 *
 * The active item is a white card on the sidebar's tinted ground, which is the design's own
 * treatment and does the work an accent bar used to: white against `#fafafa` is legible from
 * the corner of the eye at any width, and it survives the collapse to a rail where a 3px bar
 * beside a centred icon would not.
 *
 * Icons are exported Figma SVGs rendered as images, so they carry their own `#45474C`.
 * `brightness-0` is what turns that into the black the active item uses — a filter rather
 * than a second export, so every item needs exactly one asset.
 */
function itemClass(isActive: boolean, collapsed: boolean): string {
  return cn(
    'group relative flex items-center rounded-lg transition-all duration-200 ease-out',
    /*
     * Tighter than the design's `px-16`, and the labels are why.
     *
     * The Figma sidebar carries five short words — Dashboard, Leaves, Payroll, Calendar,
     * Announcements — while this application has eight, two of which ("Team Operations",
     * "Leave History") are a good deal longer, and several also carry an unread count. At
     * 16px with 16px of padding inside a 240px column they truncated to "Team Ope…", which
     * reads as a rendering fault rather than as a design.
     *
     * Narrowing the padding and dropping the label a point buys the ~30px that makes every
     * item fit whole, at a width the design fixes. The alternative was abbreviating the
     * sections, which would have made the sidebar disagree with the page headings they lead
     * to.
     */
    collapsed ? 'justify-center px-3 py-3' : 'gap-2 px-3 py-2',
    isActive
      ? 'bg-white font-semibold text-ink-900 shadow-card'
      : 'font-normal text-ink-600 hover:bg-white/70 hover:text-ink-900',
  );
}

export function Sidebar({ collapsed, onNavigate, open, user }: SidebarProps): React.JSX.Element {
  const counts = useNotificationCounts();
  /*
   * Leave waiting on this reader, counted beside Employee Leaves.
   *
   * Asked only of somebody who decides leave: a line manager reaches that page but has no
   * queue, and the endpoint would answer them with an empty list anyway. The number is the
   * queue itself rather than unread notifications, so reading My Leaves does not empty it
   * and a request filed while the tab sat open still shows up -- the live stream invalidates
   * it the moment the notification lands.
   */
  const queue = usePendingLeaveRequests(can(user, 'leave:approve'));
  const { signOut } = useSession();
  const navigate = useNavigate();

  function signOutAndLeave(): void {
    onNavigate();
    // Replaced rather than pushed, so Back does not return to a page the session no longer
    // reaches and bounce straight out again.
    void signOut().then(() => navigate(ROUTES.login, { replace: true }));
  }

  return (
    <aside
      id="app-sidebar"
      className={cn(
        // A rounded card on the page rather than a full-height column, which is how the
        // design draws it: the top bar spans the window and the sidebar sits under it as
        // one more surface, inset from the edge.
        'flex flex-col justify-between overflow-y-auto rounded-2xl bg-surface-muted',
        'scrollbar-thin transition-[width,transform] duration-300 ease-out',
        // Below `lg` it leaves the flow and becomes an overlay drawer. Labels are always
        // shown there: it is opened on purpose and dismissed on the first tap.
        'fixed inset-y-0 left-0 z-40 w-66 rounded-none p-6 shadow-float',
        'lg:sticky lg:top-[calc(var(--spacing-topbar)+1.5rem)] lg:z-auto lg:rounded-2xl lg:shadow-none',
        'lg:h-[calc(100dvh-var(--spacing-topbar)-3rem)] lg:translate-x-0',
        collapsed ? 'lg:w-21 lg:p-3' : 'lg:w-60 lg:p-5',
        open ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
      )}
    >
      <nav aria-label="Main">
        <ul className="flex flex-col gap-2">
          {navItemsFor(user).map((item) => {
            const unread = item.category ? (counts.data?.byCategory[item.category] ?? 0) : 0;
            const waiting = item.badge === 'LEAVE_QUEUE' ? (queue.data?.length ?? 0) : 0;
            const count = item.badge ? waiting : unread;

            return (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  onClick={onNavigate}
                  // The label is the accessible name in both states, so the rail is not a
                  // row of unnamed buttons to a screen reader. `title` gives sighted users
                  // the same thing on hover once the text is gone.
                  title={collapsed ? item.label : undefined}
                  className={({ isActive }) => cn(itemClass(isActive, collapsed), 'lg:w-full')}
                >
                  {({ isActive }) => (
                    <>
                      <span className="relative flex shrink-0 items-center justify-center">
                        <Icon
                          src={item.icon}
                          size={24}
                          className={cn(isActive && 'brightness-0')}
                        />
                        {/*
                          Collapsed, the count has nowhere to sit without covering the glyph,
                          so it becomes a dot. It still says "there is something here", which
                          is the part that matters at this width; the number returns with the
                          label.
                        */}
                        {collapsed && count > 0 ? (
                          <span
                            aria-hidden="true"
                            className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-brand-500 ring-2 ring-surface-muted"
                          />
                        ) : null}
                      </span>

                      <span className={cn('flex-1 truncate text-sm', collapsed && 'lg:hidden')}>
                        {item.label}
                      </span>

                      {/* Unread in this section, or -- on Employee Leaves -- the requests
                          waiting to be decided. Either way it is claiming there is a reason
                          to open the page, and opening the page is what retires it. */}
                      {count > 0 ? (
                        <span
                          aria-label={
                            item.badge ? `${String(count)} waiting` : `${String(count)} unread`
                          }
                          className={cn(
                            'flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-500 px-1.5 text-xs font-bold text-white shadow-brand',
                            collapsed && 'lg:hidden',
                          )}
                        >
                          {count > 9 ? '9+' : count}
                        </span>
                      ) : null}
                    </>
                  )}
                </NavLink>
              </li>
            );
          })}
        </ul>
      </nav>

      {/*
        Sign-out and Settings sit together at the foot, away from the sections. Neither is a
        place in the app the way the nav items are.

        The order is the design's: Log out above Settings. It is worth knowing that is
        deliberate rather than a slip here, because the conventional arrangement puts the
        destructive item last.
      */}
      <div className="mt-6 flex flex-col gap-2">
        <button
          type="button"
          onClick={signOutAndLeave}
          title={collapsed ? 'Log out' : undefined}
          className={cn(
            itemClass(false, collapsed),
            'w-full text-left',
            // Danger colouring only on hover: it is a destructive action, but a red item
            // sitting in the sidebar all day reads as a warning about something being wrong.
            'hover:bg-danger-50 hover:text-danger-700',
          )}
        >
          <Icon src={navLogout} size={24} />
          <span className={cn('text-sm', collapsed && 'lg:hidden')}>Log out</span>
        </button>

        <NavLink
          to={ROUTES.settings}
          onClick={onNavigate}
          title={collapsed ? 'Settings' : undefined}
          className={({ isActive }) => cn(itemClass(isActive, collapsed), 'w-full')}
        >
          {({ isActive }) => (
            <>
              <Icon src={navSettings} size={24} className={cn(isActive && 'brightness-0')} />
              <span className={cn('text-sm', collapsed && 'lg:hidden')}>Settings</span>
            </>
          )}
        </NavLink>
      </div>
    </aside>
  );
}
