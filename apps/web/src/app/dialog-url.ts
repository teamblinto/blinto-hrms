import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/** Props every URL dialog component receives from the dialog host. */
export interface DialogRouteProps {
  /** The `?d=` value, e.g. `fixyes` or `fixno` for the shared review dialog. */
  d: string;
  /** The whole query, e.g. `id`. */
  params: URLSearchParams;
  /** Removes `d`, `id` and `t` from the URL. */
  onClose: () => void;
}

/** Builds `?d=` links on the current page and closes dialogs (app.js:42-52). */
export function useDialog(): {
  href: (d: string, params?: Record<string, string>) => string;
  close: () => void;
} {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();

  const href = useCallback(
    (d: string, params: Record<string, string> = {}) =>
      `${pathname}?${new URLSearchParams({ d, ...params }).toString()}`,
    [pathname],
  );

  const close = useCallback(() => {
    const q = new URLSearchParams(search);
    q.delete('d');
    q.delete('id');
    q.delete('t');
    const rest = q.toString();
    void navigate(`${pathname}${rest ? `?${rest}` : ''}`);
  }, [navigate, pathname, search]);

  return { href, close };
}
