import { type PropsWithChildren, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { ToastContext } from './toast-context';

export const TOAST_MS = 4000;

/** Holds the single toast (`#toast`, a polite live region, top on phones via CSS). */
export function ToastProvider({ children }: PropsWithChildren): React.JSX.Element {
  const [message, setMessage] = useState<{ text: string; n: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const toast = useCallback((text: string) => {
    setMessage((m) => ({ text, n: (m?.n ?? 0) + 1 }));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setMessage(null);
    }, TOAST_MS);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <ToastContext value={toast}>
      {children}
      {createPortal(
        <div id="toast" role="status" aria-live="polite">
          {message ? <div key={message.n}>{message.text}</div> : null}
        </div>,
        document.body,
      )}
    </ToastContext>
  );
}
