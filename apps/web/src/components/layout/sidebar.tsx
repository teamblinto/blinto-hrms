import { NavLink } from 'react-router-dom';

import logo from '@/assets/icons/logo-blinto.svg';
import { navItemsFor, ROUTES } from '@/app/navigation';
import type { Role } from '@/data/types';
import { cn } from '@/lib/cn';

export interface SidebarProps {
  role: Role;
  /** Mobile drawer state — the sidebar is permanently visible from `lg` up. */
  open: boolean;
  onNavigate: () => void;
}

function itemClass({ isActive }: { isActive: boolean }): string {
  return cn(
    'block rounded-lg px-4 py-2 text-base transition-colors',
    isActive ? 'bg-white font-semibold text-ink-900 shadow-card' : 'text-ink-900 hover:bg-white/70',
  );
}

export function Sidebar({ onNavigate, open, role }: SidebarProps): React.JSX.Element {
  return (
    <aside
      id="app-sidebar"
      className={cn(
        'fixed inset-y-0 left-0 z-40 flex w-sidebar flex-col justify-between overflow-y-auto',
        'bg-surface-muted p-8 transition-transform duration-200 lg:translate-x-0',
        open ? 'translate-x-0 shadow-2xl' : '-translate-x-full',
      )}
    >
      <div className="flex flex-col gap-16">
        <NavLink to={ROUTES.dashboard} onClick={onNavigate} aria-label="Blinto home">
          <img src={logo} alt="Blinto" width={168} height={40} className="h-10 w-auto" />
        </NavLink>

        <nav aria-label="Main">
          <ul className="flex flex-col gap-2">
            {navItemsFor(role).map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} onClick={onNavigate} className={itemClass}>
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <NavLink
        to={ROUTES.settings}
        onClick={onNavigate}
        className={({ isActive }) =>
          cn(
            'rounded-2xl px-4 py-2 text-lg transition-colors',
            isActive ? 'bg-white font-semibold text-ink-900' : 'text-ink-900 hover:bg-white/70',
          )
        }
      >
        Settings
      </NavLink>
    </aside>
  );
}
