import { useState } from 'react';

import type { LeaveAutoApproval, LeavePolicyTier, LeaveType } from '@repo/types';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Select, Toggle } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import {
  useCreateLeaveType,
  useLeaveTypes,
  useRecalculateEntitlements,
  useUpdateLeaveType,
} from '@/data/queries';
import { useToast } from '@/components/ui/toast-context';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/cn';

import { SaveError, SettingsPanel } from './settings-shared';

/**
 * `Study Leave` → `STUDY_LEAVE`.
 *
 * The code is the stable machine identifier and can never change afterwards, so it is
 * derived from the name rather than asked for: one fewer field to explain, and nobody has to
 * be told what an upper-snake-case identifier is. The word "Leave" is dropped because every
 * one of these is leave — `ANNUAL` reads better than `ANNUAL_LEAVE` in an audit log.
 */
/** The notice policy in a phrase, for the list row. */
function describePolicy(type: LeaveType): string {
  const extras = [
    type.monthlyLimitDays !== null ? `max ${String(type.monthlyLimitDays)}d/month` : null,
    type.halfDayFundingOrder !== null ? 'half days' : null,
  ].filter(Boolean);
  const suffix = extras.length > 0 ? ` · ${extras.join(' · ')}` : '';

  if (type.autoApproval === 'ALWAYS') {
    return `HR approves · any notice${suffix}`;
  }

  if (type.autoApproval === 'BY_NOTICE') {
    const bands = [...type.policyTiers]
      .sort((left, right) => left.upToDays - right.upToDays)
      .map((tier) => `${String(tier.upToDays)}d at ${String(tier.noticeDays)}d notice`)
      .join(', ');

    return `HR approves · ${bands || 'no bands set'}${suffix}`;
  }

  return `HR approves · no notice rule${suffix}`;
}

