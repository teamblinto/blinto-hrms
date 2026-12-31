import { useRef, useState } from 'react';

/** Rows of an editable list (types of tasks, HR items), each with a key of its own. */
export function useRows<T extends object>(first: readonly T[]) {
  const key = useRef(first.length);
  const [rows, setRows] = useState(() => first.map((x, i) => ({ ...x, key: i })));

  return {
    rows,
    set: (at: number, part: Partial<T>) => {
      setRows((l) => l.map((x) => (x.key === at ? { ...x, ...part } : x)));
    },
    add: (x: T) => {
      key.current += 1;
      const at = key.current;
      setRows((l) => [...l, { ...x, key: at }]);
      return at;
    },
    remove: (at: number) => {
      setRows((l) => l.filter((x) => x.key !== at));
    },
    reset: (list: readonly T[]) => {
      const from = key.current + 1;
      key.current += list.length;
      setRows(list.map((x, i) => ({ ...x, key: from + i })));
    },
  };
}

export const tidy = (s: string): string => s.trim().replace(/\s+/g, ' ');

/** The first row without a name, or with one that is already used. */
export function badRow<T extends { key: number }>(
  rows: readonly T[],
  name: (x: T) => string,
): { key: number; why: 'empty' | 'twice' } | null {
  const empty = rows.find((x) => !tidy(name(x)));
  if (empty) return { key: empty.key, why: 'empty' };
  const same = (a: T, b: T) => tidy(name(a)).toLowerCase() === tidy(name(b)).toLowerCase();
  const twice = rows.find((x, i) => rows.some((y, j) => j < i && same(x, y)));

  return twice ? { key: twice.key, why: 'twice' } : null;
}
