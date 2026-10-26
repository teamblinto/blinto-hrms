import { type FormEvent, useEffect, useId, useState } from 'react';

import type { LeavePreview, LeavePreviewQuery } from '@repo/types';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input, Radio, Select, Textarea } from '@/components/ui/input';
import { useAvailableLeaveTypes, useLeavePreview } from '@/data/queries';
import { formatMonth } from '@/lib/format';

import { describeDays } from './leave-duration';
import { LeavePolicyLink } from './leave-policy-dialog';

export interface RequestLeaveFormProps {
  /**
   * Resolves when the request was accepted, which is when the form clears. A rejection
   * leaves what the employee typed in place so they can correct it.
   */
  onSubmit: (draft: LeaveDraft) => Promise<void>;
  className?: string;
  /** Rendered under the form, for a submission the server refused. */
  error?: string | null;
  submitting?: boolean;
}

export interface LeaveDraft {
  leaveType: string;
  urgency: 'regular' | 'emergency';
  durationType: 'FULL_DAY' | 'HALF_DAY';
  halfDayPeriod: 'FIRST_HALF' | 'SECOND_HALF';
  startDate: string;
  endDate: string;
  reason: string;
}

const EMPTY: LeaveDraft = {
  durationType: 'FULL_DAY',
  endDate: '',
  halfDayPeriod: 'FIRST_HALF',
  leaveType: '',
  reason: '',
  startDate: '',
  urgency: 'regular',
};

/**
 * Today as `YYYY-MM-DD`, the format a `<input type="date">` `min` expects.
 *
 * Derived from the viewer's own clock, which is the only date the picker can meaningfully
 * be bounded by. The server re-checks against the organisation's timezone, so a device
 * with a wrong clock cannot smuggle a backdated request past it.
 */
function today(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');

  return `${String(now.getFullYear())}-${month}-${day}`;
}

/** The draft as the preview endpoint takes it, or null while it is not yet a request. */
function previewQuery(draft: LeaveDraft): LeavePreviewQuery | null {
  const half = draft.durationType === 'HALF_DAY';
  const endDate = half ? draft.startDate : draft.endDate;

  if (!draft.leaveType || !draft.startDate || !endDate || endDate < draft.startDate) {
    return null;
  }

  return {
    leaveTypeId: draft.leaveType,
    startDate: draft.startDate,
    endDate,
    durationType: draft.durationType,
    ...(half ? { halfDayPeriod: draft.halfDayPeriod } : {}),
  };
}

/** Waits for the employee to stop typing before asking the server. */
function useDebounced<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);

    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return settled;
}

