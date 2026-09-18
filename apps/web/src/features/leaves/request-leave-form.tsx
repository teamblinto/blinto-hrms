import { type FormEvent, useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input, Radio, Select, Textarea } from '@/components/ui/input';
import { useAvailableLeaveTypes } from '@/data/queries';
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
  startDate: string;
  endDate: string;
  reason: string;
}

const EMPTY: LeaveDraft = {
  endDate: '',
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

export function RequestLeaveForm({
  className,
  error,
  onSubmit,
  submitting = false,
}: RequestLeaveFormProps): React.JSX.Element {
  const urgencyName = useId();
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

  // Leave types are not seeded -- an organisation defines its own -- so having none is a
  // real state rather than a loading glitch. Showing the form anyway would offer an empty
  // required dropdown that can never be satisfied, which reads as a broken page.
  const noTypesConfigured = !typesPending && leaveTypes.length === 0;

  function update<K extends keyof LeaveDraft>(key: K, value: LeaveDraft[K]): void {
    setDraft((previous) => ({ ...previous, [key]: value }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void onSubmit(draft).then(() => {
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

            <Field label="Start Date">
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
          </div>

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

          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="secondary" disabled>
              Save as Draft
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Submitting…' : 'Submit Request'}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
