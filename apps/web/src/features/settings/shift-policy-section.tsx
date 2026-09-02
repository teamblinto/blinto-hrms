import { useState } from 'react';

import type { AttendancePolicy, PolicyBreakInput } from '@repo/types';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useAttendancePolicy, useUpdateAttendancePolicy } from '@/data/queries';
import { useToast } from '@/components/ui/toast-context';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/cn';

import {
  describeWeekend,
  formatClock,
  minuteAfter,
  sameMinute,
  toTimeInput,
  WEEKDAYS,
} from './settings-format';
import { SaveError, SettingsPanel } from './settings-shared';

/** Tomorrow, as `YYYY-MM-DD`. The earliest a new policy version may start. */
function tomorrow(): string {
  const date = new Date();
  date.setDate(date.getDate() + 1);

  return date.toISOString().slice(0, 10);
}

/**
 * Common slots, offered as one click.
 *
 * Suggestions and nothing more: every slot on this form can be renamed, retimed, or removed,
 * including these. An organisation that runs one combined break instead of a separate lunch
 * and game hour should be able to say so, and one that observes neither should end up with an
 * empty list -- so nothing here is mandatory. The times are a starting point, editable once
 * added.
 */
const SLOT_SUGGESTIONS: readonly { name: string; startTime: string; endTime: string }[] = [
  { name: 'Breakfast', startTime: '09:00', endTime: '09:20' },
  { name: 'Lunch', startTime: '13:00', endTime: '14:00' },
  { name: 'Game', startTime: '17:00', endTime: '17:30' },
];

interface PolicyForm {
  workStartTime: string;
  workEndTime: string;
  onTimeUntil: string;
  bufferUntil: string;
  workingDays: number[];
  breaks: PolicyBreakInput[];
  effectiveFrom: string;
}

/**
 * Turns the saved policy into an editable draft.
 *
 * The slots are exactly what is stored -- none are added on the way in. Filling in a slot the
 * organisation had removed would quietly reinstate it on the next save, which is the opposite
 * of what removing it meant.
 */
function formFrom(policy: AttendancePolicy): PolicyForm {
  return {
    workStartTime: toTimeInput(policy.workStartTime),
    workEndTime: toTimeInput(policy.workEndTime),
    onTimeUntil: toTimeInput(policy.onTimeUntil),
    bufferUntil: toTimeInput(policy.bufferUntil),
    workingDays: [...policy.workingDays],
    breaks: policy.breaks.map((item) => ({
      name: item.name,
      startTime: toTimeInput(item.startTime),
      endTime: toTimeInput(item.endTime),
    })),
    effectiveFrom: tomorrow(),
  };
}

export interface ShiftPolicySectionProps {
  canEdit: boolean;
}

/**
 * The working day: shift hours, the arrival cutoff, the slots, and which days are worked.
 *
 * Saving does not edit the current rules — it writes a new version starting on a date you
 * choose, and the old version stays attached to every day already recorded against it. That
 * is why the form opens read-only behind an explicit "Change" step: a screen where the shift
 * start is simply an editable box invites somebody to nudge it and unknowingly reclassify a
 * month of attendance. The date field is the important part of this form, not an afterthought.
 */
