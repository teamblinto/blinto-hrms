import { EnumBadge } from '@/components/ui/enum-badge';
import type { RequestStatus } from '@/data/types';

/**
 * A leave decision, as a pill.
 *
 * Thin on purpose: it exists only to widen the client's lower-cased status back to the
 * persisted form the shared badge keys on. Colour and wording live in one table with every
 * other enum, which is what stops `Rejected` being red in this table and grey in the next.
 */
export function LeaveStatusBadge({ status }: { status: RequestStatus }): React.JSX.Element {
  return <EnumBadge value={status} dot />;
}
