import { addDays } from '@repo/domain';
import { useId } from 'react';

import { DatePicker } from '@/design/date-picker';
import { Field } from '@/design/field';
import { Radio } from '@/design/radio';
import { useToday } from '@/lib/clock';

import type { StartValue } from './start';

/** "When it starts" (`startField`, entitle.js). */
export function StartField({
  value,
  onChange,
  error,
}: {
  value: StartValue;
  onChange: (v: StartValue) => void;
  error?: string | undefined;
}): React.JSX.Element {
  const name = useId();
  const today = useToday();
  const radio = (later: boolean, label: string) => (
    <Radio
      name={name}
      checked={value.later === later}
      onChange={() => {
        onChange({ ...value, later });
      }}
    >
      {label}
    </Radio>
  );

  return (
    <>
      <fieldset className="field full">
        <legend>When it starts</legend>
        <div className="radios">
          {radio(false, 'Apply immediately')}
          {radio(true, 'Schedule for a date')}
        </div>
      </fieldset>
      {value.later ? (
        <div className="full startd">
          <Field label="Effective date" error={error}>
            <DatePicker
              value={value.date}
              required
              min={addDays(today, 1)}
              onChange={(date) => {
                onChange({ ...value, date });
              }}
            />
          </Field>
        </div>
      ) : null}
    </>
  );
}
