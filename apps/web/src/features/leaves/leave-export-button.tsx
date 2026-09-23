import downloadIcon from '@/assets/icons/download.svg';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { exportsApi, type LeaveHistoryFilters } from '@/data/api';
import { useExport } from '@/lib/use-export';

export interface LeaveExportButtonProps {
  /** Exactly the filters behind whatever the button sits on, so the file matches the screen. */
  filters: LeaveHistoryFilters;
  /** What the button is offering to export, read out for anybody who cannot see where it sits. */
  describes: string;
}

/**
 * An export button with its own pending state and its own error.
 *
 * A component rather than a function returning JSX, and that is the point: the page now has
 * one of these per day as well as one for the whole history, and a single shared `useExport`
 * would grey out every button the moment any one of them was pressed, and would show one
 * card's failure under another's. Each button owning its own state is what keeps the three
 * or four of them independent.
 *
 * Every one of them says "Export CSV" on the face, because that is what it does; the name a
 * screen reader gets says which part of the history it covers, since "the fourth Export CSV
 * button" is not an answer.
 */
export function LeaveExportButton({
  describes,
  filters,
}: LeaveExportButtonProps): React.JSX.Element {
  const csv = useExport();

  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <Button
        variant="secondary"
        className="w-full rounded-lg sm:w-auto"
        aria-label={`Export ${describes} as CSV`}
        disabled={csv.isPending}
        onClick={() => {
          csv.run(() => exportsApi.leaveRequests(filters));
        }}
      >
        <Icon src={downloadIcon} size={14} />
        {csv.isPending ? 'Preparing…' : 'Export CSV'}
      </Button>

      {csv.error ? (
        <p role="alert" className="text-xs text-danger-500">
          {csv.error}
        </p>
      ) : null}
    </div>
  );
}
