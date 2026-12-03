import { fmt } from '@repo/domain';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';

import { Avatar } from '@/design/avatar';
import { Icon } from '@/design/icons';
import { Logo, Mark } from '@/design/logo';
import { Tooltip } from '@/design/tooltip';
import { useActor, useAuth, useSession } from '@/features/auth';
import { useToday } from '@/lib/clock';
import { cn } from '@/lib/cn';

import { DialogHost } from './dialog-host';
import { navFor, ownActionsPath, PATH, pageOf, roleLabel, tabsFor, titleFor } from './nav';
import { OwnActionsContext } from './shell-context';
import { useNavCounts, useUnreadCount } from './shell-data';

/** Sidebar, top bar, page, phone tab bar and the dialog host (app.js:30-37, mobile.js:37-41). */
export function Shell(): React.JSX.Element {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user } = useSession();
  const { signOut } = useAuth();
  const actor = useActor();
  const today = useToday();
  const counts = useNavCounts();
  const unread = useUnreadCount();
  const [navOpen, setNavOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pageOwnActions, setPageOwnActions] = useState(false);
  const foot = useRef<HTMLDivElement>(null);
  const page = pageOf(pathname);
  const count = (key: string) => (key === 'team' || key === 'teamattendance' ? counts[key] : 0);
  const [shownPath, setShownPath] = useState(pathname);

  // A new page: close the drawer and the menu (the prototype re-renders the shell).
  if (shownPath !== pathname) {
    setShownPath(pathname);
    setNavOpen(false);
    setMenuOpen(false);
  }

  useEffect(() => {
    document.title = `${titleFor(pathname, actor)} | Blinto HRMS`;
    scrollTo?.(0, 0);
  }, [pathname, actor]);

  // Escape closes the account menu and the drawer; a click outside closes the menu (app.js:58, 104).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMenuOpen(false);
      setNavOpen(false);
    };
    const onDown = (e: PointerEvent) => {
      if (!foot.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);

    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, []);

  const toggleNav = () => {
    setNavOpen((o) => !o);
  };

  return (
    <OwnActionsContext value={setPageOwnActions}>
      <div
        className={cn(
          'shell',
          (pageOwnActions || ownActionsPath(pathname)) && 'ownact',
          navOpen && 'navopen',
        )}
      >
        <aside className="side">
          <div className="brand">
            <Link to={PATH.dashboard} aria-label="Blinto HRMS home">
              <Logo />
            </Link>
          </div>
          <nav className="nav" aria-label="Main">
            {navFor(actor).map((n) => (
              <Link key={n.key} to={PATH[n.key]} aria-current={n.key === page ? 'page' : undefined}>
                <Icon name={n.icon} />
                {n.label}
                {count(n.key) ? <span className="count">{count(n.key)}</span> : null}
              </Link>
            ))}
          </nav>
          <div className="sidefoot" ref={foot}>
            <div className="pop" hidden={!menuOpen}>
              <Link to={PATH.profile}>
                <Icon name="settings" size={16} />
                Profile settings
              </Link>
              <a
                href="/login"
                onClick={(e) => {
                  e.preventDefault();
                  void signOut().finally(() => {
                    void navigate('/login', { replace: true });
                  });
                }}
              >
                <Icon name="logout" size={16} />
                Log out
              </a>
            </div>
            <button
              type="button"
              className="acct"
              aria-expanded={menuOpen}
              onClick={() => {
                setMenuOpen((o) => !o);
              }}
            >
              <Avatar person={user} />
              <span>
                <b>{user.fullName}</b>
                <span>{roleLabel(user)}</span>
              </span>
              <Icon name="updown" size={14} />
            </button>
          </div>
        </aside>
        <div className="scrim" onClick={toggleNav} />
        <div>
          <div className="top">
            <button
              type="button"
              className="iconbtn menu-btn"
              aria-label="Open menu"
              onClick={toggleNav}
            >
              <Icon name="menu" />
            </button>
            <Link className="tlogo" to={PATH.dashboard} aria-label="Blinto HRMS home">
              <Logo />
              <Mark className="tmark" />
            </Link>
            <span className="date">
              {fmt(today, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
            </span>
            <div className="actions">
              <Link className="iconbtn" to={`${pathname}?d=find`} aria-label="Search">
                <Icon name="search" />
              </Link>
              <Link
                className="iconbtn"
                to={`${pathname}?d=notes`}
                aria-label={`Notifications, ${unread} unread`}
              >
                <Icon name="bell" size={18} />
                {unread ? <i className="reddot" /> : null}
              </Link>
              <Link className="iconbtn setbtn" to={PATH.profile} aria-label="Settings">
                <Icon name="settings" />
              </Link>
            </div>
          </div>
          <main className="main">
            <Suspense fallback={null}>
              <Outlet />
            </Suspense>
          </main>
        </div>
        <nav className="tabbar" aria-label="Quick actions">
          {tabsFor(actor).map((t) => (
            <Link
              key={t.key}
              to={t.to}
              className={t.key === 'apply' ? 'apply' : undefined}
              aria-current={t.key !== 'apply' && t.key === page ? 'page' : undefined}
              aria-label={t.key === 'apply' ? 'Apply for leave' : undefined}
            >
              <span>
                <Icon name={t.icon} size={20} />
                {count(t.key) ? <i>{count(t.key)}</i> : null}
              </span>
              {t.label}
            </Link>
          ))}
        </nav>
      </div>
      <DialogHost />
      <Tooltip />
    </OwnActionsContext>
  );
}
