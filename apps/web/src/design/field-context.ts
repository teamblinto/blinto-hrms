import { createContext, use } from 'react';

export interface FieldContextValue {
  /** The control's id; the `<label for>` points at it. */
  id: string;
  /** The id of the error line, for `aria-describedby`. */
  errId: string;
  invalid: boolean;
  /** Label text, for controls that name themselves (select button: "Label: value"). */
  label: string;
}

export const FieldContext = createContext<FieldContextValue | null>(null);

/** The surrounding `Field`, or null when the control stands alone (e.g. a filter select). */
export const useField = (): FieldContextValue | null => use(FieldContext);

/** "day" after 1 and 0.5, else "days" (ui.js:115). */
export const unitText = (v: string): string =>
  [1, 0.5].includes(Number(v)) && v !== '' ? 'day' : 'days';

/** Attributes a control takes from its `Field`. */
export function useFieldAttrs(): {
  id?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
} {
  const f = useField();

  return f ? { id: f.id, 'aria-describedby': f.errId, 'aria-invalid': f.invalid } : {};
}
