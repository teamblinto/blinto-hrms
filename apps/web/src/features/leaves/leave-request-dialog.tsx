import { type FormEvent, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast-context';
import {
  useProposeLeaveCancellation,
  useCancelLeaveRequest,
  useLeaveTypes,
  useProposeLeaveChange,
  useRequestConflicts,
  useRespondToLeaveProposal,
  useReviewLeaveRequest,
  useUpdateLeaveRequest,
} from '@/data/queries';
import type { LeaveRequest } from '@/data/types';
import { can } from '@/features/auth/permissions';
import { useCurrentUser } from '@/features/auth/session-context';
import { ApiError } from '@/lib/api-client';
import { formatLongDate } from '@/lib/format';

import { describeDuration, halfDayLabel } from './leave-duration';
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
 *   All of that only until the leave starts: from then on it is history and read-only.
 * - **HR and the administrators** decide it: approve -- seeing first any team-mate already
 *   away on those dates, and authorising an explicit exception if they still want to --
 *   decline, which requires a reason; and, on leave already granted, ask the employee to
 *   cancel, which they may refuse.
 * - **The line manager** may suggest different dates. They decide nothing -- that is HR's --
 *   and they read everything their reports file.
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
  const propose = useProposeLeaveChange();
  const respond = useRespondToLeaveProposal();
  const proposeCancel = useProposeLeaveCancellation();
  const review = useReviewLeaveRequest();
  const toast = useToast();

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
  /*
   * Nothing about leave that has started can change: its first days already happened. The
   * server refuses all of it anyway; this only stops the dialog offering a refused button.
   */
  const open = request.lockState === 'OPEN';
  const historical = request.lockState === 'HISTORICAL';

  const editable = request.status === 'pending' && isOwner && open;
  const canCancelOwn = isOwner && open && (request.status === 'pending' || approved);
  /*
   * The manager's two controls, and only the manager's.
   *
   * Not on their own leave: somebody who is their own manager hands nothing over, and the
   * server refuses a suggestion made to oneself.
   */
  const manages = isManager && !isOwner && approved && open;
  /** HR asking the employee to give granted days back. A question, not a cancellation. */
  const mayAskCancel = isApprover && !isOwner && approved && open;
  /*
   * A request waiting on this reader's decision.
   *
   * The line manager sees it as news, with no buttons: they are told every request their
   * reports file, and the decision is HR's. The server would refuse them in any case.
   */
  const decides = isApprover && !isOwner && request.status === 'pending' && !historical;
  const proposalPending = request.proposal?.outcome === 'PENDING';
  const cancelAsked = request.proposal?.kind === 'CANCEL';

  const [leaveTypeId, setLeaveTypeId] = useState(request.leaveTypeId);
  const [startDate, setStartDate] = useState(request.startDate);
  const [endDate, setEndDate] = useState(request.endDate);
  const [reason, setReason] = useState(request.reason);
  const [urgency, setUrgency] = useState(request.urgency);
  const [durationType, setDurationType] = useState(request.durationType);
  const [halfDayPeriod, setHalfDayPeriod] = useState(request.halfDayPeriod ?? 'FIRST_HALF');
  const [error, setError] = useState<string | null>(null);
  /** Whether HR has chosen to approve past the team capacity rule, and why. */
  const [overriding, setOverriding] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');

  /*
   * The team conflicts this request is part of, for whoever decides it: who else in the team
   * is approved or waiting on the same dates. Asked only when there is a decision to make.
   */
  const conflicts = useRequestConflicts(request.id, decides);
  const clashes = (conflicts.data ?? []).flatMap((group) =>
    group.requests
      .filter(
        (entry) =>
          entry.requestId !== request.id &&
          (entry.status === 'APPROVED' || entry.status === 'PENDING'),
      )
      .map((entry) => ({ ...entry, teamName: group.teamName, dates: group.dates })),
  );
  const approvedClash = clashes.some((entry) => entry.status === 'APPROVED');
  const selectedType = (leaveTypes.data ?? []).find((type) => type.id === leaveTypeId);
  const halfDayAllowed = selectedType?.halfDayFundingOrder != null;

  const [proposedStart, setProposedStart] = useState(request.startDate);
  const [proposedEnd, setProposedEnd] = useState(request.endDate);
  const [proposalNote, setProposalNote] = useState('');
  const [showProposal, setShowProposal] = useState(false);
  const [managerReason, setManagerReason] = useState('');
  const [showManagerCancel, setShowManagerCancel] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [showDecline, setShowDecline] = useState(false);
  const busy =
    updateRequest.isPending ||
    cancelRequest.isPending ||
    propose.isPending ||
    respond.isPending ||
    proposeCancel.isPending ||
    review.isPending;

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
          endDate: durationType === 'HALF_DAY' && halfDayAllowed ? startDate : endDate,
          reason,
          urgency: urgency === 'emergency' ? 'EMERGENCY' : 'REGULAR',
          durationType: halfDayAllowed ? durationType : 'FULL_DAY',
          halfDayPeriod: durationType === 'HALF_DAY' && halfDayAllowed ? halfDayPeriod : null,
        },
      });
      onClose();
      toast.success('Leave request updated', {
        description: 'It is still waiting for HR, with the dates and reason you just saved.',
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
          ? 'The days are back on your balance, and your manager and HR have been told.'
          : 'The days are back on your balance and it is out of the queue.',
      });
    } catch (cause) {
      fail('Could not cancel this leave.', 'Not cancelled', cause);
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
        ...(decision === 'reject' ? { comment: declineReason.trim() } : {}),
        // An exception is only ever sent when HR ticked it and gave a reason.
        ...(decision === 'approve' && overriding
          ? { overrideTeamCapacity: true, overrideReason: overrideReason.trim() }
          : {}),
      });
      onClose();
      toast.success(decision === 'approve' ? 'Leave approved' : 'Leave declined', {
        description:
          decision === 'approve'
            ? `${request.employeeName} has been told, and the days are deducted from ${request.chargedLeaveTypeName} once.`
            : `${request.employeeName} has been told, with your reason.`,
      });
    } catch (cause) {
      // A team-mate approved on these dates: offer the explicit exception rather than a dead end.
      if (cause instanceof ApiError && cause.code === 'TEAM_CAPACITY_REACHED') {
        setOverriding(true);
      }

      fail('Could not record the decision.', 'Not decided', cause);
    }
  }

  const description = historical
    ? 'This leave is in the past, so it is read-only. It stays in the history as it is.'
    : request.lockState === 'IN_PROGRESS' && (isOwner || isManager)
      ? 'This leave has already started, so it can no longer be changed or cancelled.'
      : editable
        ? 'Still awaiting HR’s decision, so it can be corrected or withdrawn.'
        : isOwner && approved && proposalPending
          ? cancelAsked
            ? 'Approved — and your manager has asked you to cancel it.'
            : 'Approved — and your manager has suggested different dates.'
          : isOwner && approved
            ? 'Approved. You can cancel it until it starts; the days come straight back.'
            : manages
              ? 'Approved. As their manager you can suggest other dates.'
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
            <Button
              disabled={
                busy || (overriding && !overrideReason.trim()) || (approvedClash && !overriding)
              }
              onClick={() => void handleDecide('approve')}
            >
              {review.isPending ? 'Saving…' : overriding ? 'Approve with exception' : 'Approve'}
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

      {/*
        Who else in the team is away on these dates, before HR decides.

        HR never has to know who sits in which team: the server groups the clash, and this lists
        it. With somebody already approved, approval needs an explicit exception and a reason --
        the button stays disabled until both are given.
      */}
      {decides && clashes.length > 0 ? (
        <div
          className="mb-5 rounded-xl border border-warning-100 bg-warning-50 px-4 py-3.5"
          data-testid="team-conflict-panel"
        >
          <p className="text-sm font-semibold text-warning-900">
            {`Team conflict in ${clashes[0]?.teamName ?? 'the team'}`}
          </p>
          <ul className="mt-2 flex flex-col gap-1 text-sm text-warning-900">
            {clashes.map((entry) => (
              <li key={entry.requestId} className="flex flex-wrap items-center gap-2">
                <strong>{entry.employee.fullName}</strong>
                <Badge tone={entry.status === 'APPROVED' ? 'success' : 'warning'}>
                  {entry.status === 'APPROVED' ? 'Approved' : 'Pending'}
                </Badge>
                <span>
                  {`${entry.leaveTypeName} · ${
                    entry.durationType === 'HALF_DAY'
                      ? halfDayLabel(entry.halfDayPeriod)
                      : `${String(entry.requestedDays)} ${entry.requestedDays === 1 ? 'day' : 'days'}`
                  } · ${describeDates(entry.startDate, entry.endDate)}`}
                </span>
              </li>
            ))}
          </ul>
          {approvedClash ? (
            <div className="mt-3 flex flex-col gap-2 border-t border-warning-100 pt-3">
              <p className="text-xs text-warning-900/80">
                Only one member of a team may be on approved leave at a time. Approving this one too
                needs an exception you authorise, which is recorded with your name and reason.
              </p>
              <label className="flex items-center gap-2 text-sm font-medium text-warning-900">
                <input
                  type="checkbox"
                  className="size-4 accent-brand-500"
                  checked={overriding}
                  onChange={(event) => setOverriding(event.target.checked)}
                />
                Authorise a team capacity exception
              </label>
              {overriding ? (
                <Field label="Reason for the exception" required>
                  {(props) => (
                    <Textarea
                      {...props}
                      required
                      rows={2}
                      maxLength={200}
                      placeholder="e.g. Cover arranged with the platform team."
                      value={overrideReason}
                      onChange={(event) => setOverrideReason(event.target.value)}
                    />
                  )}
                </Field>
              ) : null}
            </div>
          ) : (
            <p className="mt-2 text-xs text-warning-900/80">
              Nobody else is approved yet. Approving this one fills the team’s place on these dates.
            </p>
          )}
        </div>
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

          {halfDayAllowed ? (
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Duration">
                {(props) => (
                  <Select
                    {...props}
                    options={[
                      { label: 'Full day', value: 'FULL_DAY' },
                      { label: 'Half day', value: 'HALF_DAY' },
                    ]}
                    value={durationType}
                    onChange={(event) =>
                      setDurationType(event.target.value as LeaveRequest['durationType'])
                    }
                  />
                )}
              </Field>
              {durationType === 'HALF_DAY' ? (
                <Field label="Which half">
                  {(props) => (
                    <Select
                      {...props}
                      options={[
                        { label: 'First half', value: 'FIRST_HALF' },
                        { label: 'Second half', value: 'SECOND_HALF' },
                      ]}
                      value={halfDayPeriod}
                      onChange={(event) =>
                        setHalfDayPeriod(event.target.value as 'FIRST_HALF' | 'SECOND_HALF')
                      }
                    />
                  )}
                </Field>
              ) : null}
            </div>
          ) : null}

          <div className="grid gap-5 sm:grid-cols-2">
            <Field label={durationType === 'HALF_DAY' && halfDayAllowed ? 'Date' : 'Start Date'}>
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
            {durationType === 'HALF_DAY' && halfDayAllowed ? null : (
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
            )}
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
              {`Filed outside the notice policy: ${request.outOfPolicyReason} It counts as a late request on your leave score.`}
            </p>
          ) : null}

          <p className="text-sm text-ink-400">
            The days held against your balance are recalculated when you save; weekends and holidays
            inside the range are not charged. It still needs HR’s approval.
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
          <Row term="Duration">{describeDuration(request)}</Row>
          <Row term="Deducted from">
            <span className="flex flex-col gap-0.5">
              <span>
                {request.status === 'pending'
                  ? `${request.chargedLeaveTypeName} (expected — confirmed when HR approves)`
                  : request.chargedLeaveTypeName}
              </span>
              {request.status === 'approved' &&
              request.projectedChargedLeaveTypeName &&
              request.projectedChargedLeaveTypeName !== request.chargedLeaveTypeName ? (
                <span className="text-sm text-ink-400">
                  {`Expected from ${request.projectedChargedLeaveTypeName} when you applied; ${request.chargedLeaveTypeName} paid at approval.`}
                </span>
              ) : null}
            </span>
          </Row>
          {request.teamName ? <Row term="Team">{request.teamName}</Row> : null}
          {request.capacityOverride ? (
            <Row term="Team exception">
              <span className="block rounded-lg bg-warning-50 px-3 py-2 text-warning-900">
                {`Approved past the team capacity rule${
                  request.capacityOverride.authorizedBy
                    ? ` by ${request.capacityOverride.authorizedBy}`
                    : ''
                }: ${request.capacityOverride.reason}`}
              </span>
            </Row>
          ) : null}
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
                {' Counts as a late request on the leave score (−10), whatever HR decides.'}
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
        </dl>
      )}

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
