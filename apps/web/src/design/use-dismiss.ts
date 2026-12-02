import { type RefObject, useEffect } from 'react';

/**
 * Closes a popup when a pointer goes down outside `ref` (select.js:47, datepicker.js:42,
 * timepicker.js:46). Focus moving out is handled by each popup's own `onBlur`.
 */
export function useDismiss(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerdown', onDown);

    return () => {
      document.removeEventListener('pointerdown', onDown);
    };
  }, [ref, open, close]);
}

/** Closes when focus lands outside `container` (the prototype's `focusout` handlers). */
export function leavesContainer(e: React.FocusEvent<HTMLElement>): boolean {
  const next = e.relatedTarget as Node | null;

  return next !== null && !e.currentTarget.contains(next);
}
