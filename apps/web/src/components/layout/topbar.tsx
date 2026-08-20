import { NavLink, useNavigate } from 'react-router-dom';

import { navItemsFor, ROUTES } from '@/app/navigation';
import { NotificationBell } from '@/features/notifications/notification-bell';
import { Avatar } from '@/components/ui/avatar';
import { IconButton } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/input';
import type { CurrentUser } from '@/data/types';
import { cn } from '@/lib/cn';

export interface TopbarProps {
  user: CurrentUser;
  onOpenSidebar: () => void;
  sidebarOpen: boolean;
}

export function Topbar({ onOpenSidebar, sidebarOpen, user }: TopbarProps): React.JSX.Element {
  const navigate = useNavigate();

  return (
    // A card rather than bare content: it separates the chrome from the page beneath it,
    // which is what stops a long table from appearing to run into the navigation.
    // Opaque white, not translucent: the header behind it already blurs the page, and a
    // second translucent layer let scrolling text show through the bar.
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-line-200 bg-white px-3 py-2.5 shadow-card sm:gap-6 sm:px-4 sm:py-3">
      <div className="flex min-w-0 items-center gap-4">
        <IconButton
          label="Open navigation"
          aria-expanded={sidebarOpen}
          aria-controls="app-sidebar"
          onClick={onOpenSidebar}
          className="lg:hidden"
        >
          {/* The middle bar shortens on hover -- a small tell that the icon is a control. */}
          <span aria-hidden="true" className="group flex flex-col gap-1">
            <span className="block h-0.5 w-5 rounded-full bg-ink-800 transition-all duration-200" />
            <span className="block h-0.5 w-5 rounded-full bg-ink-800 transition-all duration-200 group-hover:w-3.5" />
            <span className="block h-0.5 w-5 rounded-full bg-ink-800 transition-all duration-200" />
          </span>
        </IconButton>

        <nav aria-label="Sections" className="hidden min-w-0 md:block">
          <ul className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {navItemsFor(user.role).map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  className={({ isActive }) =>
                    cn(
                      // A pill rather than an underline: at this size an underline sits so
                      // close to the descenders that it reads as a typo, and the filled
                      // shape matches the sidebar's active treatment.
                      'rounded-lg px-2.5 py-1.5 text-sm font-medium transition-all duration-200 ease-out',
                      isActive
                        ? 'bg-brand-50 font-semibold text-brand-700'
                        : 'text-ink-600 hover:bg-surface-subtle hover:text-brand-600',
                    )
                  }
                >
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-4">
        <SearchInput
          label="Search Blinto"
          containerClassName="hidden w-[214px] sm:block"
          className="py-2"
        />
        <NotificationBell />
        <button
          type="button"
          onClick={() => void navigate(ROUTES.profile)}
          aria-label={`Open profile for ${user.name}`}
          className="rounded-full transition-all duration-200 ease-out hover:scale-105 hover:ring-2 hover:ring-brand-200 active:scale-100"
        >
          <Avatar name={user.name} src={user.avatarUrl} size={32} />
        </button>
      </div>
    </div>
  );
}
