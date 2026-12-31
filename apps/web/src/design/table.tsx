import { isValidElement, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';

import { cn } from '@/lib/cn';

import { Empty } from './empty';
import { useFitTable } from './fit-table';

export interface Column {
  /** Header text; it is also each cell's phone card label (`data-label`). */
  label: string;
  className?: string;
  /** Header for screen readers only; the phone card shows no label for it. */
  hidden?: boolean;
}

export interface TableCell {
  content: ReactNode;
  className?: string;
}

export interface TableRow {
  key: string;
  cells: readonly (ReactNode | TableCell)[];
  /** A click anywhere on the row opens this, except on its own links and controls (app.js:59). */
  href?: string;
  /** The same, for something that opens on this page. */
  onOpen?: () => void;
  className?: string;
  /** A heading over the rows below it (`.ogrp`); it has no cells. */
  heading?: ReactNode;
}

const isCell = (c: unknown): c is TableCell =>
  typeof c === 'object' && c !== null && !isValidElement(c) && 'content' in c;

const blank = (c: ReactNode): boolean => c === null || c === undefined || c === false || c === '';

/**
 * `table(cols, rows, empty)` (ui.js:112) with `labelTables()` (mobile.js:3-16): on phones the
 * rows become cards (`rsp`), each cell labelled by its column, with the table roles kept for
 * screen readers. `cardsOnPhone={false}` for `.workf` / `.astable` tables.
 */
export function Table({
  columns,
  rows,
  empty = 'Nothing here yet',
  cardsOnPhone = true,
  className,
}: {
  columns: readonly Column[];
  rows: readonly TableRow[];
  empty?: string;
  cardsOnPhone?: boolean;
  className?: string;
}): React.JSX.Element {
  const navigate = useNavigate();
  const table = useFitTable(rows);
  if (!rows.length) return <Empty>{empty}</Empty>;
  const r = (role: string) => (cardsOnPhone ? { role } : {});

  return (
    <div className="tw">
      <table ref={table} className={cn(cardsOnPhone && 'rsp', className)} {...r('table')}>
        <thead {...r('rowgroup')}>
          <tr {...r('row')}>
            {columns.map((c) => (
              <th key={c.label} scope="col" className={c.className} {...r('columnheader')}>
                {c.hidden ? <span className="sr">{c.label}</span> : c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody {...r('rowgroup')}>
          {rows.map((row) =>
            row.heading ? (
              <tr key={row.key} className="ogrp" {...r('row')}>
                <th scope="colgroup" colSpan={columns.length} {...r('columnheader')}>
                  {row.heading}
                </th>
              </tr>
            ) : (
              <tr
                key={row.key}
                className={row.className}
                data-href={row.href}
                {...r('row')}
                onClick={
                  row.href || row.onOpen
                    ? (e) => {
                        if ((e.target as Element).closest('a, button, input, select, label'))
                          return;
                        if (row.onOpen) row.onOpen();
                        else void navigate(row.href ?? '');
                      }
                    : undefined
                }
              >
                {row.cells.map((cell, i) => {
                  const col = columns[i];
                  const content = isCell(cell) ? cell.content : cell;
                  const cls = isCell(cell) ? cell.className : col?.className;

                  return (
                    <td
                      key={col?.label ?? i}
                      className={cn(cls, cardsOnPhone && blank(content) && 'none') || undefined}
                      {...(cardsOnPhone
                        ? { role: 'cell', 'data-label': col && !col.hidden ? col.label : '' }
                        : {})}
                    >
                      {content}
                    </td>
                  );
                })}
              </tr>
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}
