import { NavLink, useNavigate } from 'react-router-dom';

import logoMark from '@/assets/icons/logo-mark.svg';
import sidebarToggle from '@/assets/icons/sidebar-toggle.svg';
import { ROUTES } from '@/app/navigation';
import { NotificationBell } from '@/features/notifications/notification-bell';
import { Avatar } from '@/components/ui/avatar';
import { IconButton } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { SearchInput } from '@/components/ui/input';
import type { CurrentUser, Role } from '@/data/types';
import { cn } from '@/lib/cn';

/**
 * The line under the wordmark.
 *
 * Named for the reader rather than for the access level in the database: somebody signed in
 * as HR is looking at the HR portal, and telling them "EMPLOYEE" — or telling everybody
 * "Employee portal" regardless — is the kind of small untruth that makes a product feel
 * generic.
 */
const PORTAL_LABEL: Record<Role, string> = {
  admin: 'Admin portal',
  employee: 'Employee portal',
  hr: 'HR portal',
};

export interface TopbarProps {
  user: CurrentUser;
  /** Whether the desktop sidebar is collapsed to its rail. */
  collapsed: boolean;
  /** Whether the mobile drawer is showing. */
  drawerOpen: boolean;
  onToggleSidebar: () => void;
}

/**
 * The window-wide bar the design puts above everything.
 *
 * It carries no navigation of its own any more. The sidebar owns that, and the two lists
 * duplicating each other was the arrangement this replaces — the bar repeated every section
 * the sidebar already showed, so a wide screen displayed the same eight destinations twice
 * and a narrow one silently dropped one of the copies.
 *
 * What is left is what belongs to the window rather than to a page: who you are, what is
 * waiting for you, search, and the control that opens or narrows the sidebar. The toggle sits
 * at the right edge of a block exactly as wide as the sidebar beneath it, so it reads as
 * belonging to the column it operates on.
 */
export function Topbar({
  collapsed,
  drawerOpen,
  onToggleSidebar,
  user,
}: TopbarProps): React.JSX.Element {
  const navigate = useNavigate();

  return (
    <div className="flex items-center justify-between gap-3 sm:gap-6">
      {/*
        As wide as the sidebar beneath it, so the toggle sits at that column's right edge and
        reads as belonging to it. On the rail that is not possible -- 84px does not hold a
        wordmark and a button -- so the block hugs its content instead, which at least keeps
        the toggle beside the name rather than stranded in 130px of empty bar.
      */}
      <div
        className={cn(
          'flex min-w-0 items-center gap-3 lg:shrink-0 lg:gap-0',
          // The same width as the sidebar under it in both states, so the toggle lands on
          // that column's right edge and the page beside it starts just past the icon.
          collapsed ? 'lg:w-rail' : 'lg:w-60',
        )}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <NavLink
              to={ROUTES.dashboard}
              aria-label="Blinto HRMS home"
              className="flex min-w-0 items-center gap-1.5 rounded transition-opacity duration-200 hover:opacity-80"
            >
              <img
                src={logoMark}
                alt=""
                aria-hidden="true"
                width={23}
                height={21}
                // Both axes are stated because the mark is 22.29 x 20.77 in the design and
                // an intrinsic-sized SVG left to itself will not honour either.
                style={{ height: 21, width: 23 }}
                className="shrink-0"
              />
              {/*
                "Blinto HRMS" expanded, "HRMS" on the rail. Only the first word is dropped,
                and only from `lg` up: below that the sidebar is a drawer rather than a rail,
                the bar is not short of room, and shortening the name there would be
                abbreviating for no reason.
              */}
              <span className="truncate text-lg leading-tight font-medium text-brand-500 sm:text-[22px]">
                <span className={cn(collapsed && 'lg:hidden')}>Blinto </span>HRMS
              </span>
            </NavLink>

            {/*
              One control, two jobs, because it is the same idea at both sizes: make the
              navigation take less room. Above `lg` it collapses the sidebar to its rail;
              below, where the sidebar is an overlay, it opens and closes the drawer.
            */}
            <IconButton
              label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
              aria-expanded={!collapsed || drawerOpen}
              aria-controls="app-sidebar"
              onClick={onToggleSidebar}
              className="shrink-0 p-1.5"
            >
              <Icon
                src={sidebarToggle}
                size={24}
                className={cn(
                  'transition-transform duration-300 ease-out',
                  collapsed && 'rotate-180',
                )}
              />
            </IconButton>
          </div>

          <p className="truncate text-xs text-ink-400">{PORTAL_LABEL[user.role]}</p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-6">
        <SearchInput
          label="Search Blinto"
          containerClassName="hidden w-47 md:block"
          className="rounded-2xl py-2 text-xs"
        />
        <NotificationBell />
        <button
          type="button"
          onClick={() => void navigate(ROUTES.profile)}
          aria-label={`Open profile for ${user.name}`}
          className="rounded-full transition-all duration-200 ease-out hover:scale-105 hover:ring-2 hover:ring-brand-200 active:scale-100"
        >
          <Avatar name={user.name} src={user.avatarUrl} size={34} className="ring-brand-50" />
        </button>
      </div>
    </div>
  );
}
