import { useState } from 'react';

import type { LeaveConflictEntry, LeaveConflictGroup } from '@repo/types';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { SectionHeading } from '@/components/ui/page-header';
import { useToast } from '@/components/ui/toast-context';
import { useResolveTeamConflict, useTeamConflicts } from '@/data/queries';
import { ApiError } from '@/lib/api-client';
import { formatLongDate } from '@/lib/format';

import { describeDays, halfDayLabel } from './leave-duration';

/** The reason the server records when HR gives none. Shown so HR knows what employees read. */
const DEFAULT_REASON = "Team leave capacity reached; another team member's leave was approved.";

export interface TeamConflictsCardProps {
  /** Opens one request in the full decision dialog, where approval and exceptions live. */
  onOpenRequest: (requestId: string) => void;
}

function describeRange(group: LeaveConflictGroup): string {
  return group.startDate === group.endDate
    ? formatLongDate(group.startDate)
    : `${formatLongDate(group.startDate)} – ${formatLongDate(group.endDate)}`;
}

function describeEntry(entry: LeaveConflictEntry): string {
  const length =
    entry.durationType === 'HALF_DAY'
      ? `Half day (${halfDayLabel(entry.halfDayPeriod)})`
      : describeDays(entry.requestedDays);

  return `${length} ${entry.leaveTypeName}`;
}

/**
 * Whether a pending request collides with the one being kept.
 *
 * The same rule the server applies -- a full day overlaps anything, two half days only when
 * they are the same half -- used here only to list the right rows in the confirmation. The
 * server checks every one again and refuses the whole action if any does not qualify.
 */
function collides(kept: LeaveConflictEntry, other: LeaveConflictEntry): boolean {
  if (kept.durationType === 'FULL_DAY' || other.durationType === 'FULL_DAY') {
    return true;
  }

  return kept.halfDayPeriod === other.halfDayPeriod;
}

const STATUS_TONE = {
  APPROVED: 'success',
  PENDING: 'warning',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
  DRAFT: 'neutral',
  CANCELLATION_REQUESTED: 'warning',
} as const;

const STATUS_LABEL = {
  APPROVED: 'Approved',
  PENDING: 'Pending',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
  DRAFT: 'Draft',
  CANCELLATION_REQUESTED: 'Cancellation asked',
} as const;

/**
 * Requests from the same team on the same dates, grouped so a clash is obvious at a glance.
 *
 * The server does the grouping: HR never has to know who sits in which team. Each group names
 * the team and the dates, counts what is pending and approved, and lists the requests with
 * the approved one first. From here HR can open any request to decide it, and -- once one
 * member's leave is approved -- reject the rest of the group in one confirmed action.
 */
