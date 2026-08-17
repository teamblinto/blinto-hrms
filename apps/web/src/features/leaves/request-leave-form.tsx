import { type FormEvent, useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input, Radio, Select, Textarea } from '@/components/ui/input';
import { LEAVE_TYPE_OPTIONS } from '@/data/fixtures';

export interface RequestLeaveFormProps {
  onSubmit: (draft: LeaveDraft) => void;
  className?: string;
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

export function RequestLeaveForm({
  className,
  onSubmit,
}: RequestLeaveFormProps): React.JSX.Element {
  const urgencyName = useId();
  const [draft, setDraft] = useState<LeaveDraft>(EMPTY);

  function update<K extends keyof LeaveDraft>(key: K, value: LeaveDraft[K]): void {
    setDraft((previous) => ({ ...previous, [key]: value }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    onSubmit(draft);
    setDraft(EMPTY);
  }

  return (
    <Card className={className}>
      <h2 className="border-b border-line-300 bg-surface-subtle px-6 py-5 font-display text-[22px] font-bold text-ink-800">
        Request New Leave
      </h2>

      <form onSubmit={handleSubmit} className="flex flex-col gap-6 p-6">
        <div className="grid gap-6 md:grid-cols-2">
          <Field label="Leave Type">
            {(props) => (
              <Select
                {...props}
                required
                options={LEAVE_TYPE_OPTIONS}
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
                min={draft.startDate || undefined}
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
          <Button type="button" variant="secondary">
            Save as Draft
          </Button>
          <Button type="submit">Submit Request</Button>
        </div>
      </form>
    </Card>
  );
}
