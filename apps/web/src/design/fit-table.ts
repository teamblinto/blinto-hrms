import { type RefObject, useLayoutEffect, useRef } from 'react';

const WIDE = 768;

/** The widest the last column has been at this window width. */
interface Widest {
  at: number;
  w: number;
}

/** Sets the column widths of one table; keeps count of the widest last column. */
function fitTable(t: HTMLTableElement, was: Widest): Widest {
  const first = t.tHead?.rows[0];
  const head = first?.lastElementChild as HTMLElement | null | undefined;
  if (!first || !head || !t.offsetWidth || !t.closest('main') || t.closest('.astable')) return was;
  const cells = [...first.cells];
  for (const c of cells) c.style.width = '';
  t.classList.remove('fit', 'fit2');
  if (innerWidth < WIDE) return was;
  const widest = was.at === innerWidth ? { ...was } : { at: innerWidth, w: 0 };
  const last = () => {
    let w = 0;
    head.style.width = '';
    for (const r of t.rows) {
      const c = r.lastElementChild as HTMLTableCellElement | null;
      if (!c || c.colSpan > 1) continue;
      const range = document.createRange();
      range.selectNodeContents(c);
      const s = getComputedStyle(c);
      w = Math.max(
        w,
        range.getBoundingClientRect().width +
          parseFloat(s.paddingLeft) +
          parseFloat(s.paddingRight),
      );
    }
    widest.w = Math.max(widest.w, Math.ceil(w) + 1);
    head.style.width = `${String(widest.w)}px`;
  };
  const over = () => t.offsetWidth > (t.parentElement?.clientWidth ?? 0) + 1;
  last();
  for (const c of ['fit', 'fit2'])
    if (over()) {
      t.classList.add(c);
      last();
    }
  // Columns with set percentages can leave the last one too wide: the others share that space.
  const spare = head.offsetWidth - parseFloat(head.style.width);
  if (spare > 2) {
    const rest = cells.filter((c) => c !== head && c.offsetWidth);
    const w = rest.map((c) => c.offsetWidth);
    const sum = w.reduce((a, b) => a + b, 0);
    rest.forEach((c, i) => {
      c.style.width = `${String((w[i] ?? 0) * (1 + spare / sum))}px`;
    });
  }

  return widest;
}

/**
 * `fitTables()` (mobile.js): the last column is as wide as its widest content, and the other
 * columns share the rest. When a table is too wide, text wraps (`fit`), then buttons stack and
 * text gets smaller (`fit2`). The last column keeps its widest width, so columns stay put when a
 * tab or filter changes the rows. Put the returned ref on the table.
 */
export function useFitTable(rows: unknown): RefObject<HTMLTableElement | null> {
  const table = useRef<HTMLTableElement>(null);
  const widest = useRef<Widest>({ at: 0, w: 0 });

  useLayoutEffect(() => {
    const fit = () => {
      if (table.current) widest.current = fitTable(table.current, widest.current);
    };
    fit();
    let wait: ReturnType<typeof setTimeout>;
    const later = () => {
      clearTimeout(wait);
      wait = setTimeout(fit, 80);
    };
    addEventListener('resize', later);
    // Widths change once Inter has loaded.
    let live = true;
    void (document.fonts as FontFaceSet | undefined)?.ready.then(() => {
      if (live) fit();
    });

    return () => {
      live = false;
      clearTimeout(wait);
      removeEventListener('resize', later);
    };
  }, [rows]);

  return table;
}
