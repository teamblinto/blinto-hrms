import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * The one chart tooltip (`#tip`, charts.js:90-103), mounted once in the shell. It follows the
 * pointer over any `[data-tip]` element and sits above a focused one. Decorative: the same
 * numbers are in each element's accessible name and in "View as table".
 */
export function Tooltip(): null {
  const { pathname } = useLocation();

  useEffect(() => {
    const t = document.createElement('div');
    t.id = 'tip';
    t.hidden = true;
    t.setAttribute('aria-hidden', 'true');
    document.body.append(t);
    const hide = () => {
      t.hidden = true;
    };
    const show = (el: HTMLElement, x: number, y: number) => {
      const b = document.createElement('b');
      const s = document.createElement('span');
      b.textContent = el.dataset.tip ?? '';
      s.textContent = el.dataset.tipl ?? '';
      t.replaceChildren(b, s);
      t.hidden = false;
      t.style.left = `${Math.max(8, Math.min(innerWidth - t.offsetWidth - 8, x - t.offsetWidth / 2))}px`;
      t.style.top = `${y - t.offsetHeight - 12 < 8 ? y + 16 : y - t.offsetHeight - 12}px`;
    };
    const target = (e: Event) => (e.target as Element).closest?.<HTMLElement>('[data-tip]');
    const onMove = (e: PointerEvent) => {
      const el = target(e);
      if (el) show(el, e.clientX, e.clientY);
      else hide();
    };
    const onFocus = (e: FocusEvent) => {
      const el = target(e);
      if (!el) return hide();
      const r = el.getBoundingClientRect();
      show(el, r.left + r.width / 2, r.top + 12);
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', hide);
    addEventListener('wheel', hide, { passive: true });

    return () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', hide);
      removeEventListener('wheel', hide);
      t.remove();
    };
  }, []);

  useEffect(() => {
    const t = document.getElementById('tip');
    if (t) t.hidden = true;
  }, [pathname]);

  return null;
}