export function ShiftPolicySection({ canEdit }: ShiftPolicySectionProps): React.JSX.Element {
  const policy = useAttendancePolicy();
  const update = useUpdateAttendancePolicy();
  const toast = useToast();
  const [form, setForm] = useState<PolicyForm | null>(null);
  const [error, setError] = useState<string | null>(null);

  const current = policy.data;

  function submit(event: React.FormEvent): void {
    event.preventDefault();

    if (!form) {
      return;
    }

    setError(null);
    update.mutate(form, {
      onError: (cause) => {
        const message =
          cause instanceof ApiError ? cause.message : 'Could not save the new policy.';
        setError(message);
        toast.error('Shift not saved', { description: message });
      },
      onSuccess: (saved) => {
        setForm(null);
        // Names the date, because that is the part of this form people get wrong: the change
        // applies from then, not now, and days before it keep the rules they were judged by.
        toast.success(`Shift saved as version ${String(saved.version)}`, {
          description: `In force from ${saved.effectiveFrom}. Nothing already recorded changes.`,
        });
      },
    });
  }

  function patch(changes: Partial<PolicyForm>): void {
    setForm((previous) => (previous ? { ...previous, ...changes } : previous));
  }

  return (
    <SettingsPanel
      title="Shift & Working Days"
      description="When the office opens and closes, the last time somebody may arrive, the buffer after it, the daily slots, and which days of the week are worked."
      readOnlyNote={
        canEdit ? undefined : 'Only HR and administrators can change the shift or the working week.'
      }
      action={
        canEdit && current && !form ? (
          // Named for both halves of the panel. As "Change shift" it read as being about
          // the hours, so the working week looked like something this screen only reported.
          <Button className="rounded-lg" onClick={() => setForm(formFrom(current))}>
            Change shift & working days
          </Button>
        ) : undefined
      }
    >
      {policy.isPending ? (
        <p role="status" className="py-8 text-center text-sm text-ink-400">
          Loading…
        </p>
      ) : !current ? (
        <p className="py-8 text-center text-sm text-ink-400">
          No attendance policy is configured. Run the database seed to create one.
        </p>
      ) : form ? (
        <form onSubmit={submit} className="flex flex-col gap-6">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Shift start" required>
              {(props) => (
                <Input
                  {...props}
                  type="time"
                  value={form.workStartTime}
                  onChange={(event) => patch({ workStartTime: event.target.value })}
                />
              )}
            </Field>
            <Field label="Shift end" required>
              {(props) => (
                <Input
                  {...props}
                  type="time"
                  value={form.workEndTime}
                  onChange={(event) => patch({ workEndTime: event.target.value })}
                />
              )}
            </Field>
            <Field
              label="Last arrival time"
              required
              hint="The last moment somebody may arrive and still count as on time. Lateness is measured from here, so arriving thirty minutes after this is thirty minutes late."
            >
              {(props) => (
                <Input
                  {...props}
                  type="time"
                  value={form.onTimeUntil}
                  onChange={(event) => patch({ onTimeUntil: event.target.value })}
                />
              )}
            </Field>
            <Field
              label="Buffer time"
              required
              hint="A grace window after the last arrival time. Arriving inside it is recorded as within buffer rather than late; after it, the day is marked late. Set it equal to the last arrival time for no buffer at all."
            >
              {(props) => (
                <Input
                  {...props}
                  type="time"
                  value={form.bufferUntil}
                  onChange={(event) => patch({ bufferUntil: event.target.value })}
                />
              )}
            </Field>
          </div>

          {/*
            The boundaries restated as a sentence. Four time fields describe three arrival
            outcomes, and which field produces which outcome is genuinely easy to get
            backwards -- so the form says it back rather than leaving it to be inferred.
          */}
          <DayTimeline form={form} />

          <WorkingDayPicker
            workingDays={form.workingDays}
            onChange={(workingDays) => patch({ workingDays })}
          />

          <SlotEditor breaks={form.breaks} onChange={(breaks) => patch({ breaks })} />

          <Field
            label="In force from"
            required
            hint="Days before this keep the rules they were judged against, so nothing already recorded is reclassified. It must be later than the current version's start date."
          >
            {(props) => (
              <Input
                {...props}
                type="date"
                min={tomorrow()}
                value={form.effectiveFrom}
                onChange={(event) => patch({ effectiveFrom: event.target.value })}
              />
            )}
          </Field>

          <SaveError message={error} />

          <div className="flex flex-wrap justify-end gap-3">
            <Button
              variant="secondary"
              type="button"
              disabled={update.isPending}
              onClick={() => {
                setForm(null);
                setError(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={update.isPending}>
              {update.isPending ? 'Saving…' : 'Save new version'}
            </Button>
          </div>
        </form>
      ) : (
        <CurrentPolicy
          policy={current}
          // Only for somebody who may act on it: the affordance and the permission are the
          // same decision, so an editor gets clickable days and a reader gets plain ones.
          onEdit={canEdit ? () => setForm(formFrom(current)) : undefined}
        />
      )}
    </SettingsPanel>
  );
}

/** The rules as they stand, stated in prose rather than as a form nobody is filling in. */
function CurrentPolicy({
  onEdit,
  policy,
}: {
  policy: AttendancePolicy;
  /** Absent for a reader who may not change the policy, which is what hides the affordance. */
  onEdit?: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-5">
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Shift"
          value={`${formatClock(policy.workStartTime)} – ${formatClock(policy.workEndTime)}`}
        />
        <Stat label="Last arrival" value={formatClock(policy.onTimeUntil)} />
        <Stat label="Late after" value={formatClock(policy.bufferUntil)} tone="warning" />
        <Stat label="Weekly day off" value={describeWeekend(policy.workingDays)} />
      </dl>

      <div>
        <p className="text-sm font-semibold text-ink-700">Working days</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {WEEKDAYS.map((day) => {
            const working = policy.workingDays.includes(day.iso);
            const className = cn(
              'rounded-lg px-3 py-1.5 text-xs font-bold ring-1',
              working
                ? 'bg-brand-50 text-brand-700 ring-brand-200'
                : 'bg-surface-subtle text-ink-400 ring-line-300',
            );

            /*
             * A button for somebody who may edit, and plain text for everybody else.
             *
             * These were spans for everyone, styled so closely to the editable pills that
             * they invited a click and then did nothing -- which reads as a broken control
             * rather than as a summary. Clicking one now opens the editor, where the day
             * can actually be toggled. It deliberately does not toggle anything on the way
             * in: a click that silently changed the working week would be worse than one
             * that appeared to do nothing.
             */
            return onEdit ? (
              <button
                key={day.iso}
                type="button"
                onClick={onEdit}
                title="Change the working week"
                className={cn(className, 'cursor-pointer transition-colors hover:ring-brand-500')}
              >
                {day.short}
              </button>
            ) : (
              <span key={day.iso} className={className}>
                {day.short}
              </span>
            );
          })}
        </div>
        {onEdit ? (
          <p className="mt-2 text-xs text-ink-400">
            Tick or untick a day under{' '}
            <span className="font-medium">Change shift &amp; working days</span>. Whatever is left
            unticked becomes the weekend, and the calendar follows it from the date the change takes
            effect.
          </p>
        ) : null}
      </div>

      <div>
        <p className="text-sm font-semibold text-ink-700">Daily slots</p>
        {policy.breaks.length === 0 ? (
          <p className="mt-2 text-sm text-ink-400">No slots are scheduled.</p>
        ) : (
          <ul className="mt-2 flex flex-wrap gap-2">
            {policy.breaks.map((item) => (
              <li
                key={item.id}
                className="rounded-xl border border-line-300 bg-white px-3.5 py-2 text-sm"
              >
                <span className="font-semibold text-ink-800">{item.name}</span>
                <span className="text-ink-500">
                  {` · ${formatClock(item.startTime)} – ${formatClock(item.endTime)}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="text-xs text-ink-400">
        {`Version ${String(policy.version)}, in force since ${policy.effectiveFrom}.`}
      </p>
    </div>
  );
}

function Stat({
  label,
  tone = 'default',
  value,
}: {
  label: string;
  value: string;
  tone?: 'default' | 'warning';
}): React.JSX.Element {
  return (
    <div className="rounded-xl border border-line-300 bg-surface-subtle px-4 py-3">
      <dt className="text-xs font-semibold tracking-wide text-ink-400 uppercase">{label}</dt>
      <dd
        className={cn(
          'mt-1 font-display text-base font-bold tracking-tight',
          tone === 'warning' ? 'text-warning-600' : 'text-ink-800',
        )}
      >
        {value}
      </dd>
    </div>
  );
}

/**
 * Reads the arrival rules back as three plain outcomes.
 *
 * Each threshold includes the minute it names, so each band starts on the minute after the
 * previous one ends. Written as `08:30 – 08:45`, the grace period appeared to start on the
 * same minute the on-time window ended, and "after 08:45" left the reader to work out
 * whether 08:45 itself counted -- the one question anybody setting these times asks.
 */
function DayTimeline({ form }: { form: PolicyForm }): React.JSX.Element {
  // Equal thresholds are a valid policy and mean no grace at all. Naming a window would put
  // an empty range on the screen -- `08:31 – 08:30` -- so it says so instead.
  const noGrace = sameMinute(form.onTimeUntil, form.bufferUntil);

  const rows: readonly { label: string; window: string; tone: string }[] = [
    {
      label: 'On time',
      window: `until ${formatClock(form.onTimeUntil)}`,
      tone: 'bg-success-50 text-success-500 ring-success-500/25',
    },
    {
      label: 'Within buffer',
      window: noGrace
        ? 'none'
        : `${formatClock(minuteAfter(form.onTimeUntil))} – ${formatClock(form.bufferUntil)}`,
      tone: 'bg-warning-50 text-warning-600 ring-warning-500/25',
    },
    {
      label: 'Late',
      window: `from ${formatClock(minuteAfter(form.bufferUntil))}`,
      tone: 'bg-danger-50 text-danger-700 ring-danger-500/20',
    },
  ];

  return (
    <div className="rounded-xl border border-line-300 bg-surface-subtle px-4 py-3.5">
      <p className="text-xs font-semibold tracking-wide text-ink-500 uppercase">
        {`Shift ${formatClock(form.workStartTime)} – ${formatClock(form.workEndTime)}`}
      </p>
      <ul className="mt-2.5 flex flex-wrap gap-2">
        {rows.map((row) => (
          <li
            key={row.label}
            className={cn('rounded-lg px-3 py-1.5 text-xs font-bold ring-1', row.tone)}
          >
            {row.label}
            <span className="ml-1.5 font-medium opacity-80">{row.window}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2.5 text-xs leading-relaxed text-ink-400">
        {/*
          Answers the two questions these fields raise, in the times HR just typed.

          Where the count starts from: it said "last arrival", which stopped being true when
          lateness was corrected to be measured from where lateness begins -- and the grace
          period between the two is exactly the span the old sentence had people charged for.

          And whether the late-after minute itself counts, which is the question somebody
          setting 08:45 actually has. It does not: the minute is granted, and the one after
          it is the first that is late.
        */}
        {`Arriving at ${formatClock(form.bufferUntil)} is still within the buffer; ${formatClock(minuteAfter(form.bufferUntil))} counts as one minute late. The grace period before it is never counted against anyone.`}
      </p>
    </div>
  );
}

/**
 * Which days of the week are worked.
 *
 * The weekend is chosen by deselecting working days rather than by picking days off, because
 * that is the shape the rule is stored in and a screen that inverts it would have to keep
 * the two in step. The prose underneath is what makes it readable either way: tick Sunday to
 * Thursday and it says "Friday and Saturday", which is the sentence HR started with.
 */
function WorkingDayPicker({
  onChange,
  workingDays,
}: {
  workingDays: number[];
  onChange: (days: number[]) => void;
}): React.JSX.Element {
  function toggle(iso: number): void {
    onChange(
      workingDays.includes(iso)
        ? workingDays.filter((day) => day !== iso)
        : [...workingDays, iso].sort((a, b) => a - b),
    );
  }

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-semibold tracking-wide text-ink-700">Working days</legend>
      <div className="flex flex-wrap gap-2">
        {WEEKDAYS.map((day) => {
          const working = workingDays.includes(day.iso);

          return (
            <button
              key={day.iso}
              type="button"
              aria-pressed={working}
              onClick={() => toggle(day.iso)}
              className={cn(
                'rounded-xl px-4 py-2 text-sm font-semibold ring-1 transition-all duration-200 ease-out',
                working
                  ? 'bg-brand-500 text-white ring-brand-500 hover:bg-brand-600'
                  : 'bg-white text-ink-500 ring-line-400 hover:bg-brand-50 hover:text-brand-700 hover:ring-brand-200',
              )}
            >
              {day.short}
            </button>
          );
        })}
      </div>
      <p className="text-xs leading-relaxed text-ink-400">
        {workingDays.length === 0
          ? 'At least one working day is required.'
          : `Weekly day off: ${describeWeekend(workingDays)}. Days off are not counted against leave and do not register as absences.`}
      </p>
    </fieldset>
  );
}

/**
 * The day's slots: a name and the time it runs, and nothing else to set.
 *
 * Every slot is renamable and removable, with no privileged ones. That matters more than it
 * looks: an office that runs a single combined break rather than a separate lunch and game
 * hour needs to merge them, and one that stops observing a slot needs it gone rather than
 * greyed out. Locking any row would make the form describe a day the organisation does not
 * actually have.
 *
 * An empty list is a legitimate answer, so there is no minimum and no warning about it.
 */
function SlotEditor({
  breaks,
  onChange,
}: {
  breaks: PolicyBreakInput[];
  onChange: (breaks: PolicyBreakInput[]) => void;
}): React.JSX.Element {
  function patch(index: number, changes: Partial<PolicyBreakInput>): void {
    onChange(breaks.map((item, at) => (at === index ? { ...item, ...changes } : item)));
  }

  // A suggestion already in the list is not offered again, so a second click cannot create a
  // duplicate "Lunch". Compared case-insensitively because "lunch" and "Lunch" are the same
  // slot to everybody except a string comparison.
  const unused = SLOT_SUGGESTIONS.filter(
    (suggestion) =>
      !breaks.some((item) => item.name.trim().toLowerCase() === suggestion.name.toLowerCase()),
  );

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-sm font-semibold tracking-wide text-ink-700">Daily slots</legend>

      {breaks.length === 0 ? (
        <p className="text-sm text-ink-400">
          No slots. Add one below, or leave it empty for a day with no scheduled breaks.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {breaks.map((item, index) => (
            // The index is the key because a slot has no id until it is saved, and these rows
            // are only ever edited in place -- never reordered.
            <li
              key={index}
              className="flex flex-wrap items-end gap-3 rounded-xl border border-line-300 bg-surface-subtle/60 p-3"
            >
              <Field label="Slot name" className="min-w-[150px] flex-1">
                {(props) => (
                  <Input
                    {...props}
                    value={item.name}
                    maxLength={60}
                    placeholder="Lunch"
                    onChange={(event) => patch(index, { name: event.target.value })}
                  />
                )}
              </Field>
              <Field label="From" className="w-[130px]">
                {(props) => (
                  <Input
                    {...props}
                    type="time"
                    value={item.startTime}
                    onChange={(event) => patch(index, { startTime: event.target.value })}
                  />
                )}
              </Field>
              <Field label="To" className="w-[130px]">
                {(props) => (
                  <Input
                    {...props}
                    type="time"
                    value={item.endTime}
                    onChange={(event) => patch(index, { endTime: event.target.value })}
                  />
                )}
              </Field>
              <Button
                variant="secondary"
                size="sm"
                type="button"
                className="mb-3"
                aria-label={`Remove ${item.name || 'slot'}`}
                onClick={() => onChange(breaks.filter((_, at) => at !== index))}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        {unused.map((suggestion) => (
          <button
            key={suggestion.name}
            type="button"
            onClick={() => onChange([...breaks, { ...suggestion }])}
            className="rounded-lg px-3 py-1.5 text-xs font-semibold text-brand-600 ring-1 ring-brand-200 transition-colors duration-150 hover:bg-brand-50"
          >
            {`+ ${suggestion.name}`}
          </button>
        ))}
        <button
          type="button"
          onClick={() => onChange([...breaks, { name: '', startTime: '12:00', endTime: '12:30' }])}
          className="rounded-lg px-3 py-1.5 text-xs font-semibold text-ink-500 ring-1 ring-line-400 transition-colors duration-150 hover:bg-surface-subtle"
        >
          + Add slot
        </button>
      </div>

      <p className="text-xs leading-relaxed text-ink-400">
        Name each slot whatever the office calls it. Combine two into one if that is how the day
        actually runs, or remove a slot entirely.
      </p>
    </fieldset>
  );
}