export function RequestLeaveForm({
  className,
  error,
  onSubmit,
  submitting = false,
}: RequestLeaveFormProps): React.JSX.Element {
  const urgencyName = useId();
  const durationName = useId();
  const [draft, setDraft] = useState<LeaveDraft>(EMPTY);
  // Read once per render rather than memoised: it only has to be right at the moment the
  // picker opens, and a form left open across midnight should tighten, not keep yesterday.
  const minDate = today();
  // What this employee may apply for, not what the organisation offers: a probationer is
  // restricted to sick leave, and the form should not present the rest.
  const { data: leaveTypes = [], isPending: typesPending } = useAvailableLeaveTypes();

  // The value carried by the form is the leave type's id, because that is what the API
  // expects; the label is whatever HR named it.
  const leaveTypeOptions = leaveTypes.map((type) => ({ label: type.name, value: type.id }));
  const selected = leaveTypes.find((type) => type.id === draft.leaveType);
  /** Half days exist for the types that can pay for one: Casual and Annual Leave. */
  const halfDayAllowed = selected?.halfDayFundingOrder != null;
  const half = halfDayAllowed && draft.durationType === 'HALF_DAY';
  /** The types this employee may take as a half day, for the hint under the choice. */
  const halfDayTypes = leaveTypes
    .filter((type) => type.halfDayFundingOrder != null)
    .map((type) => type.name);

  const query = useDebounced(
    previewQuery({ ...draft, durationType: half ? 'HALF_DAY' : 'FULL_DAY' }),
    300,
  );
  const preview = useLeavePreview(query);
  const blocked = (preview.data?.blockers.length ?? 0) > 0 && query !== null;

  // Leave types are not seeded -- an organisation defines its own -- so having none is a
  // real state rather than a loading glitch. Showing the form anyway would offer an empty
  // required dropdown that can never be satisfied, which reads as a broken page.
  const noTypesConfigured = !typesPending && leaveTypes.length === 0;

  function update<K extends keyof LeaveDraft>(key: K, value: LeaveDraft[K]): void {
    setDraft((previous) => ({ ...previous, [key]: value }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void onSubmit({
      ...draft,
      durationType: half ? 'HALF_DAY' : 'FULL_DAY',
      endDate: half ? draft.startDate : draft.endDate,
    }).then(() => {
      setDraft(EMPTY);
    });
  }

  return (
    <Card className={className}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-300 bg-surface-subtle px-6 py-5">
        <h2 className="font-display text-[22px] font-bold text-ink-800">Request New Leave</h2>
        {/*
          The rules, one click from the form they apply to. Somebody about to pick dates is
          exactly the person who needs to know how much notice each kind of leave wants.
        */}
        <LeavePolicyLink />
      </div>

      {noTypesConfigured ? (
        <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
          <p className="text-sm font-semibold text-ink-700">No leave types yet</p>
          <p className="max-w-prose text-xs leading-relaxed text-ink-400">
            Nobody can apply for leave until HR or an administrator adds at least one type in
            Settings, with the number of days it grants.
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-6 p-4 sm:p-6">
          {error ? (
            <p role="alert" className="rounded-lg bg-danger-50 px-4 py-3 text-sm text-danger-700">
              {error}
            </p>
          ) : null}

          <div className="grid gap-6 md:grid-cols-2">
            <Field label="Leave Type">
              {(props) => (
                <Select
                  {...props}
                  required
                  options={leaveTypeOptions}
                  placeholder="Select leave type"
                  value={draft.leaveType}
                  onChange={(event) => update('leaveType', event.target.value)}
                />
              )}
            </Field>

            <fieldset className="flex min-w-0 flex-col gap-2">
              <legend className="text-sm font-semibold text-ink-800">Urgency</legend>
              <div className="flex items-center gap-6 py-3">
                <Radio
                  name={urgencyName}
                  value="regular"
                  label="Regular"
                  checked={draft.urgency === 'regular'}
                  onChange={() => update('urgency', 'regular')}
                />
                <Radio
                  name={urgencyName}
                  value="emergency"
                  label="Emergency"
                  checked={draft.urgency === 'emergency'}
                  onChange={() => update('urgency', 'emergency')}
                />
              </div>
            </fieldset>

            {/*
              Always on screen, so a half day is easy to find: the half-day choice is greyed out,
              with the reason beside it, until a type that allows one is picked. Hidden only
              for somebody with no such type at all, such as a probationer on sick leave alone.
            */}
            {halfDayTypes.length > 0 ? (
              <fieldset className="flex min-w-0 flex-col gap-2 md:col-span-2">
                <legend className="text-sm font-semibold text-ink-800">Duration</legend>
                <div className="flex flex-wrap items-center gap-6 py-1">
                  <Radio
                    name={durationName}
                    value="FULL_DAY"
                    label="Full day"
                    checked={!half}
                    onChange={() => update('durationType', 'FULL_DAY')}
                  />
                  <Radio
                    name={durationName}
                    value="HALF_DAY"
                    label="Half day (0.5 day, one date)"
                    checked={half}
                    disabled={!halfDayAllowed}
                    className={halfDayAllowed ? undefined : 'cursor-not-allowed opacity-50'}
                    onChange={() => update('durationType', 'HALF_DAY')}
                  />
                </div>
                {halfDayAllowed ? null : (
                  <p className="text-xs text-ink-400">
                    {selected
                      ? `${selected.name} can only be taken in full days. Half days are available for ${halfDayTypes.join(' and ')}.`
                      : `Choose ${halfDayTypes.join(' or ')} to take a half day.`}
                  </p>
                )}
              </fieldset>
            ) : null}

            <Field label={half ? 'Date' : 'Start Date'}>
              {(props) => (
                <Input
                  {...props}
                  type="date"
                  required
                  // Leave is applied for ahead of time, so the picker starts at today.
                  min={minDate}
                  value={draft.startDate}
                  onChange={(event) => update('startDate', event.target.value)}
                />
              )}
            </Field>

            {half ? (
              <Field label="Which half" hint="The half of the working day you will be away.">
                {(props) => (
                  <Select
                    {...props}
                    options={[
                      { label: 'First half (morning)', value: 'FIRST_HALF' },
                      { label: 'Second half (afternoon)', value: 'SECOND_HALF' },
                    ]}
                    value={draft.halfDayPeriod}
                    onChange={(event) =>
                      update('halfDayPeriod', event.target.value as LeaveDraft['halfDayPeriod'])
                    }
                  />
                )}
              </Field>
            ) : (
              <Field label="End Date">
                {(props) => (
                  <Input
                    {...props}
                    type="date"
                    required
                    // Never before the start date, and never in the past when start is unset.
                    min={draft.startDate || minDate}
                    value={draft.endDate}
                    onChange={(event) => update('endDate', event.target.value)}
                  />
                )}
              </Field>
            )}
          </div>

          {query && preview.data ? <PreviewPanel preview={preview.data} half={half} /> : null}

          <Field label="Reason / Description">
            {(props) => (
              <Textarea
                {...props}
                rows={3}
                placeholder="Briefly explain the purpose of your leave..."
                value={draft.reason}
                onChange={(event) => update('reason', event.target.value)}
              />
            )}
          </Field>

          <p className="text-xs text-ink-400">
            Every request is reviewed by HR. Nothing is deducted until it is approved.
          </p>

          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="secondary" disabled>
              Save as Draft
            </Button>
            <Button type="submit" disabled={submitting || blocked}>
              {submitting ? 'Submitting…' : 'Submit for HR approval'}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

/**
 * What the server says this request would be, before it is filed.
 *
 * Every figure here comes from the preview endpoint, which applies the same rules as
 * submission: so the deduction source, the allowance left and the warnings are the server's
 * answer, not the form's guess.
 */
function PreviewPanel({
  half,
  preview,
}: {
  half: boolean;
  preview: LeavePreview;
}): React.JSX.Element {
  const months = preview.monthlyAllowance?.months ?? [];

  return (
    <section
      aria-label="What this request means"
      className="flex flex-col gap-3 rounded-xl border border-line-300 bg-surface-subtle p-4"
    >
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-ink-400">Requested</dt>
          <dd className="font-semibold text-ink-800">
            {half
              ? `Half day (${describeDays(preview.requestedDays)})`
              : describeDays(preview.requestedDays)}
          </dd>
        </div>
        <div>
          <dt className="text-ink-400">Deducted from</dt>
          <dd className="font-semibold text-ink-800">
            {preview.chargedLeaveType
              ? `${preview.chargedLeaveType.name} · ${describeDays(preview.requestedDays)}`
              : 'No balance can cover it'}
          </dd>
        </div>
        {preview.balance ? (
          <div>
            <dt className="text-ink-400">{`${preview.balance.leaveTypeName} available`}</dt>
            <dd className="font-semibold text-ink-800 tabular-nums">
              {`${describeDays(preview.balance.availableDays)} → ${describeDays(preview.balance.afterDays)} if approved`}
            </dd>
          </div>
        ) : null}
        {months.map((month) => (
          <div key={month.month}>
            <dt className="text-ink-400">
              {`${preview.monthlyAllowance?.leaveTypeName ?? 'Monthly'} allowance, ${formatMonth(month.month)}`}
            </dt>
            <dd
              className={
                month.exceeded
                  ? 'font-semibold text-danger-500 tabular-nums'
                  : 'font-semibold text-ink-800 tabular-nums'
              }
            >
              {`${describeDays(Math.max(0, month.limitDays - month.usedDays))} of ${describeDays(month.limitDays)} left before this request`}
            </dd>
          </div>
        ))}
      </dl>

      <p className="text-sm text-ink-700" data-testid="deduction-message">
        {preview.deductionMessage}
      </p>

      {preview.policy.verdict === 'OUT_OF_POLICY' ? (
        <p className="rounded-lg bg-warning-50 px-3 py-2 text-sm text-warning-900">
          {`${preview.policy.reason ?? 'Less notice than the policy asks.'} This counts as a late request and costs ${String(preview.policy.scoreImpact)} points on your leave score, whatever HR decides.`}
        </p>
      ) : preview.policy.verdict === 'IN_POLICY' ? (
        <p className="text-sm text-success-500">
          Within the notice policy: no leave score deduction. It still needs HR’s approval.
        </p>
      ) : null}

      {preview.teamConflict ? (
        <div
          role="status"
          className="rounded-lg border border-warning-100 bg-warning-50 px-3 py-2 text-sm text-warning-900"
        >
          {preview.teamConflict.message ? (
            <p className="font-semibold">{preview.teamConflict.message}</p>
          ) : null}
          {preview.teamConflict.approved.length > 0 ? (
            <p className="mt-1">
              {`On approved leave: ${preview.teamConflict.approved.map((entry) => entry.employeeName).join(', ')}.`}
            </p>
          ) : null}
          {preview.teamConflict.pending.length > 0 ? (
            <p className="mt-1">
              {`Also waiting for HR on these dates: ${preview.teamConflict.pending.map((entry) => entry.employeeName).join(', ')}.`}
            </p>
          ) : null}
        </div>
      ) : null}

      {preview.blockers.length > 0 ? (
        <ul
          role="alert"
          className="flex flex-col gap-1 rounded-lg bg-danger-50 px-3 py-2 text-sm text-danger-700"
        >
          {preview.blockers.map((blocker) => (
            <li key={blocker.code}>{blocker.message}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
