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
}

/**
 * Horizontal scrolling is confined to this wrapper so the page body never
 * scrolls sideways on narrow viewports.
 */
export function DataTable({
  children,
  className,
  head,
  label,
  minWidth = 720,
}: DataTableProps): React.JSX.Element {
  return (
    // `min-w-0` is what makes `overflow-x-auto` actually clip: without it the
    // wrapper's automatic min-width is the table's min-content and the card
    // grows past the viewport instead of scrolling.
    <div className={cn('scrollbar-thin w-full min-w-0 overflow-x-auto', className)}>
      <table className="w-full border-collapse text-left" style={{ minWidth }}>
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
  caps: 'text-base font-semibold tracking-wide text-ink-800 uppercase',
  default: 'text-base text-ink-400',
  strong: 'text-base font-semibold text-ink-800',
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
      className={cn('px-4 py-4 font-medium whitespace-nowrap', HEAD_VARIANTS[variant], className)}
      {...rest}
    >
      {children}
    </th>
  );
}

export function Td({
  children,
  className,
  ...rest
}: TdHTMLAttributes<HTMLTableCellElement>): React.JSX.Element {
  return (
    <td className={cn('px-4 py-5 align-middle text-base text-ink-700', className)} {...rest}>
      {children}
    </td>
  );
}

export function TableRow({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  return <tr className={cn('border-b border-line-300 last:border-b-0', className)}>{children}</tr>;
}

export function TableHeadRow({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  return <tr className={cn('border-b border-line-300', className)}>{children}</tr>;
}
