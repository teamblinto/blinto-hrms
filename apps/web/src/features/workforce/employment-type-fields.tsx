import type { EmployeeType } from '@repo/types';
import { useState } from 'react';

import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { useEmployeeTypes } from '@/data/queries';
import { formatMediumDate } from '@/lib/format';

export interface EmploymentTypeFieldsProps {
  /** Pre-selects a type when editing somebody who already has one. */
  defaultTypeId?: string | null;
  defaultDurationMonths?: number | null;
  /**
   * The joining date as it currently stands in the form.
   *
   * Only used to show the period end before saving. The server computes the stored value
   * from its own copy of the joining date, so a stale preview here can mislead but never
   * write anything.
   */
  joinedOn?: string;
  /**
   * A period end already on the record, for a permanent type that states one.
   *
   * Pre-filled so that editing anything else about somebody does not quietly retract the
   * probation date HR recorded earlier: the field is submitted with the form, and an empty
   * one means "there was no probation".
   */
  defaultPeriodEndDate?: string | null;
}

/**
 * The last day of a period, previewed as HR types the duration.
 *
 * Deliberately a copy of the server's rule rather than a request: the point is to answer
 * "when does this end" while the form is still open, and a round trip per keystroke would
 * answer it too late to be useful. The server recomputes on save and its answer is the one
 * stored, so the two can only disagree on screen and never in the database.
 *
 * Three months from 1 April ends on 30 June -- the day before the same date recurs -- and a
 * short month clamps rather than overflowing into the next.
 */
function previewPeriodEnd(joinedOn: string, months: number): string | null {
  if (!joinedOn || !Number.isInteger(months) || months <= 0) {
    return null;
  }

  const year = Number(joinedOn.slice(0, 4));
  const month = Number(joinedOn.slice(5, 7));
  const day = Number(joinedOn.slice(8, 10));

  if (!year || !month || !day) {
    return null;
  }

  const target = new Date(Date.UTC(year, month - 1 + months, 1, 12));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0, 12),
  ).getUTCDate();
  const anniversary = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(day, lastDay), 12),
  );

  anniversary.setUTCDate(anniversary.getUTCDate() - 1);

  return anniversary.toISOString().slice(0, 10);
}

/**
 * Employee type, and the duration the types that need one demand.
 *
 * Shared by all three places somebody's employment is set -- onboarding, approving a signup,
 * and editing an employee -- because the rule is one rule and three copies of it would drift
 * the first time one of them was corrected.
 *
 * The duration field appears only for a type that says it needs one, read from the type's
 * own `requiresDuration` flag rather than from its name. Renaming Probation, or adding a
 * sixth type that also needs a duration, changes nothing here.
 */
export function EmploymentTypeFields({
  defaultTypeId,
  defaultDurationMonths,
  defaultPeriodEndDate,
  joinedOn,
}: EmploymentTypeFieldsProps): React.JSX.Element {
  const employeeTypes = useEmployeeTypes();
  const [typeId, setTypeId] = useState(defaultTypeId ?? '');
  const [months, setMonths] = useState(defaultDurationMonths ? String(defaultDurationMonths) : '');
  /*
   * A stored end date equal to the joining date is what "no qualifying period" looks like on
   * the row -- every employment has a period, and a permanent hire's begins and ends the day
   * they joined. Showing it would present that as a probation that ended on day one, so the
   * field starts empty and only a genuine earlier period pre-fills it.
   */
  const [periodEndDate, setPeriodEndDate] = useState(
    defaultPeriodEndDate && defaultPeriodEndDate !== joinedOn ? defaultPeriodEndDate : '',
  );

  const types: EmployeeType[] = employeeTypes.data ?? [];
  const selected = types.find((type) => type.id === typeId);
  const periodEnd =
    selected?.requiresDuration && joinedOn ? previewPeriodEnd(joinedOn, Number(months)) : null;
  /*
   * Asked only where it can be answered, and where it changes anything.
   *
   * A type with a duration derives its own end date, so a second answer could only
   * contradict the first. A type that earns no annual leave at all -- an internship -- has
   * nothing for the date to decide. What is left is a permanent employment that earns
   * leave, which is exactly the person whose probation is already behind them.
   */
  const asksPeriodEnd = Boolean(
    selected && !selected.requiresDuration && selected.annualLeaveEligible,
  );

  return (
    <>
      <Field
        label="Employee type"
        required
        hint={
          selected?.description ??
          'Decides annual leave: a probationer earns nothing until probation ends, an intern nothing at all.'
        }
      >
        {(props) => (
          <Select
            {...props}
            required
            name="employeeTypeId"
            value={typeId}
            onChange={(event) => setTypeId(event.target.value)}
            options={types.map((type) => ({ label: type.name, value: type.id }))}
            placeholder="Select employee type"
          />
        )}
      </Field>

      {/*
        Only for the types that need it, and required when shown. The server refuses a
        duration-requiring type without one and names the type in the message, so a form that
        got this wrong would still be caught -- this only saves the round trip.
      */}
      {/*
        The whole point of the field: an organisation adopting this software has staff whose
        probation ended long ago, and annual leave has to count from that day rather than
        from a joining date that may be years earlier. Optional, because somebody permanent
        from their first day served no period and the joining date is the right answer for
        them -- which is what an empty field says.
      */}
      {asksPeriodEnd ? (
        <Field
          label="Probation ended on"
          hint={
            periodEndDate
              ? `Annual leave counts from ${formatMediumDate(periodEndDate)}, not from the joining date.`
              : 'Only if they served a probation or internship before this system was set up. Leave empty and annual leave counts from the joining date.'
          }
        >
          {(props) => (
            <Input
              {...props}
              name="employmentPeriodEndDate"
              type="date"
              value={periodEndDate}
              min={joinedOn}
              onChange={(event) => setPeriodEndDate(event.target.value)}
            />
          )}
        </Field>
      ) : null}

      {selected?.requiresDuration ? (
        <Field
          label="Duration (months)"
          required
          hint={
            periodEnd
              ? `Ends ${formatMediumDate(periodEnd)}. Calculated from the joining date — you do not enter it.`
              : 'The period end date is calculated from this and the joining date.'
          }
        >
          {(props) => (
            <Input
              {...props}
              required
              name="employmentDurationMonths"
              type="number"
              min={1}
              max={120}
              step={1}
              value={months}
              placeholder="3"
              onChange={(event) => setMonths(event.target.value)}
            />
          )}
        </Field>
      ) : null}
    </>
  );
}
