import { createContext, use } from 'react';

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastOptions {
  /** Optional second line. Use it for the detail, not for a restatement of the title. */
  description?: string;
  /**
   * How long before it leaves, in milliseconds. Defaults to 4.5s, or 7s for an error, because
   * a failure usually carries a sentence somebody has to actually read.
   */
  durationMs?: number;
}

export interface ToastRecord extends ToastOptions {
  id: number;
  tone: ToastTone;
  title: string;
  /**
   * When this one leaves, as an epoch millisecond.
   *
   * A deadline rather than a `setTimeout` handle, because the stack can be paused: pushing
   * every deadline forward by however long the pointer rested there is one arithmetic step,
   * where re-arming a set of timers means tracking what was left on each of them.
   */
  expiresAt: number;
}

export interface ToastApi {
  /** "Saved", "Request submitted" — something finished and the page may not show it. */
  success: (title: string, options?: ToastOptions) => void;
  /** Something failed. Say what, and what to do about it. */
  error: (title: string, options?: ToastOptions) => void;
  /** Neither: a state change worth mentioning that nobody needs to act on. */
  info: (title: string, options?: ToastOptions) => void;
  dismiss: (id: number) => void;
}

export const ToastContext = createContext<ToastApi | null>(null);

/**
 * The toast API for the current tree.
 *
 * Throws rather than returning a no-op when the provider is missing: a silently swallowed
 * confirmation is worse than a crash in development, because the interaction still appears to
 * have done nothing and the cause is invisible.
 */
export function useToast(): ToastApi {
  const value = use(ToastContext);

  if (!value) {
    throw new Error('useToast must be used inside a ToastProvider.');
  }

  return value;
}