export function TeamConflictsCard({
  onOpenRequest,
}: TeamConflictsCardProps): React.JSX.Element | null {
  const conflicts = useTeamConflicts();
  const [resolving, setResolving] = useState<LeaveConflictGroup | null>(null);
  const groups = conflicts.data ?? [];

  if (groups.length === 0) {
    return null;
  }

  return (
    <Card className="flex flex-col gap-5 p-5 sm:p-6" data-testid="team-conflicts">
      <SectionHeading
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            Team Conflicts
            <span className="rounded-full bg-warning-50 px-2.5 py-1 text-xs font-bold text-warning-600 tabular-nums ring-1 ring-warning-500/25">
              {`${String(groups.length)} ${groups.length === 1 ? 'group' : 'groups'}`}
            </span>
          </span>
        }
        description="Overlapping requests from members of the same team. Only one member of a team may be on approved leave at a time unless you authorise an exception."
      />

      <ul className="flex flex-col gap-4">
        {groups.map((group) => {
          const approved = group.requests.filter((entry) => entry.status === 'APPROVED');
          const pending = group.requests.filter(
            (entry) => entry.status === 'PENDING' && entry.lockState !== 'HISTORICAL',
          );

          return (
            <li
              key={group.key}
              className="rounded-xl border border-line-300"
              data-testid="team-conflict-group"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-300 bg-surface-subtle px-4 py-3">
                <p className="text-sm font-bold text-ink-900">
                  {`${group.teamName} — ${describeRange(group)} — ${String(group.requests.length)} ${group.requests.length === 1 ? 'request' : 'requests'}`}
                </p>
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone="warning">{`${String(group.pendingCount)} pending`}</Badge>
                  <Badge tone="success">{`${String(group.approvedCount)} approved`}</Badge>
                  {group.closedCount > 0 ? (
                    <Badge tone="neutral">{`${String(group.closedCount)} rejected/cancelled`}</Badge>
                  ) : null}
                  {group.capacityExceeded ? (
                    <Badge tone="danger">
                      {group.hasOverride ? 'Over capacity · exception' : 'Over capacity'}
                    </Badge>
                  ) : approved.length > 0 ? (
                    <Badge tone="brand">Team place taken</Badge>
                  ) : (
                    <Badge tone="neutral">No one approved yet</Badge>
                  )}
                </span>
              </div>

              <ul className="flex flex-col divide-y divide-line-300">
                {group.requests.map((entry) => (
                  <li
                    key={entry.requestId}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5"
                  >
                    <span className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                      <strong className="font-semibold text-ink-900">
                        {entry.employee.fullName}
                      </strong>
                      <Badge tone={STATUS_TONE[entry.status]}>{STATUS_LABEL[entry.status]}</Badge>
                      <span className="text-ink-500">{describeEntry(entry)}</span>
                      {entry.startDate !== entry.endDate ? (
                        <span className="text-ink-400">
                          {`${formatLongDate(entry.startDate)} – ${formatLongDate(entry.endDate)}`}
                        </span>
                      ) : null}
                      {entry.capacityOverride ? <Badge tone="danger">Exception</Badge> : null}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onOpenRequest(entry.requestId)}
                    >
                      {entry.status === 'PENDING' ? 'Review' : 'View'}
                    </Button>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-300 px-4 py-3">
                <p className="text-xs text-ink-400">
                  {approved.length === 0
                    ? 'Approve the request you want to keep first; then the others can be rejected together.'
                    : pending.length === 0
                      ? 'Nothing left pending in this group.'
                      : 'Keep the approved leave and reject the rest of this group in one step.'}
                </p>
                <Button
                  variant="danger"
                  size="sm"
                  disabled={approved.length === 0 || pending.length === 0}
                  onClick={() => setResolving(group)}
                >
                  One member already on leave — reject other conflicting requests
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      {resolving ? (
        <ResolveConflictDialog
          key={resolving.key}
          group={resolving}
          onClose={() => setResolving(null)}
        />
      ) : null}
    </Card>
  );
}

/**
 * The confirmation: which approved leave is kept, and exactly which requests will be rejected.
 *
 * Nothing is chosen for HR. With more than one approved request in the group they pick the
 * one being kept; the list below then shows only the pending requests that collide with it,
 * and those exact ids are what is sent -- the server rejects them all or none.
 */
function ResolveConflictDialog({
  group,
  onClose,
}: {
  group: LeaveConflictGroup;
  onClose: () => void;
}): React.JSX.Element {
  const resolve = useResolveTeamConflict();
  const toast = useToast();
  const approved = group.requests.filter((entry) => entry.status === 'APPROVED');
  const [keptId, setKeptId] = useState(approved[0]?.requestId ?? '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const kept = approved.find((entry) => entry.requestId === keptId);
  const rejecting = kept
    ? group.requests.filter(
        (entry) =>
          entry.status === 'PENDING' &&
          entry.lockState !== 'HISTORICAL' &&
          entry.employee.id !== kept.employee.id &&
          collides(kept, entry),
      )
    : [];

  async function confirm(): Promise<void> {
    if (!kept || rejecting.length === 0) {
      return;
    }

    setError(null);

    try {
      await resolve.mutateAsync({
        retainedRequestId: kept.requestId,
        rejectRequestIds: rejecting.map((entry) => entry.requestId),
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
      toast.success(
        `${String(rejecting.length)} conflicting ${rejecting.length === 1 ? 'request' : 'requests'} rejected`,
        {
          description: `${kept.employee.fullName}’s leave is kept. Everyone affected has been notified.`,
        },
      );
      onClose();
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Nothing was rejected.';
      setError(message);
      toast.error('Nothing was rejected', { description: message });
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title="Reject the other conflicting requests?"
      description={`${group.teamName} — ${describeRange(group)}. Approved leave is never rejected by this, and nothing outside this team or these dates is touched.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={resolve.isPending}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={resolve.isPending || !kept || rejecting.length === 0}
            onClick={() => void confirm()}
          >
            {resolve.isPending
              ? 'Rejecting…'
              : `Reject ${String(rejecting.length)} ${rejecting.length === 1 ? 'request' : 'requests'}`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {error ? (
          <p role="alert" className="rounded-lg bg-danger-50 px-4 py-3 text-sm text-danger-700">
            {error}
          </p>
        ) : null}

        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-semibold text-ink-800">Keep this approved leave</legend>
          {approved.map((entry) => (
            <label key={entry.requestId} className="flex items-center gap-2 text-sm text-ink-800">
              <input
                type="radio"
                name="kept-request"
                className="size-4 accent-brand-500"
                checked={keptId === entry.requestId}
                onChange={() => setKeptId(entry.requestId)}
              />
              <strong>{entry.employee.fullName}</strong>
              <span className="text-ink-500">{describeEntry(entry)}</span>
            </label>
          ))}
        </fieldset>

        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-ink-800">These requests will be rejected</p>
          {rejecting.length === 0 ? (
            <p className="text-sm text-ink-400">
              No pending request in this group collides with the leave being kept.
            </p>
          ) : (
            <ul className="flex flex-col gap-1 rounded-xl bg-danger-50 px-4 py-3 text-sm text-danger-700">
              {rejecting.map((entry) => (
                <li key={entry.requestId}>
                  <strong>{entry.employee.fullName}</strong>
                  {` — ${describeEntry(entry)}, ${
                    entry.startDate === entry.endDate
                      ? formatLongDate(entry.startDate)
                      : `${formatLongDate(entry.startDate)} – ${formatLongDate(entry.endDate)}`
                  }`}
                </li>
              ))}
            </ul>
          )}
        </div>

        <Field label="Reason shown to them" hint={`Optional. If left blank: “${DEFAULT_REASON}”`}>
          {(props) => (
            <Textarea
              {...props}
              rows={2}
              maxLength={200}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          )}
        </Field>
      </div>
    </Modal>
  );
}
