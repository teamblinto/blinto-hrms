import { createContext, use, useEffect } from 'react';

export const OwnActionsContext = createContext<((on: boolean) => void) | null>(null);

/**
 * Marks the current page as having its own bottom action bar, which hides the phone tab bar
 * (`ownact`, mobile.js:44). The leave request page calls `useOwnActions(canDecide)`; the
 * apply and member form paths are marked by the shell itself.
 */
export function useOwnActions(on: boolean): void {
  const set = use(OwnActionsContext);

  useEffect(() => {
    set?.(on);

    return () => set?.(false);
  }, [set, on]);
}
