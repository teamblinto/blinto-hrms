import { type FormEvent, useState } from 'react';

import downloadIcon from '@/assets/icons/download.svg';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Icon } from '@/components/ui/icon';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast-context';
import {
  useProposeLeaveCancellation,
  useCancelLeaveRequest,
  useLeaveTypes,
  useProposeLeaveChange,
  useRespondToLeaveProposal,
  useReviewLeaveRequest,
  useSetLeaveHandover,
  useUpdateLeaveRequest,
} from '@/data/queries';
import { exportsApi } from '@/data/api';
import type { LeaveRequest } from '@/data/types';
import { can } from '@/features/auth/permissions';
import { useCurrentUser } from '@/features/auth/session-context';
import { ApiError } from '@/lib/api-client';
import { formatLongDate } from '@/lib/format';
import { useExport } from '@/lib/use-export';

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

function describeDates(startDate: string, endDate: string): string {
  return startDate === endDate
    ? formatLongDate(startDate)
    : `${formatLongDate(startDate)} – ${formatLongDate(endDate)}`;
}

/**
 * One leave request, and what the reader may do about it.
 *
 * Three readers, three sets of controls, and they barely overlap:
 *
 * - **The employee** may edit or withdraw it while it waits, cancel it outright once it is
 *   approved -- needing nobody's agreement -- and answer whatever their manager or HR asked.
 * - **HR and the administrators** decide it: approve, which carries no note because there is
 *   nothing to say beyond yes; decline, which requires one; and, on leave already granted,
 *   ask the employee to cancel, which they may refuse.
 * - **The line manager** answers the handover and may suggest different dates. They decide
 *   nothing -- that moved to HR -- and they read everything their reports file.
 *
 * "Their manager" is decided from the request itself, which names who oversees it. The server
 * enforces every one of these; this only stops the interface offering a refused button.
 */
