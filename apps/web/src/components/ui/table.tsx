import type { ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react';

import { cn } from '@/lib/cn';

export interface DataTableProps {
  /** Accessible name — the visible caption usually lives in the card header. */
  label: string;
  head: ReactNode;
  children: ReactNode;
  className?: string;
  /** Minimum width before the wrapper starts scrolling horizontally. */
  minWidth?: number;
  /**
   * Whether rows collapse into cards below `md`.
   *
   * On by default, because a table wide enough to need a minimum width is a table that
   * cannot fit a phone. Turn it off only for a table narrow enough to stay readable as a
   * table on any screen — a two-column summary, say — where cards would be busier than the
   * grid they replaced.
   */
  stackOnMobile?: boolean;
}

/**
 * A data table that becomes a list of cards on a phone.
 *
 * Above `md` this is an ordinary table and horizontal scrolling is confined to the wrapper,
 * so the page body never scrolls sideways. Below `md` the `table-cards` class restyles the
 * same markup into one card per row — see `styles.css` for how, and give each `Td` a `label`
 * so its value keeps its heading once the header row is gone.
 */
export function DataTable({
  children,
  className,
  head,
  label,
  minWidth = 720,
  stackOnMobile = true,
}: DataTableProps): React.JSX.Element {
  return (
    // `min-w-0` is what makes `overflow-x-auto` actually clip: without it the
    // wrapper's automatic min-width is the table's min-content and the card
    // grows past the viewport instead of scrolling.
    <div className={cn('scrollbar-thin w-full min-w-0 overflow-x-auto', className)}>
      <table
        className={cn('w-full border-collapse text-left', stackOnMobile && 'table-cards')}
        style={{ minWidth }}
      >
        <caption className="sr-only">{label}</caption>
        <thead>{head}</thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export type TableHeadCellProps = ThHTMLAttributes<HTMLTableCellElement> & {
  /**
   * `default` — muted labels (paystubs, directory).
   * `strong` — bold sentence case (attendance table).
   * `caps` — bold uppercase (leave request history).
   */
  variant?: 'default' | 'strong' | 'caps';
};

const HEAD_VARIANTS = {
  caps: 'text-xs font-bold tracking-wider text-ink-500 uppercase',
  // Smaller and quieter than the cells beneath it. A header that competes with its own
  // data is the single most common reason a table looks unfinished -- the labels are
  // scaffolding, read once, while the rows are the thing.
  default: 'text-xs font-semibold tracking-wider text-ink-400 uppercase',
  strong: 'text-xs font-bold tracking-wider text-ink-600 uppercase',
} as const;

export function Th({
  children,
  className,
  variant = 'default',
  ...rest
}: TableHeadCellProps): React.JSX.Element {
  return (
    <th
      scope="col"
      className={cn('px-4 py-3.5 whitespace-nowrap', HEAD_VARIANTS[variant], className)}
      {...rest}
    >
      {children}
    </th>
  );
}

export type TableCellProps = TdHTMLAttributes<HTMLTableCellElement> & {
  /**
   * The column heading this cell belongs to.
   *
   * Invisible in table form and shown beside the value once rows collapse into cards on a
   * phone. Omit it for a cell that needs no heading — a row's action buttons — and that cell
   * spans the card instead of forming a label/value pair.
   */
  label?: string;
};

export function Td({ children, className, label, ...rest }: TableCellProps): React.JSX.Element {
  return (
    <td
      data-label={label}
      className={cn('px-4 py-4 align-middle text-base text-ink-700', className)}
      {...rest}
    >
      {children}
    </td>
  );
}

/**
 * A body row, or a card once the table collapses on a phone.
 *
 * The hover tint is the point: in a wide table the eye loses its place between the name on
 * the left and the figure on the right, and a faint full-width wash is what keeps them on
 * the same line. Kept to 40% of `brand-50` so it guides without announcing itself, and
 * `group` is exposed so a row's own controls can fade in with it.
 */
export function TableRow({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <tr
      className={cn(
        'group border-b border-line-200 transition-colors duration-150 last:border-b-0',
        'hover:bg-brand-50/40',
        className,
      )}
    >
      {children}
    </tr>
  );
}

/** The header row, seated on a tinted band so it reads as a lid rather than a first row. */
export function TableHeadRow({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <tr className={cn('border-b border-line-300 bg-surface-muted', className)}>{children}</tr>
  );
}
