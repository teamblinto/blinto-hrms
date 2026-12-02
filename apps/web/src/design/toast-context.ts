import { createContext, use } from 'react';

export const ToastContext = createContext<((message: string) => void) | null>(null);

/** `toast(message)` (ui.js:129): one message at a time, gone after 4 s. */
export function useToast(): (message: string) => void {
  const t = use(ToastContext);
  if (!t) throw new Error('useToast must be used inside <ToastProvider>');

  return t;
}
