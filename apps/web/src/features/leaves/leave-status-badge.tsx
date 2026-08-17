import { Badge, type BadgeTone } from '@/components/ui/badge';
import type { RequestStatus } from '@/data/types';

const TONE: Record<RequestStatus, BadgeTone> = {
  approved: 'success',
  pending: 'warning',
  rejected: 'danger',
};

const LABEL: Record<RequestStatus, string> = {
  approved: 'Approved',
  pending: 'Pending',
  rejected: 'Rejected',
};

export function LeaveStatusBadge({ status }: { status: RequestStatus }): React.JSX.Element {
  return <Badge tone={TONE[status]}>{LABEL[status]}</Badge>;
}