export function LeaveRequestDialog({
  onClose,
  request,
}: LeaveRequestDialogProps): React.JSX.Element {
  const user = useCurrentUser();
  const leaveTypes = useLeaveTypes();
  const updateRequest = useUpdateLeaveRequest();
  const cancelRequest = useCancelLeaveRequest();
  const setHandover = useSetLeaveHandover();
  const propose = useProposeLeaveChange();
  const respond = useRespondToLeaveProposal();
  const proposeCancel = useProposeLeaveCancellation();
  const review = useReviewLeaveRequest();
  const toast = useToast();
  const certificate = useExport();

  const isOwner = request.employeeId === user.id;
  /*
   * Their named manager, and nobody else. The handover and the suggested dates are theirs
   * whatever anybody else holds, and somebody with no manager named has nobody to hand over
   * to -- the question does not exist for them rather than falling to HR.
   */
  const isManager = request.manager?.id === user.id;
  /** Whoever decides leave: HR and the administrators. No longer the line manager. */
  const isApprover = can(user, 'leave:approve');
  const approved = request.status === 'approved';

  const editable = request.status === 'pending' && isOwner;
  const canCancelOwn = isOwner && (request.status === 'pending' || approved);
  /*
   * The manager's two controls, and only the manager's.
   *
   * Not on their own leave: somebody who is their own manager hands nothing over, and the
   * server refuses a suggestion made to oneself.
   */
  const manages = isManager && !isOwner && approved;
  /** HR asking the employee to give granted days back. A question, not a cancellation. */
  const mayAskCancel = isApprover && !isOwner && approved;
  /*
   * A request waiting on this reader's decision.
   *
   * The line manager sees it as news, with no buttons: they are told every request their
   * reports file, and the decision is HR's. The server would refuse them in any case.
   */
  const decides = isApprover && !isOwner && request.status === 'pending';
  const proposalPending = request.proposal?.outcome === 'PENDING';
  const cancelAsked = request.proposal?.kind === 'CANCEL';

  const [leaveTypeId, setLeaveTypeId] = useState(request.leaveTypeId);
  const [startDate, setStartDate] = useState(request.startDate);
  const [endDate, setEndDate] = useState(request.endDate);
  const [reason, setReason] = useState(request.reason);
  const [urgency, setUrgency] = useState(request.urgency);
  const [error, setError] = useState<string | null>(null);

  const [proposedStart, setProposedStart] = useState(request.startDate);
  const [proposedEnd, setProposedEnd] = useState(request.endDate);
  const [proposalNote, setProposalNote] = useState('');
  const [showProposal, setShowProposal] = useState(false);
  const [managerReason, setManagerReason] = useState('');
  const [showManagerCancel, setShowManagerCancel] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [showDecline, setShowDecline] = useState(false);
  /*
   * The handover answer as the manager has just given it, before the server has confirmed.
   *
   * The radio is otherwise bound to `request`, which is a snapshot the page captured when
   * the dialog was opened and never replaces -- so the dot did not move until the dialog was
   * closed and opened again, and clicking "Yes" looked like nothing had happened at all. This
   * holds the answer locally in the meantime, and is dropped again if the save fails so that
   * the control goes back to telling the truth rather than to a lie the reader chose.
   */
  const [handoverChoice, setHandoverChoice] = useState<boolean | null>(null);

  const busy =
    updateRequest.isPending ||
    cancelRequest.isPending ||
    setHandover.isPending ||
    propose.isPending ||
    respond.isPending ||
    proposeCancel.isPending ||
    review.isPending;

  /** What the radios show: the answer just given, or the one the request arrived with. */
  const handoverDone = handoverChoice ?? request.handover?.done ?? false;
  /*
   * Everything else locks the handover, but saving the handover itself does not.
   *
   * The answer is already on screen by then, and greying the control out at that exact
   * moment is what makes a click read as having missed.
   */
  const handoverBusy = busy && !setHandover.isPending;

  function fail(fallback: string, title: string, cause: unknown): void {
    const message = cause instanceof ApiError ? cause.message : fallback;
    setError(message);
    toast.error(title, { description: message });
  }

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
        description: 'The dates and reason your manager will see are the ones you just saved.',
      });
    } catch (cause) {
      fail('Could not save the request.', 'Changes not saved', cause);
    }
  }

  async function handleCancelOwn(): Promise<void> {
    setError(null);

    try {
      await cancelRequest.mutateAsync(request.id);
      onClose();
      toast.success(approved ? 'Leave cancelled' : 'Leave request withdrawn', {
        description: approved
          ? 'The days are back on your balance and your manager has been told.'
          : 'The days are back on your balance and it is out of the queue.',
      });
    } catch (cause) {
      fail('Could not cancel this leave.', 'Not cancelled', cause);
    }
  }

  async function handleHandover(done: boolean): Promise<void> {
    setError(null);
    // On screen before the request leaves: see `handoverChoice`.
    setHandoverChoice(done);

    try {
      await setHandover.mutateAsync({ id: request.id, done });
      toast.success(done ? 'Handover confirmed' : 'Handover marked as missing', {
        description: done
          ? 'The ten points come back on their leave score.'
          : 'It costs ten points on their leave score until it is confirmed.',
      });
    } catch (cause) {
      setHandoverChoice(null);
      fail('Could not record the handover.', 'Not recorded', cause);
    }
  }

  async function handlePropose(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    try {
      await propose.mutateAsync({
        id: request.id,
        body: {
          startDate: proposedStart,
          endDate: proposedEnd,
          ...(proposalNote.trim() ? { note: proposalNote.trim() } : {}),
        },
      });
      onClose();
      toast.success('New dates suggested', {
        description: `${request.employeeName} has been asked. Nothing moves until they accept.`,
      });
    } catch (cause) {
      fail('Could not suggest new dates.', 'Not suggested', cause);
    }
  }

  async function handleRespond(accepted: boolean): Promise<void> {
    setError(null);

    try {
      await respond.mutateAsync({ id: request.id, accepted });
      onClose();

      if (cancelAsked) {
        toast.success(accepted ? 'Leave cancelled' : 'Leave kept', {
          description: accepted
            ? 'The days are back on your balance and your manager has been told.'
            : 'Your leave stays exactly as it was approved, and your manager has been told.',
        });
        return;
      }

      toast.success(accepted ? 'Leave moved' : 'Suggestion declined', {
        description: accepted
          ? 'Your leave is on the new dates and your balance has been recalculated.'
          : 'Your leave stays exactly as it was approved.',
      });
    } catch (cause) {
      fail('Could not answer the suggestion.', 'Not answered', cause);
    }
  }

  async function handleManagerCancel(): Promise<void> {
    setError(null);

    try {
      await proposeCancel.mutateAsync({ id: request.id, reason: managerReason.trim() });
      onClose();
      toast.success('Cancellation requested', {
        description: `${request.employeeName} has been asked. Their leave stands until they agree.`,
      });
    } catch (cause) {
      fail('Could not ask them to cancel.', 'Not asked', cause);
    }
  }

  async function handleDecide(decision: 'approve' | 'reject'): Promise<void> {
    setError(null);

    try {
      await review.mutateAsync({
        id: request.id,
        decision,
        // Approving carries nothing: the decision is the whole of it.
        ...(decision === 'reject' ? { comment: declineReason.trim() } : {}),
      });
      onClose();
      toast.success(decision === 'approve' ? 'Leave approved' : 'Leave declined', {
        description: `${request.employeeName} has been told.`,
      });
    } catch (cause) {
      fail('Could not record the decision.', 'Not decided', cause);
    }
  }

  const description = editable
    ? 'Still awaiting a decision, so it can be corrected or withdrawn.'
    : isOwner && approved && proposalPending
      ? cancelAsked
        ? 'Approved — and your manager has asked you to cancel it.'
        : 'Approved — and your manager has suggested different dates.'
      : isOwner && approved
        ? 'Approved. You can cancel it at any time; the days come straight back.'
        : manages
          ? 'Approved. As their manager you can confirm the handover and suggest other dates.'
          : isOwner
            ? 'Already decided, so it is shown as it stands.'
            : decides
              ? 'Waiting on your decision.'
              : request.status === 'pending'
                ? 'Waiting on HR to decide. Shown here so you know it was asked for.'
                : 'Read-only, and already decided.';

  return (
    <Modal
      open
      onClose={onClose}
      title={editable ? 'Edit Leave Request' : 'Leave Request'}
      description={description}
      size="md"
      footer={
        editable ? (
          <>
            <Button variant="secondary" disabled={busy} onClick={() => void handleCancelOwn()}>
              Withdraw Request
            </Button>
            <Button type="submit" form="leave-request-form" disabled={busy}>
              {updateRequest.isPending ? 'Saving…' : 'Save Changes'}
            </Button>
          </>
        ) : canCancelOwn && approved ? (
          <>
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Close
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => void handleCancelOwn()}>
              {cancelRequest.isPending ? 'Cancelling…' : 'Cancel leave'}
            </Button>
          </>
        ) : decides ? (
          <>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => setShowDecline((current) => !current)}
            >
              Decline
            </Button>
            <Button disabled={busy} onClick={() => void handleDecide('approve')}>
              {review.isPending ? 'Saving…' : 'Approve'}
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>Close</Button>
        )
      }
    >
      {/*
        The manager's suggestion, for the person it was made to.

        Above everything else because it is the one thing on this screen waiting on them. Both
        answers are offered as plainly as the buttons on a request, and declining is not
        rude -- the leave was already approved, and staying put is the default.
      */}
      {isOwner && proposalPending && request.proposal ? (
        <div className="mb-5 rounded-xl border border-brand-100 bg-brand-50 px-4 py-3.5">
          <p className="text-sm font-semibold text-brand-650">
            {cancelAsked
              ? `${request.proposal.proposedBy ?? 'Your manager'} asked you to cancel this leave`
              : `${request.proposal.proposedBy ?? 'Your manager'} suggested moving this to ${describeProposedDates(request.proposal)}`}
          </p>
          {request.proposal.note ? (
            <p className="mt-1 text-sm text-ink-700">{request.proposal.note}</p>
          ) : null}
          <p className="mt-1 text-xs text-ink-500">
            {cancelAsked
              ? 'Your leave stands until you agree. Cancelling gives the days straight back.'
              : 'Your leave stays on its current dates until you accept.'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={cancelAsked ? 'danger' : 'primary'}
              disabled={busy}
              onClick={() => void handleRespond(true)}
            >
              {cancelAsked ? 'Agree and cancel' : 'Accept new dates'}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void handleRespond(false)}
            >
              {cancelAsked ? 'Keep my leave' : 'Keep my dates'}
            </Button>
          </div>
        </div>
      ) : null}

      {/* What became of the question, for whoever asked it. */}
      {request.proposal && request.proposal.outcome !== 'PENDING' ? (
        <div className="mb-5 rounded-xl border border-line-300 bg-surface-subtle px-4 py-3.5">
          <p className="text-sm font-semibold text-ink-800">
            {cancelAsked
              ? request.proposal.outcome === 'ACCEPTED'
                ? `Cancelled at ${request.proposal.proposedBy ?? 'the manager'}’s request, with ${isOwner ? 'your' : `${request.employeeName}’s`} agreement`
                : `${isOwner ? 'You' : request.employeeName} kept the leave when ${request.proposal.proposedBy ?? 'the manager'} asked to cancel it`
              : request.proposal.outcome === 'ACCEPTED'
                ? `Moved to ${describeProposedDates(request.proposal)} at ${request.proposal.proposedBy ?? 'the manager'}’s suggestion`
                : `${isOwner ? 'You' : request.employeeName} declined moving it to ${describeProposedDates(request.proposal)}`}
          </p>
        </div>
      ) : null}

      {/* A question still waiting, for the manager who asked it. */}
      {!isOwner && proposalPending && request.proposal ? (
        <div className="mb-5 rounded-xl border border-warning-100 bg-warning-50 px-4 py-3.5">
          <p className="text-sm font-semibold text-warning-900">
            {cancelAsked
              ? `Waiting on ${request.employeeName}: you asked them to cancel this leave`
              : `Waiting on ${request.employeeName}: you suggested ${describeProposedDates(request.proposal)}`}
          </p>
        </div>
      ) : null}

      {request.status === 'cancellation-requested' ? (
        <div className="mb-5 rounded-xl border border-warning-100 bg-warning-50 px-4 py-3.5">
          <p className="text-sm font-semibold text-warning-900">Cancellation requested</p>
          <p className="mt-1 text-sm text-warning-900/80">
            Asked before cancellations became immediate, and still waiting on a decision from Team
            Operations.
          </p>
        </div>
      ) : null}

      {request.status === 'withdrawn' && request.cancellation?.reviewedBy ? (
        <div className="mb-5 rounded-xl border border-line-300 bg-surface-subtle px-4 py-3.5">
          <p className="text-sm font-semibold text-ink-800">
            {`Cancelled by ${request.cancellation.reviewedBy}`}
          </p>
          {request.cancellation.comment ? (
            <p className="mt-1 text-sm text-ink-500">{request.cancellation.comment}</p>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="mb-5 rounded-lg bg-danger-50 px-4 py-3 text-base text-danger-700"
        >
          {error}
        </p>
      ) : null}

      {/* A refusal needs a reason -- the server requires one -- so the field opens first. */}
      {decides && showDecline ? (
        <div className="mb-5 flex flex-col gap-3 rounded-xl bg-danger-50 p-4">
          <Field label="Why it is declined" required>
            {(props) => (
              <Textarea
                {...props}
                required
                rows={2}
                maxLength={200}
                placeholder="e.g. Two people are already away that week."
                value={declineReason}
                onChange={(event) => setDeclineReason(event.target.value)}
              />
            )}
          </Field>
          <div className="flex justify-end">
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={busy || !declineReason.trim()}
              onClick={() => void handleDecide('reject')}
            >
              {review.isPending ? 'Declining…' : 'Decline request'}
            </Button>
          </div>
        </div>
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

          {request.outOfPolicyReason ? (
            <p className="rounded-lg bg-warning-50 px-3 py-2 text-sm text-warning-900">
              {`Filed outside the notice policy: ${request.outOfPolicyReason} It goes to your manager to decide.`}
            </p>
          ) : null}

          <p className="text-sm text-ink-400">
            The days held against your balance are recalculated when you save; weekends and holidays
            inside the range are not charged.
          </p>
        </form>
      ) : (
        <dl className="flex flex-col gap-4">
          {isOwner ? null : <Row term="Employee">{request.employeeName}</Row>}
          <Row term="Status">
            <span className="flex flex-wrap items-center gap-2">
              <LeaveStatusBadge status={request.status} />
              {request.autoApproved ? <Badge tone="brand">Approved by policy</Badge> : null}
            </span>
          </Row>
          <Row term="Leave type">{request.label}</Row>
          <Row term="Dates">{describeDates(request.startDate, request.endDate)}</Row>
          <Row term="Days charged">
            {`${String(request.durationDays)} ${request.durationDays === 1 ? 'day' : 'days'}`}
          </Row>
          <Row term="Applied on">{formatLongDate(request.appliedOn)}</Row>
          <Row term="Reason">{request.reason}</Row>

          {/*
            Which rule the request missed, in a sentence.

            Shown to the employee and to the manager alike, because it is the answer to both
            of their questions: why this one needs a decision, and what to do differently
            next time. It also names the ten points it costs, which is not a threat but the
            same arithmetic the score card shows.
          */}
          {request.policyVerdict === 'OUT_OF_POLICY' ? (
            <Row term="Notice policy">
              <span className="block rounded-lg bg-warning-50 px-3 py-2 text-warning-900">
                {request.outOfPolicyReason ?? 'Filed with less notice than the policy asks.'}
                {' Counts as a late request on the leave score.'}
              </span>
            </Row>
          ) : null}

          {isOwner && request.manager ? (
            <Row term="Your manager">{request.manager.name}</Row>
          ) : null}

          {request.reviewComment ? (
            <Row
              term={
                request.status === 'rejected' ? 'Why it was declined' : 'Note from the reviewer'
              }
            >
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

          {request.reviewedBy || (request.reviewedAt && !request.autoApproved) ? (
            <Row term="Decided by">
              {[request.reviewedBy, request.reviewedAt ? formatLongDate(request.reviewedAt) : null]
                .filter(Boolean)
                .join(' · ')}
            </Row>
          ) : null}

          {/*
            The handover, as a fact for the employee and a question for the manager.

            Read-only for the employee: it is the manager's to answer, and the card that
            deducts for it says whose answer it is. For the manager it is two radio buttons
            rather than a checkbox, because "No" is an answer and an unticked box is not.
          */}
          {request.handover ? (
            <Row term="Work handed over">
              {manages ? (
                <fieldset className="flex flex-wrap gap-4" disabled={handoverBusy}>
                  <legend className="sr-only">Was the work handed over?</legend>
                  <label className="flex items-center gap-2 text-base text-ink-800">
                    <input
                      type="radio"
                      name="handover"
                      className="size-4 accent-brand-500"
                      checked={handoverDone}
                      onChange={() => void handleHandover(true)}
                    />
                    Yes
                  </label>
                  <label className="flex items-center gap-2 text-base text-ink-800">
                    <input
                      type="radio"
                      name="handover"
                      className="size-4 accent-brand-500"
                      checked={!handoverDone}
                      onChange={() => void handleHandover(false)}
                    />
                    No
                  </label>
                  <span className="basis-full text-xs text-ink-400">
                    “No” costs them ten points on their leave score until you confirm it.
                  </span>
                </fieldset>
              ) : (
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone={request.handover.done ? 'success' : 'warning'}>
                    {request.handover.done ? 'Confirmed' : 'Not confirmed'}
                  </Badge>
                  <span className="text-sm text-ink-400">
                    {request.handover.done && request.handover.markedBy
                      ? `by ${request.handover.markedBy}`
                      : request.handover.done
                        ? null
                        : `${request.manager?.name ?? 'Your manager'} marks this`}
                  </span>
                </span>
              )}
            </Row>
          ) : null}
        </dl>
      )}

      {/*
        The certificate, offered to whoever can already read the request -- the employee whose
        leave it is, their manager, HR. It is a statement of something the company has already
        decided, not a decision of its own, so nothing here gates it further than the dialog
        does; the server applies the same rule again on the way out.

        Only on approved leave, and not while a cancellation is outstanding: a letter saying
        the company has no objection is the wrong thing to hand somebody in the hours before
        the company withdraws it.
      */}
      {approved ? (
        <div className="mt-5 flex flex-col gap-3 border-t border-line-300 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink-800">No Objection Certificate</p>
              <p className="text-xs text-ink-400">
                A one-page letter recording this leave. Draft until the company seal and signature
                are applied.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={certificate.isPending}
              onClick={() => {
                certificate.run(() => exportsApi.leaveNoc(request.id));
              }}
            >
              <Icon src={downloadIcon} size={14} />
              {certificate.isPending ? 'Preparing…' : 'Download NOC'}
            </Button>
          </div>

          {certificate.error ? (
            <p role="alert" className="text-sm text-danger-500">
              {certificate.error}
            </p>
          ) : null}
        </div>
      ) : null}

      {/* The powers that are not a decision, each behind a button so the dialog is not a wall. */}
      {manages || mayAskCancel ? (
        <div className="mt-5 flex flex-col gap-4 border-t border-line-300 pt-5">
          {showProposal ? (
            <form
              onSubmit={(event) => void handlePropose(event)}
              className="flex flex-col gap-4 rounded-xl bg-surface-subtle p-4"
            >
              <p className="text-sm font-semibold text-ink-800">Suggest different dates</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Start Date">
                  {(props) => (
                    <Input
                      {...props}
                      type="date"
                      required
                      min={today()}
                      value={proposedStart}
                      onChange={(event) => setProposedStart(event.target.value)}
                    />
                  )}
                </Field>
                <Field label="End Date">
                  {(props) => (
                    <Input
                      {...props}
                      type="date"
                      required
                      min={proposedStart || today()}
                      value={proposedEnd}
                      onChange={(event) => setProposedEnd(event.target.value)}
                    />
                  )}
                </Field>
              </div>
              <Field label="Why" hint="Optional. Shown to them with the suggestion.">
                {(props) => (
                  <Textarea
                    {...props}
                    rows={2}
                    maxLength={200}
                    value={proposalNote}
                    onChange={(event) => setProposalNote(event.target.value)}
                  />
                )}
              </Field>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => setShowProposal(false)}
                >
                  Never mind
                </Button>
                <Button type="submit" size="sm" disabled={busy}>
                  {propose.isPending ? 'Sending…' : 'Send suggestion'}
                </Button>
              </div>
            </form>
          ) : showManagerCancel ? (
            <div className="flex flex-col gap-4 rounded-xl bg-danger-50 p-4">
              <p className="text-sm font-semibold text-danger-700">Ask them to cancel this leave</p>
              <p className="text-xs text-danger-700/80">
                Their leave stands until they agree. They can say no.
              </p>
              <Field label="Tell them why" required>
                {(props) => (
                  <Textarea
                    {...props}
                    required
                    rows={2}
                    maxLength={200}
                    placeholder="e.g. We need you for the audit that week."
                    value={managerReason}
                    onChange={(event) => setManagerReason(event.target.value)}
                  />
                )}
              </Field>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => setShowManagerCancel(false)}
                >
                  Keep it
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  disabled={busy || !managerReason.trim()}
                  onClick={() => void handleManagerCancel()}
                >
                  {proposeCancel.isPending ? 'Asking…' : 'Ask them to cancel'}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {manages ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busy || proposalPending}
                  onClick={() => setShowProposal(true)}
                >
                  Suggest different dates
                </Button>
              ) : null}
              {mayAskCancel ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busy || proposalPending}
                  onClick={() => setShowManagerCancel(true)}
                >
                  Ask to cancel this leave
                </Button>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </Modal>
  );
}

/** The dates a change proposes. A cancellation proposes none, and never reaches this. */
function describeProposedDates(proposal: {
  startDate: string | null;
  endDate: string | null;
}): string {
  return describeDates(proposal.startDate ?? '', proposal.endDate ?? '');
}

function Row({ children, term }: { children: React.ReactNode; term: string }): React.JSX.Element {
  return (
    <div className="grid gap-1 sm:grid-cols-[140px_1fr] sm:gap-4">
      <dt className="text-base text-ink-400">{term}</dt>
      <dd className="text-base text-ink-800">{children}</dd>
    </div>
  );
}
