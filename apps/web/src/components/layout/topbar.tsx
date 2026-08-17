import { NavLink, useNavigate } from 'react-router-dom';

import bellIcon from '@/assets/icons/bell.svg';
import { navItemsFor, ROUTES } from '@/app/navigation';
import { Avatar } from '@/components/ui/avatar';
import { IconButton } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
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
    <div className="flex items-center justify-between gap-6">
      <div className="flex min-w-0 items-center gap-4">
        <IconButton
          label="Open navigation"
          aria-expanded={sidebarOpen}
          aria-controls="app-sidebar"
          onClick={onOpenSidebar}
          className="lg:hidden"
        >
          <span aria-hidden="true" className="flex flex-col gap-1">
            <span className="block h-0.5 w-5 rounded bg-ink-800" />
            <span className="block h-0.5 w-5 rounded bg-ink-800" />
            <span className="block h-0.5 w-5 rounded bg-ink-800" />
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
                      'rounded px-1 py-0.5 text-base text-ink-900 transition-colors hover:text-brand-500',
                      isActive && 'underline decoration-2 underline-offset-4',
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

      <div className="flex shrink-0 items-center gap-4">
        <SearchInput
          label="Search Blinto"
          containerClassName="hidden w-[214px] sm:block"
          className="py-2"
        />
        <IconButton label="Notifications">
          <Icon src={bellIcon} size={16} />
        </IconButton>
        <button
          type="button"
          onClick={() => void navigate(ROUTES.profile)}
          aria-label={`Open profile for ${user.name}`}
          className="rounded-full"
        >
          <Avatar name={user.name} src={user.avatarUrl} size={28} />
        </button>
      </div>
    </div>
  );
}
