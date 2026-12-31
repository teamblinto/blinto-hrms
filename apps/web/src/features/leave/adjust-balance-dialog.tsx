import { dayLabel, fmt, typeLabel } from '@repo/domain';
import type { IsoDate, PersonBalance } from '@repo/types';
import { useState } from 'react';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Call } from '@/design/call';
import { useConfirm } from '@/design/confirm-context';
import { Dialog } from '@/design/dialog';
import { Field, Textarea, UnitInput } from '@/design/field';
import { MESSAGES } from '@/design/messages';
import { Select } from '@/design/select';
import { useToast } from '@/design/toast-context';
import { Who } from '@/design/who';
import { ApiError } from '@/lib/api-client';
import { useToday } from '@/lib/clock';
import { firstName } from '@/lib/first-name';

import { useAdjustBalance, usePersonBalance } from './api';
import { readStart, STARTS_NOW, startText } from './start';
import { StartField } from './start-field';

const yearOf = (d: IsoDate): string => d.slice(0, 4);

/** Allocated days of a type on a date, without days carried from last year (`daysFor`). */
function allocated(d: PersonBalance, type: string, on: IsoDate, today: IsoDate): number {
  const b = d.balances.find((x) => x.type === type);
  const e = d.events.find((x) => x.type === type);
  const x = b ?? e;
  if (!x) return 0;
  if (yearOf(on) !== yearOf(today)) return x.nextYear;

  return x.next && x.next.startsOn <= on ? x.next.days : b ? b.total - b.carried : (e?.days ?? 0);
}

function AdjustForm({
  d,
  first,
  onClose,
}: {
  d: PersonBalance;
  first: string;
  onClose: () => void;
}): React.JSX.Element {
  const today = useToday();
  const toast = useToast();
  const confirm = useConfirm();
  const adjust = useAdjustBalance();
  const [type, setType] = useState(first);
  const [total, setTotal] = useState(String(allocated(d, first, today, today)));
  const [start, setStart] = useState(STARTS_NOW);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const clear = (key: string) => {
    setErrors((x) => ({ ...x, [key]: '' }));
  };
  const names = [...d.balances, ...d.events].map((x) => ({ value: x.type, label: x.name }));
  const word = typeLabel(names.find((x) => x.value === type)?.label ?? type);
  const on = start.later && start.date > today ? start.date : today;
  const was = allocated(d, type, on, today);
  const n = Number(total);
  const b = d.balances.find((x) => x.type === type);

  /** Shows what the change does before it is saved (`adjPreview`). */
  const preview = () => {
    if (total === '' || !(n >= 0))
      return <Call kind="info">{`Now ${dayLabel(was)}. Type the new number of days.`}</Call>;
    if (n === was)
      return (
        <Call kind="info">{`${word} is ${dayLabel(was)} now. Change the number to increase or decrease it.`}</Call>
      );
    // A later year starts with a fresh balance, so only the allocated days are known.
    const left =
      b && yearOf(on) === yearOf(today)
        ? ` Remaining goes from ${String(b.left)} to ${dayLabel(Math.max(0, n + b.carried - b.used - b.booked))}.`
        : '';
    return (
      <Call kind={n > was ? 'ok' : 'warn'}>
        {`${n > was ? 'Increase' : 'Decrease'} of ${dayLabel(Math.abs(n - was))}: ${String(was)} to ${dayLabel(n)}.${left}`}
      </Call>
    );
  };

  const onSubmit = async () => {
    const { startsOn, error } = readStart(start, today);
    const bad: Record<string, string> = {};
    if (!total.trim()) bad.total = MESSAGES.required;
    else if (!(n >= 0 && n <= 365) || n % 0.5) bad.total = 'Enter 0 to 365, in half day steps.';
    else if (n === was) bad.total = 'Enter a different number of days.';
    if (error) bad.startsOn = error;
    if (!reason.trim()) bad.reason = MESSAGES.required;
    setErrors(bad);
    if (Object.keys(bad).length) return;
    const yes = await confirm({
      title: 'Change leave balance?',
      text: `${d.person.fullName}, ${word.toLowerCase()}: ${String(was)} to ${dayLabel(n)}. ${startText(startsOn)} ${firstName(d.person.fullName)} gets an Inbox message with the reason.`,
      yes: 'Save change',
      cls: 'pri',
    });
    if (!yes) return;
    try {
      await adjust.mutateAsync({
        userId: d.person.id,
        type,
        total: n,
        startsOn,
        reason: reason.trim(),
      });
      toast(startsOn ? `Change starts on ${fmt(startsOn)}` : 'Leave balance updated');
      onClose();
    } catch (cause) {
      if (cause instanceof ApiError && cause.details)
        setErrors(
          Object.fromEntries(Object.entries(cause.details).map(([k, v]) => [k, v[0] ?? ''])),
        );
      else toast(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return (
    <Dialog
      title="Adjust leave balance"
      sub="Only this person. The leave rules stay the same."
      onClose={onClose}
      onSubmit={() => void onSubmit()}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls="pri" type="submit" disabled={adjust.isPending}>
            Review change
          </Button>
        </>
      }
    >
      <div className="form">
        <div className="full">
          <Who person={d.person} sub={d.person.departmentName ?? ''} />
        </div>
        <Field label="Leave category" error={errors.type}>
          <Select
            options={names}
            required
            value={type}
            onChange={(t) => {
              setType(t);
              setTotal(String(allocated(d, t, on, today)));
              setErrors({});
            }}
          />
        </Field>
        <Field label="Allocated days" unit error={errors.total}>
          <UnitInput
            required
            min={0}
            max={365}
            step={0.5}
            inputMode="decimal"
            value={total}
            onChange={(e) => {
              setTotal(e.currentTarget.value);
              clear('total');
            }}
          />
        </Field>
        <div className="full" aria-live="polite">
          {preview()}
        </div>
        <StartField
          value={start}
          error={errors.startsOn}
          onChange={(v) => {
            setStart(v);
            clear('startsOn');
          }}
        />
        <Field label="Reason" full error={errors.reason}>
          <Textarea
            required
            maxLength={500}
            placeholder="Why the days change. The employee will see this."
            value={reason}
            onChange={(e) => {
              setReason(e.currentTarget.value);
              clear('reason');
            }}
          />
        </Field>
      </div>
    </Dialog>
  );
}

/** "Adjust leave balance" (`ladj`, entitle.js): `?id=` the person, `?t=` the leave type. */
export default function AdjustBalanceDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const d = usePersonBalance(params.get('id') ?? '').data;
  if (!d?.canAdjust) return null;
  const types = [...d.balances, ...d.events].map((x) => x.type);
  const first = types.find((t) => t === params.get('t')) ?? types[0];
  if (!first) return null;

  return <AdjustForm d={d} first={first} onClose={onClose} />;
}
