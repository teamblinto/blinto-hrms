import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { Icon, type IconName } from './icons';

export interface MenuItem {
  icon: IconName;
  label: string;
  /** A link, or an action. */
  href?: string;
  onClick?: () => void;
  bad?: boolean;
}

/** `menu()` (onboarding.js): the other actions of a row. Arrow keys move, Escape closes. */
export function Menu({
  label,
  items,
}: {
  label: string;
  items: readonly (MenuItem | false | null | undefined)[];
}): React.JSX.Element | null {
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const list = items.filter((x): x is MenuItem => !!x);

  const close = useCallback((focus = false) => {
    setOpen(false);
    if (focus) button.current?.focus();
  }, []);

  useLayoutEffect(() => {
    const p = pop.current;
    const b = button.current;
    if (!open || !p || !b) return;
    // The menu is fixed on the screen, so a table that scrolls does not cut it off.
    const r = b.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.right - p.offsetWidth, innerWidth - p.offsetWidth - 8));
    const up = r.bottom + p.offsetHeight + 12 > innerHeight;
    p.style.left = `${String(left)}px`;
    p.style.top = `${String(up ? r.top - p.offsetHeight - 4 : r.bottom + 4)}px`;
    (p.firstElementChild as HTMLElement | null)?.focus({ preventScroll: true });

    const shut = () => {
      close();
    };
    const away = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerdown', away);
    addEventListener('scroll', shut, true);
    addEventListener('resize', shut);

    return () => {
      document.removeEventListener('pointerdown', away);
      removeEventListener('scroll', shut, true);
      removeEventListener('resize', shut);
    };
  }, [open, close]);

  if (!list.length) return null;

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
      return;
    }
    if (e.key === 'Tab') {
      close(true);
      return;
    }
    const all = [...(pop.current?.children ?? [])] as HTMLElement[];
    const i = all.indexOf(document.activeElement as HTMLElement);
    const n = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (n === undefined) return;
    e.preventDefault();
    all[(n + all.length) % all.length]?.focus();
  };

  return (
    <span className="menu" ref={wrap} onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        className="iconbtn sm"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        onClick={() => {
          setOpen((o) => !o);
        }}
      >
        <Icon name="more" size={16} />
      </button>
      <span className="mpop" role="menu" ref={pop} hidden={!open}>
        {open
          ? list.map((x) => {
              const inner: ReactNode = (
                <>
                  <Icon name={x.icon} size={16} />
                  {x.label}
                </>
              );
              const props = {
                role: 'menuitem',
                tabIndex: -1,
                className: x.bad ? 'bad' : '',
                onClick: () => {
                  close(!x.href);
                  x.onClick?.();
                },
              };

              return x.href ? (
                <Link key={x.label} to={x.href} {...props}>
                  {inner}
                </Link>
              ) : (
                <button key={x.label} type="button" {...props}>
                  {inner}
                </button>
              );
            })
          : null}
      </span>
    </span>
  );
}
