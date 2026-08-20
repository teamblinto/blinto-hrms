import chevronLeft from '@/assets/icons/chevron-left.svg';
import chevronRight from '@/assets/icons/chevron-right.svg';
import { cn } from '@/lib/cn';

import { Icon } from './icon';

const WINDOW_SIZE = 3;

/*
 * Shared by every pager control.
 *
 * `disabled:` sheds the hover affordances as well as dimming, so a Prev button on page one
 * neither highlights nor moves -- an inert control that still reacts is the thing that
 * makes pagination feel broken.
 */
const PAGER_CONTROL =
  'rounded-lg border border-line-400 bg-white text-ink-600 transition-all duration-200 ease-out ' +
  'hover:border-brand-200 hover:bg-brand-50 hover:text-brand-600 ' +
  'disabled:pointer-events-none disabled:opacity-40';

/** At most three page numbers, sliding to keep the current page in view. */
function pageWindow(page: number, pageCount: number): number[] {
  const size = Math.min(WINDOW_SIZE, pageCount);
  const start = Math.min(Math.max(1, page - Math.floor(size / 2)), pageCount - size + 1);

  return Array.from({ length: size }, (_, index) => start + index);
}

export interface PaginationProps {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  /** `numbered` shows Prev/1/2/3/Next, `compact` shows arrow buttons only. */
  variant?: 'numbered' | 'compact';
  className?: string;
}

export function Pagination({
  className,
  onPageChange,
  page,
  pageCount,
  variant = 'numbered',
}: PaginationProps): React.JSX.Element {
  const canPrevious = page > 1;
  const canNext = page < pageCount;

  if (variant === 'compact') {
    return (
      <nav aria-label="Pagination" className={cn('flex items-center gap-2', className)}>
        <button
          type="button"
          aria-label="Previous page"
          disabled={!canPrevious}
          onClick={() => onPageChange(page - 1)}
          className={cn(PAGER_CONTROL, 'p-2')}
        >
          <Icon src={chevronLeft} size={10} />
        </button>
        <button
          type="button"
          aria-label="Next page"
          disabled={!canNext}
          onClick={() => onPageChange(page + 1)}
          className={cn(PAGER_CONTROL, 'p-2')}
        >
          <Icon src={chevronRight} size={10} />
        </button>
      </nav>
    );
  }

  return (
    <nav aria-label="Pagination" className={cn('flex items-center gap-2 text-sm', className)}>
      <button
        type="button"
        disabled={!canPrevious}
        onClick={() => onPageChange(page - 1)}
        className={cn(PAGER_CONTROL, 'px-3 py-1.5 font-medium')}
      >
        Prev
      </button>
      {pageWindow(page, pageCount).map((entry) => (
        <button
          key={entry}
          type="button"
          aria-current={entry === page ? 'page' : undefined}
          onClick={() => onPageChange(entry)}
          className={cn(
            'min-w-9 rounded-lg border px-2.5 py-1.5 font-medium tabular-nums',
            'transition-all duration-200 ease-out',
            entry === page
              ? 'border-brand-500 bg-brand-500 text-white shadow-brand'
              : 'border-line-400 bg-white text-ink-600 hover:border-brand-200 hover:bg-brand-50 hover:text-brand-600',
          )}
        >
          {entry}
        </button>
      ))}
      <button
        type="button"
        disabled={!canNext}
        onClick={() => onPageChange(page + 1)}
        className={cn(PAGER_CONTROL, 'px-3 py-1.5 font-medium')}
      >
        Next
      </button>
    </nav>
  );
}

export interface TableFooterProps {
  page: number;
  pageSize: number;
  total: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  variant?: PaginationProps['variant'];
  className?: string;
}

/** `Showing 1 to 4 of 24 entries` + pagination, shared by every listing table. */
export function TableFooter({
  className,
  onPageChange,
  page,
  pageCount,
  pageSize,
  total,
  variant,
}: TableFooterProps): React.JSX.Element {
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-4 px-6 py-4 text-sm font-medium text-ink-800',
        className,
      )}
    >
      <p>{`Showing ${from} to ${to} of ${total} entries`}</p>
      <Pagination page={page} pageCount={pageCount} onPageChange={onPageChange} variant={variant} />
    </div>
  );
}