function codeFrom(name: string): string {
  return name
    .toUpperCase()
    .replace(/\bLEAVE\b/g, '')
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

export interface LeaveTypesSectionProps {
  /** False for an employee, who may read the allocations but not set them. */
  canEdit: boolean;
}

/**
 * Leave types, and how each one reaches an employee's balance.
 *
 * Two kinds, and the difference is worth stating plainly because it decides what the numbers
 * on this panel mean. A *granted* type gives everybody the same allocation for the leave
 * year, however long they have worked here. An *earned* type gives nobody anything to begin
 * with and credits one day for every so many office working days that pass, counted from the
 * joining date -- so somebody who joins in December ends the year with a fortnight's worth
 * less than a colleague who was here all along, which is the point of it.
 */
export function LeaveTypesSection({ canEdit }: LeaveTypesSectionProps): React.JSX.Element {
  // Retired types included: reinstating one is impossible if it cannot be seen, and a
  // retired type is still the label on every request ever filed under it.
  const leaveTypes = useLeaveTypes(true);
  const update = useUpdateLeaveType();
  const recalculate = useRecalculateEntitlements();
  const toast = useToast();
  const [editing, setEditing] = useState<LeaveType | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const items = leaveTypes.data ?? [];
  // Offered only when something actually earns, so the control does not sit there inviting a
  // press that could do nothing.
  const hasEarnedType = items.some((type) => type.isActive && type.accrualWorkingDays);

  function applyAccrual(): void {
    setError(null);
    recalculate.mutate(undefined, {
      onSuccess: (summary) => {
        toast.success(
          summary.changed > 0
            ? `${String(summary.changed)} entitlement(s) updated`
            : 'Entitlements already up to date',
          {
            description:
              summary.unresolved > 0
                ? `${String(summary.unresolved)} employee(s) are entitled to nothing: no joining date, or a probation that has not finished.`
                : 'Every employee has the entitlement their eligible working days come to.',
          },
        );
      },
      onError: (cause) => {
        const message =
          cause instanceof ApiError ? cause.message : 'Could not recalculate entitlements.';
        setError(message);
        toast.error('Not recalculated', { description: message });
      },
    });
  }

  function retire(type: LeaveType, isActive: boolean): void {
    setError(null);
    update.mutate(
      { id: type.id, isActive },
      {
        onSuccess: () => {
          toast.success(isActive ? `${type.name} reinstated` : `${type.name} retired`, {
            description: isActive
              ? 'Employees can apply against it again.'
              : 'It is no longer offered on the application form. Filed requests keep it.',
          });
        },
        onError: (cause) => {
          const message = cause instanceof ApiError ? cause.message : 'Could not save that change.';
          setError(message);
          toast.error('Not saved', { description: message });
        },
      },
    );
  }

  return (
    <SettingsPanel
      title="Leave Types"
      description="A granted type gives every employee the same allocation each leave year. An earned type starts at nothing and credits a day for every so many office working days worked through, counted from each person's joining date."
      readOnlyNote={
        canEdit
          ? undefined
          : 'Only HR and administrators can add a leave type or change an allocation.'
      }
      action={
        canEdit ? (
          <span className="flex flex-wrap items-center gap-3">
            {/*
              Earned leave is credited by a nightly job, so switching a type to earned -- or
              correcting a joining date -- otherwise shows nothing at all until the small
              hours, which reads as a broken feature. The run is idempotent, so this is safe
              to press at any time and as often as you like.
            */}
            {hasEarnedType ? (
              <Button
                variant="secondary"
                className="rounded-lg"
                disabled={recalculate.isPending}
                onClick={applyAccrual}
              >
                {recalculate.isPending ? 'Recalculating…' : 'Recalculate entitlements'}
              </Button>
            ) : null}
            <Button className="rounded-lg" onClick={() => setEditing('new')}>
              Add leave type
            </Button>
          </span>
        ) : undefined
      }
    >
      <SaveError message={error} />

      {leaveTypes.isPending ? (
        <p role="status" className="py-8 text-center text-sm text-ink-400">
          Loading…
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((type) => (
            <li
              key={type.id}
              className={cn(
                'flex flex-wrap items-center gap-4 rounded-xl border border-line-300 bg-white px-4 py-3.5',
                'transition-all duration-200 ease-out hover:border-brand-200 hover:shadow-card',
                // Retired types stay legible but recede, so the active list reads first.
                !type.isActive && 'opacity-60',
              )}
            >
              <span
                aria-hidden="true"
                className="size-3 shrink-0 rounded-full ring-2 ring-white"
                style={{ backgroundColor: type.color }}
              />

              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink-800">
                  {type.name}
                  {type.isPaid ? null : (
                    <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-[11px] font-semibold text-ink-500 ring-1 ring-line-300">
                      Unpaid
                    </span>
                  )}
                  {type.isActive ? null : (
                    <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-[11px] font-semibold text-ink-500 ring-1 ring-line-300">
                      Retired
                    </span>
                  )}
                </p>
                <p className="mt-0.5 truncate text-xs text-ink-400">
                  {`${type.code} · ${describePolicy(type)}`}
                </p>
              </div>

              {/*
                An earned type has no fixed allocation to show, so the rule is shown instead.
                Printing "0 days" beside Annual Leave would read as a misconfiguration when it
                is in fact working exactly as intended.
              */}
              <span className="shrink-0 rounded-full bg-brand-50 px-3 py-1 text-sm font-bold text-brand-700 tabular-nums">
                {type.accrualWorkingDays
                  ? `1 day / ${String(type.accrualWorkingDays)} working days`
                  : `${String(type.defaultDays)} day${type.defaultDays === 1 ? '' : 's'}`}
              </span>

              {canEdit ? (
                <span className="flex shrink-0 items-center gap-3">
                  <Button variant="secondary" size="sm" onClick={() => setEditing(type)}>
                    Edit
                  </Button>
                  {/*
                    A switch rather than a delete button, and that is the whole point:
                    removing a type would strand every request filed under it, so retiring
                    is the only thing on offer and it is reversible.
                  */}
                  <Toggle
                    checked={type.isActive}
                    onChange={(next) => retire(type, next)}
                    label={`${type.isActive ? 'Retire' : 'Reinstate'} ${type.name}`}
                  />
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {!leaveTypes.isPending && items.length === 0 ? (
        <p className="py-8 text-center text-sm text-ink-400">
          No leave types yet. Add one to let employees apply.
        </p>
      ) : null}

      {editing ? (
        <LeaveTypeDialog
          existing={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </SettingsPanel>
  );
}

/**
 * Add or edit one leave type.
 *
 * The code is shown on an edit but never editable: balances, requests, and audit entries all
 * reference it, so renaming it would break the link between a filed request and its type.
 * The display name is free to change, which is what people actually want when they say they
 * want to rename a leave type.
 */
function LeaveTypeDialog({
  existing,
  onClose,
}: {
  existing: LeaveType | null;
  onClose: () => void;
}): React.JSX.Element {
  const create = useCreateLeaveType();
  const update = useUpdateLeaveType();
  const toast = useToast();
  const [name, setName] = useState(existing?.name ?? '');
  const [days, setDays] = useState(String(existing?.defaultDays ?? 0));
  const [color, setColor] = useState(existing?.color ?? '#0048b5');
  const [isPaid, setIsPaid] = useState(existing?.isPaid ?? true);
  const [earned, setEarned] = useState(Boolean(existing?.accrualWorkingDays));
  /*
   * A second allocation, for employees still serving a qualifying period.
   *
   * Sick leave is what it exists for: three days on probation or an internship, the full
   * allowance once confirmed. Off for every other type, where the one figure applies to
   * everybody -- and switching it off sends null rather than zero, because "no distinction"
   * and "no days" are different answers and zero would leave probationers with nothing.
   */
  const [splitByProbation, setSplitByProbation] = useState(
    existing?.probationDefaultDays !== null && existing?.probationDefaultDays !== undefined,
  );
  const [probationDays, setProbationDays] = useState(String(existing?.probationDefaultDays ?? 3));
  // Eighteen is the figure in the Labour Act, and the one an organisation is most likely to
  // want, so it is the value offered rather than a blank field.
  const [rateDays, setRateDays] = useState(String(existing?.accrualWorkingDays ?? 18));
  /*
   * The notice policy: how a request of this type reaches a decision.
   *
   * Defaults to a manager's decision for a new type, which is what every type did before the
   * policy existed and the safe answer for one nobody has written a rule for yet.
   */
  const [autoApproval, setAutoApproval] = useState<LeaveAutoApproval>(
    existing?.autoApproval ?? 'NEVER',
  );
  const [tiers, setTiers] = useState<LeavePolicyTier[]>(
    existing?.policyTiers.length ? existing.policyTiers : [{ upToDays: 1, noticeDays: 3 }],
  );
  const [requiresHandover, setRequiresHandover] = useState(existing?.requiresHandover ?? true);
  const [monthlyLimit, setMonthlyLimit] = useState(
    existing?.monthlyLimitDays == null ? '' : String(existing.monthlyLimitDays),
  );
  const [halfDayOrder, setHalfDayOrder] = useState(
    existing?.halfDayFundingOrder == null ? '' : String(existing.halfDayFundingOrder),
  );
  const [error, setError] = useState<string | null>(null);

  const saving = create.isPending || update.isPending;
  const defaultDays = Number(days);
  const accrualWorkingDays = Number(rateDays);
  // Only the field that is actually in use has to be valid: the other one is not sent.
  const amountValid = earned
    ? Number.isInteger(accrualWorkingDays) && accrualWorkingDays >= 1 && accrualWorkingDays <= 365
    : Number.isFinite(defaultDays) && defaultDays >= 0;
  const tiersValid =
    autoApproval !== 'BY_NOTICE' ||
    (tiers.length > 0 &&
      tiers.every(
        (tier) =>
          Number.isInteger(tier.upToDays) &&
          tier.upToDays >= 1 &&
          Number.isInteger(tier.noticeDays) &&
          tier.noticeDays >= 0,
      ));
  const valid = name.trim().length > 0 && amountValid && tiersValid;

  /** The policy fields, sent on create and update alike so the two cannot drift. */
  const policy = {
    autoApproval,
    // Bands only mean anything under BY_NOTICE; an empty list is what the other two store.
    policyTiers: autoApproval === 'BY_NOTICE' ? tiers : [],
    requiresHandover,
    // Blank is "no cap" and "no half days", which the server stores as null.
    monthlyLimitDays: monthlyLimit.trim() === '' ? null : Number(monthlyLimit),
    halfDayFundingOrder: halfDayOrder.trim() === '' ? null : Number(halfDayOrder),
  };

  function submit(event: React.FormEvent): void {
    event.preventDefault();
    setError(null);

    if (!valid) {
      setError(
        earned
          ? 'A name and a whole number of working days between 1 and 365 are required.'
          : 'A name and a whole or half number of days are required.',
      );

      return;
    }

    const onError = (cause: unknown): void => {
      const message = cause instanceof ApiError ? cause.message : 'Could not save that leave type.';
      setError(message);
      toast.error('Leave type not saved', { description: message });
    };

    const onSuccess = (): void => {
      onClose();
      toast.success(existing ? `${name.trim()} updated` : `${name.trim()} added`, {
        description: earned
          ? `Earned: 1 day per ${String(accrualWorkingDays)} office working days, ${isPaid ? 'paid' : 'unpaid'}.`
          : `${String(defaultDays)} day(s) per leave year, ${isPaid ? 'paid' : 'unpaid'}.`,
      });
    };

    /*
     * The flat allocation is left untouched on an earned type rather than zeroed.
     *
     * Nothing reads it while the type earns, so clearing it would gain nothing -- and it is
     * what should come back if earning is ever switched off again. Zeroing would silently
     * turn "15 days a year" into "no days a year" the moment somebody flipped the switch
     * twice.
     */
    const amount = earned ? { accrualWorkingDays } : { defaultDays };
    /*
     * Null when the split is off, not omitted.
     *
     * Omitting it would leave a previously configured probation allowance in place, so a
     * type switched back to one figure for everybody would carry on giving probationers a
     * different one -- invisibly, because the field would be gone from the form.
     */
    const probationAmount =
      earned || !splitByProbation
        ? { probationDefaultDays: null }
        : { probationDefaultDays: Number(probationDays) };

    if (existing) {
      update.mutate(
        {
          id: existing.id,
          name: name.trim(),
          color,
          isPaid,
          ...amount,
          ...probationAmount,
          // Explicitly null when switching earning off, because omitting the field would
          // leave the old rate in place and the type would carry on accruing.
          ...(earned ? {} : { accrualWorkingDays: null }),
          ...policy,
        },
        { onError, onSuccess },
      );
    } else {
      create.mutate(
        { code: codeFrom(name), name: name.trim(), color, isPaid, ...amount, ...policy },
        { onError, onSuccess },
      );
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={existing ? `Edit ${existing.name}` : 'Add leave type'}
      description={
        earned
          ? 'Nobody starts with any of this type. A day is credited each time the set number of office working days has passed, counted from the joining date. Changing the rate only affects days not yet earned.'
          : existing
            ? 'Changing the allocation applies to balances from the next leave year; days already granted stay as they are.'
            : 'Every employee is granted this allocation each leave year.'
      }
      footer={
        <span className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="leave-type-form" disabled={saving || !valid}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </span>
      }
    >
      <form id="leave-type-form" onSubmit={submit} className="flex flex-col gap-5">
        <Field
          label="Name"
          required
          hint={
            existing
              ? `Identifier: ${existing.code} — fixed, because filed requests reference it.`
              : name.trim()
                ? `Identifier: ${codeFrom(name) || '—'} — set once and never changes.`
                : 'Shown to employees on the application form.'
          }
        >
          {(props) => (
            <Input
              {...props}
              value={name}
              maxLength={100}
              placeholder="Annual Leave"
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>

        {/*
          Which of the two kinds this is, and it sits above the amount deliberately: it decides
          what the amount below even means. Asking for "days per year" first and only then
          revealing that the number is ignored would be the wrong way round.
        */}
        <label className="flex items-center justify-between gap-4 rounded-xl border border-line-300 px-4 py-3">
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-ink-700">Earned over time</span>
            <span className="block text-xs text-ink-400">
              Employees start at zero and earn days as office working days pass, counted from their
              joining date. Off grants everybody the same allocation each leave year.
            </span>
          </span>
          <Toggle checked={earned} onChange={setEarned} label="Earned over time" />
        </label>

        <div className="grid gap-5 sm:grid-cols-2">
          {earned ? (
            <Field
              label="Working days per earned day"
              required
              hint="18 earns one day of leave for every 18 days the office is open."
            >
              {(props) => (
                <Input
                  {...props}
                  type="number"
                  min={1}
                  max={365}
                  step={1}
                  value={rateDays}
                  onChange={(event) => setRateDays(event.target.value)}
                />
              )}
            </Field>
          ) : (
            <>
              <Field label="Days per year" required hint="Half days are allowed, e.g. 12.5.">
                {(props) => (
                  <Input
                    {...props}
                    type="number"
                    min={0}
                    max={365}
                    step={0.5}
                    value={days}
                    onChange={(event) => setDays(event.target.value)}
                  />
                )}
              </Field>

              {/*
                The second allowance, for people who have not finished qualifying yet.

                Offered on every type rather than only on sick leave, because nothing here
                knows which type is which -- and an organisation that wants a reduced
                allowance on another type should not need a code change to say so.
              */}
              <label className="flex items-start gap-3 text-sm text-ink-700">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-brand-500"
                  checked={splitByProbation}
                  onChange={(event) => setSplitByProbation(event.target.checked)}
                />
                <span>
                  <span className="font-semibold">A different allowance during probation</span>
                  <span className="mt-0.5 block text-xs text-ink-400">
                    For employees on probation or an internship. Off means the figure above applies
                    to everybody.
                  </span>
                </span>
              </label>

              {splitByProbation ? (
                <Field
                  label="Days during probation or internship"
                  required
                  hint="Applies until the employee's type stops restricting which leave they may take."
                >
                  {(props) => (
                    <Input
                      {...props}
                      type="number"
                      min={0}
                      max={365}
                      step={0.5}
                      value={probationDays}
                      onChange={(event) => setProbationDays(event.target.value)}
                    />
                  )}
                </Field>
              ) : null}
            </>
          )}

          <Field label="Colour" hint="Used by the balance bars and calendar chips.">
            {(props) => (
              <Input
                {...props}
                type="color"
                value={color}
                // A colour input ignores padding and renders a tiny swatch; the height
                // matches the other controls so the row does not look broken.
                className="h-[50px] cursor-pointer px-2 py-1"
                onChange={(event) => setColor(event.target.value)}
              />
            )}
          </Field>
        </div>

        {/*
          The notice policy. Every request of every type is approved or rejected by HR; what this
          decides is whether a request counts as late on the leave score.
        */}
        <Field
          label="Notice policy"
          hint={
            autoApproval === 'ALWAYS'
              ? 'In policy however late it is filed, so it never costs points. For leave nobody can plan, such as sick leave. HR still approves every request.'
              : autoApproval === 'BY_NOTICE'
                ? 'Filed with less notice than its band asks, it counts as a late request and costs 10 points on the leave score. HR still approves every request.'
                : 'No notice rule: never counts as late. HR still approves every request.'
          }
        >
          {(props) => (
            <Select
              {...props}
              value={autoApproval}
              options={[
                { label: 'No notice rule', value: 'NEVER' },
                { label: 'Needs notice, by length', value: 'BY_NOTICE' },
                { label: 'Any notice is fine', value: 'ALWAYS' },
              ]}
              onChange={(event) => setAutoApproval(event.target.value as LeaveAutoApproval)}
            />
          )}
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Monthly limit (days)"
            hint="The most days one employee may request per calendar month, pending included. Blank for no limit. Casual Leave is 2."
          >
            {(props) => (
              <Input
                {...props}
                type="number"
                min={0.5}
                max={31}
                step={0.5}
                value={monthlyLimit}
                onChange={(event) => setMonthlyLimit(event.target.value)}
              />
            )}
          </Field>
          <Field
            label="Half-day order"
            hint="Allows half days and sets which balance pays first (1 = first). Blank for no half days. Casual 1, Annual 2."
          >
            {(props) => (
              <Input
                {...props}
                type="number"
                min={1}
                max={100}
                step={1}
                value={halfDayOrder}
                onChange={(event) => setHalfDayOrder(event.target.value)}
              />
            )}
          </Field>
        </div>

        {autoApproval === 'BY_NOTICE' ? (
          <div className="flex flex-col gap-3 rounded-xl border border-line-300 px-4 py-3">
            <p className="text-sm font-semibold text-ink-700">Notice bands</p>
            <p className="text-xs text-ink-400">
              Leave up to this many working days needs this many days of warning. A request longer
              than every band always goes to the manager.
            </p>
            {tiers.map((tier, index) => (
              <div key={index} className="grid grid-cols-[1fr_1fr_auto] items-end gap-3">
                <Field label={index === 0 ? 'Up to (days)' : ''}>
                  {(props) => (
                    <Input
                      {...props}
                      type="number"
                      min={1}
                      max={365}
                      step={1}
                      aria-label={`Band ${String(index + 1)}: up to days`}
                      value={String(tier.upToDays)}
                      onChange={(event) =>
                        setTiers((current) =>
                          current.map((one, at) =>
                            at === index ? { ...one, upToDays: Number(event.target.value) } : one,
                          ),
                        )
                      }
                    />
                  )}
                </Field>
                <Field label={index === 0 ? 'Notice (days)' : ''}>
                  {(props) => (
                    <Input
                      {...props}
                      type="number"
                      min={0}
                      max={365}
                      step={1}
                      aria-label={`Band ${String(index + 1)}: days of notice`}
                      value={String(tier.noticeDays)}
                      onChange={(event) =>
                        setTiers((current) =>
                          current.map((one, at) =>
                            at === index ? { ...one, noticeDays: Number(event.target.value) } : one,
                          ),
                        )
                      }
                    />
                  )}
                </Field>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={tiers.length === 1}
                  aria-label={`Remove band ${String(index + 1)}`}
                  onClick={() => setTiers((current) => current.filter((_, at) => at !== index))}
                >
                  Remove
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="self-start"
              disabled={tiers.length >= 10}
              onClick={() =>
                setTiers((current) => {
                  const last = current.at(-1);

                  return [
                    ...current,
                    {
                      upToDays: (last?.upToDays ?? 0) + 2,
                      noticeDays: (last?.noticeDays ?? 0) + 7,
                    },
                  ];
                })
              }
            >
              Add a band
            </Button>
          </div>
        ) : null}

        <label className="flex items-center justify-between gap-4 rounded-xl border border-line-300 px-4 py-3">
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-ink-700">Needs a handover</span>
            <span className="block text-xs text-ink-400">
              Not used at the moment: handover tracking is disabled, so no handover is asked for and
              no points are deducted, whatever this says.
            </span>
          </span>
          <Toggle
            checked={requiresHandover}
            onChange={setRequiresHandover}
            label="Needs a handover"
          />
        </label>

        <label className="flex items-center justify-between gap-4 rounded-xl border border-line-300 px-4 py-3">
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-ink-700">Paid leave</span>
            <span className="block text-xs text-ink-400">
              Recorded on the type. Payroll is not wired up yet, so nothing is deducted today.
            </span>
          </span>
          <Toggle checked={isPaid} onChange={setIsPaid} label="Paid leave" />
        </label>

        <SaveError message={error} />
      </form>
    </Modal>
  );
}
