import { createContext, use } from 'react';

export interface ConfirmOptions {
  title: string;
  text: string;
  /** The confirming button's label, e.g. "Clock out". */
  yes: string;
  /** Its classes; `danger` when omitted (screens.js:155). */
  cls?: string;
}

export const ConfirmContext = createContext<((o: ConfirmOptions) => Promise<boolean>) | null>(null);

/** `ask()` (app.js:52): resolves true on the confirming button, false on Cancel or Escape. */
export function useConfirm(): (o: ConfirmOptions) => Promise<boolean> {
  const c = use(ConfirmContext);
  if (!c) throw new Error('useConfirm must be used inside <ConfirmProvider>');

  return c;
}
