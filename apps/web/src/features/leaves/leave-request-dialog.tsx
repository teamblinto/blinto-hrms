import { type FormEvent, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast-context';
import { useCancelLeaveRequest, useLeaveTypes, useUpdateLeaveRequest } from '@/data/queries';
import type { LeaveRequest } from '@/data/types';
import { useCurrentUser } from '@/features/auth/session-context';
import { ApiError } from '@/lib/api-client';
import { formatLongDate } from '@/lib/format';

import { LeaveStatusBadge } from './leave-status-badge';

export interface LeaveRequestDialogProps {
  request: LeaveRequest;
  onClose: () => void;
}

/** Today as `YYYY-MM-DD`; leave is applied for, never backdated. */
function today(): string {
  const now = new Date();
  const pad = (part: number): string => String(part).padStart(2, '0');

  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * One leave request, editable only by the person who filed it and only while it is still
 * awaiting a decision.
 *
 * Two separate conditions, and both matter. An approved or rejected request is read-only
 * because changing the dates after HR has ruled on it would silently alter what was
 * decided, and the balance has already moved. Somebody else's request is read-only because
 * amending a colleague's application is not a manager's job -- approving or declining it is,
 * and that happens on Team Operations. The API enforces the same rule, so this only stops
 * the interface offering a form that would be refused.
 */
export function LeaveRequestDialog({
  onClose,
  request,
}: LeaveRequestDialogProps): React.JSX.Element {
  const leaveTypes = useLeaveTypes();
  const updateRequest = useUpdateLeaveRequest();
  const cancelRequest = useCancelLeaveRequest();

  const isOwner = request.employeeId === useCurrentUser().id;
  const editable = request.status === 'pending' && isOwner;

  const [leaveTypeId, setLeaveTypeId] = useState(request.leaveTypeId);
  const [startDate, setStartDate] = useState(request.startDate);
  const [endDate, setEndDate] = useState(request.endDate);
  const [reason, setReason] = useState(request.reason);
  const [urgency, setUrgency] = useState(request.urgency);
  const [error, setError] = useState<string | null>(null);

  const toast = useToast();
  const busy = updateRequest.isPending || cancelRequest.isPending;

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    try {
      await updateRequest.mutateAsync({
        id: request.id,
        body: {
          leaveTypeId,
          startDate,
          endDate,
          reason,
          urgency: urgency === 'emergency' ? 'EMERGENCY' : 'REGULAR',
        },
      });
      onClose();
      toast.success('Leave request updated', {
        description: 'The dates and reason HR will see are the ones you just saved.',
      });
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not save the request.';
      setError(message);
      toast.error('Changes not saved', { description: message });
    }
  }

  async function handleCancel(): Promise<void> {
    setError(null);

    try {
      await cancelRequest.mutateAsync(request.id);
      onClose();
      toast.success('Leave request withdrawn', {
        description: 'The days are back on your balance and HR no longer sees it.',
      });
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not withdraw the request.';
      setError(message);
      toast.error('Not withdrawn', { description: message });
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={editable ? 'Edit Leave Request' : 'Leave Request'}
      /*
       * What the reader can do about it, which is not the same sentence for everybody.
       *
       * The four cases are real: your own pending request can be edited or withdrawn; your
       * own decided one cannot; somebody else's pending request is decided in Team
       * Operations; and somebody else's decided one is simply a record. That last case is
       * the one the leave history opens, and it used to be told to go and approve something
       * that had already been approved.
       */
      description={
        editable
          ? 'Still awaiting a decision, so it can be corrected or withdrawn.'
          : isOwner
            ? 'Already decided, so it is shown as it stands.'
            : request.status === 'pending'
              ? 'Read-only. Approve or decline it from Team Operations.'
              : 'Read-only, and already decided.'
      }
      size="md"
      footer={
        editable ? (
          <>
            <Button variant="secondary" disabled={busy} onClick={() => void handleCancel()}>
              Withdraw Request
            </Button>
            <Button type="submit" form="leave-request-form" disabled={busy}>
              {updateRequest.isPending ? 'Saving…' : 'Save Changes'}
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>Close</Button>
        )
      }
    >
      {error ? (
        <p
          role="alert"
          className="mb-5 rounded-lg bg-danger-50 px-4 py-3 text-base text-danger-700"
        >
          {error}
        </p>
      ) : null}

      {editable ? (
        <form
          id="leave-request-form"
          onSubmit={(event) => void handleSubmit(event)}
          className="flex flex-col gap-5"
        >
          <Field label="Leave Type">
            {(props) => (
              <Select
                {...props}
                required
                options={(leaveTypes.data ?? []).map((type) => ({
                  label: type.name,
                  value: type.id,
                }))}
                value={leaveTypeId}
                onChange={(event) => setLeaveTypeId(event.target.value)}
              />
            )}
          </Field>

          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Start Date">
              {(props) => (
                <Input
                  {...props}
                  type="date"
                  required
                  min={today()}
                  value={startDate}
                  onChange={(event) => setStartDate(event.target.value)}
                />
              )}
            </Field>
            <Field label="End Date">
              {(props) => (
                <Input
                  {...props}
                  type="date"
                  required
                  min={startDate || today()}
                  value={endDate}
                  onChange={(event) => setEndDate(event.target.value)}
                />
              )}
            </Field>
          </div>

          <Field label="Urgency">
            {(props) => (
              <Select
                {...props}
                options={[
                  { label: 'Regular', value: 'regular' },
                  { label: 'Emergency', value: 'emergency' },
                ]}
                value={urgency}
                onChange={(event) => setUrgency(event.target.value as LeaveRequest['urgency'])}
              />
            )}
          </Field>

          <Field label="Reason / Description">
            {(props) => (
              <Textarea
                {...props}
                required
                rows={3}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            )}
          </Field>

          <p className="text-sm text-ink-400">
            The days held against your balance are recalculated when you save; weekends and holidays
            inside the range are not charged.
          </p>
        </form>
      ) : (
        <dl className="flex flex-col gap-4">
          {/*
            Whose leave this is, for anybody but them.
            Omitted on your own, where a row reading your own name back at you is noise.
          */}
          {isOwner ? null : <Row term="Employee">{request.employeeName}</Row>}
          <Row term="Status">
            <LeaveStatusBadge status={request.status} />
          </Row>
          <Row term="Leave type">{request.label}</Row>
          <Row term="Dates">
            {request.startDate === request.endDate
              ? formatLongDate(request.startDate)
              : `${formatLongDate(request.startDate)} – ${formatLongDate(request.endDate)}`}
          </Row>
          <Row term="Days charged">
            {`${String(request.durationDays)} ${request.durationDays === 1 ? 'day' : 'days'}`}
          </Row>
          <Row term="Applied on">{formatLongDate(request.appliedOn)}</Row>
          <Row term="Reason">{request.reason}</Row>

          {/*
            The decision, in the reviewer's own words.

            This is the half of the exchange that was missing. The server requires a comment
            to decline a request -- so there is always something to read -- and the client
            was discarding it, which left somebody looking at the word Rejected with no way
            to find out what to do about it. Shown for an approval too when one was written,
            since a condition attached to a yes matters as much as a reason for a no.
          */}
          {request.reviewComment ? (
            <Row term={request.status === 'rejected' ? 'Why it was declined' : 'Note from HR'}>
              <span
                className={
                  request.status === 'rejected'
                    ? 'block rounded-lg bg-danger-50 px-3 py-2 text-danger-700'
                    : 'block rounded-lg bg-surface-subtle px-3 py-2 text-ink-700'
                }
              >
                {request.reviewComment}
              </span>
            </Row>
          ) : null}

          {request.reviewedBy || request.reviewedAt ? (
            <Row term="Decided by">
              {[request.reviewedBy, request.reviewedAt ? formatLongDate(request.reviewedAt) : null]
                .filter(Boolean)
                .join(' · ')}
            </Row>
          ) : null}
        </dl>
      )}
    </Modal>
  );
}

function Row({ children, term }: { children: React.ReactNode; term: string }): React.JSX.Element {
  return (
    <div className="grid gap-1 sm:grid-cols-[140px_1fr] sm:gap-4">
      <dt className="text-base text-ink-400">{term}</dt>
      <dd className="text-base text-ink-800">{children}</dd>
    </div>
  );
}
