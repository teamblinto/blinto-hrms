import { birthDate, birthYears, isPhone, MONTHS, samePhone } from '@repo/domain';
import { BLOOD_GROUPS, type MyInformation, RELATIONS } from '@repo/types';
import { useId } from 'react';
import { Controller, type FieldPath, useForm } from 'react-hook-form';

import { Button } from '@/design/button';
import { Field, Input } from '@/design/field';
import { MESSAGES } from '@/design/messages';
import { Select } from '@/design/select';
import { useToast } from '@/design/toast-context';
import { ApiError, errorText } from '@/lib/api-client';
import { useToday } from '@/lib/clock';

import { useSaveInformation } from './api';

interface Values {
  phone: string;
  bloodGroup: string;
  day: string;
  month: string;
  year: string;
  address: string;
  emergencyPhone: string;
  relation: string;
}
const PHONE = 'Enter a valid phone number.';
const SERVER: Partial<Record<string, FieldPath<Values>>> = {
  phone: 'phone',
  bloodGroup: 'bloodGroup',
  birthDate: 'day',
  address: 'address',
  emergencyPhone: 'emergencyPhone',
  relation: 'relation',
};
const phone = (v: string) => (!v.trim() ? MESSAGES.required : isPhone(v.trim()) || PHONE);
const required = (v: string) => !!v.trim() || MESSAGES.required;

/** The employee information fields (`infoFields`, info.js) with a save button. */
export function InformationForm({
  info,
  submit,
  note,
  onSaved,
}: {
  info: MyInformation;
  submit: string;
  note?: React.ReactNode;
  onSaved: (saved: MyInformation) => void;
}): React.JSX.Element {
  const today = useToday();
  const toast = useToast();
  const save = useSaveInformation();
  const birthId = useId();
  const x = info.fields;
  const [y = '', m = '', d = ''] = (x?.birthDate ?? '').split('-');
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    defaultValues: {
      phone: info.phone ?? '',
      bloodGroup: x?.bloodGroup ?? '',
      day: d && String(Number(d)),
      month: m && String(Number(m)),
      year: y,
      address: x?.address ?? '',
      emergencyPhone: x?.emergencyPhone ?? '',
      relation: x?.relation ?? '',
    },
  });
  const birthError = errors.day?.message ?? errors.month?.message ?? errors.year?.message;

  const pick = (
    name: 'bloodGroup' | 'relation' | 'day' | 'month' | 'year',
    placeholder: string,
    options: readonly (string | { value: string; label: string })[],
    label?: string,
  ) => (
    <Controller
      control={control}
      name={name}
      rules={{ validate: required }}
      render={({ field }) => (
        <Select
          required
          placeholder={placeholder}
          options={options}
          value={field.value}
          onChange={field.onChange}
          onBlur={field.onBlur}
          name={field.name}
          {...(label ? { label } : {})}
        />
      )}
    />
  );

  return (
    <form
      className="body form"
      noValidate
      onSubmit={(e) => {
        void handleSubmit(async (v) => {
          const born = birthDate(Number(v.year), Number(v.month), Number(v.day));
          if ('error' in born) {
            setError('day', { message: born.error }, { shouldFocus: true });
            return;
          }
          try {
            onSaved(
              await save.mutateAsync({
                phone: v.phone.trim(),
                bloodGroup: v.bloodGroup,
                birthDate: born.date,
                address: v.address.trim(),
                emergencyPhone: v.emergencyPhone.trim(),
                relation: v.relation,
              }),
            );
          } catch (cause) {
            const known = Object.entries(
              cause instanceof ApiError ? (cause.details ?? {}) : {},
            ).filter(([k]) => SERVER[k]);
            if (!known.length) toast(errorText(cause));
            for (const [k, text] of known)
              setError(SERVER[k]!, { message: text[0] }, { shouldFocus: true });
          }
        })(e);
      }}
    >
      {note ? <div className="full">{note}</div> : null}
      <Field label="Phone number" error={errors.phone?.message}>
        <Input
          type="tel"
          required
          placeholder="+880 1XXX XXXXXX"
          autoComplete="tel"
          {...register('phone', { validate: phone })}
        />
      </Field>
      <Field label="Blood group" error={errors.bloodGroup?.message}>
        {pick('bloodGroup', 'Select blood group', BLOOD_GROUPS)}
      </Field>
      {/* Three lists, because a calendar takes too many clicks to reach a birth year. */}
      <fieldset className="field full">
        <legend>Date of birth</legend>
        <div className="bday" aria-describedby={birthId}>
          {pick(
            'day',
            'Day',
            Array.from({ length: 31 }, (_, i) => String(i + 1)),
            'Day of birth',
          )}
          {pick(
            'month',
            'Month',
            MONTHS.map((label, i) => ({ value: String(i + 1), label })),
            'Month of birth',
          )}
          {pick('year', 'Year', birthYears(today).map(String), 'Year of birth')}
        </div>
        <span className="err" id={birthId} role="alert">
          {birthError}
        </span>
      </fieldset>
      <Field label="Address" full error={errors.address?.message}>
        <Input
          required
          placeholder="House, road, area and city"
          autoComplete="street-address"
          maxLength={160}
          {...register('address', { validate: required })}
        />
      </Field>
      <Field label="Emergency phone number" error={errors.emergencyPhone?.message}>
        <Input
          type="tel"
          required
          placeholder="+880 1XXX XXXXXX"
          autoComplete="off"
          {...register('emergencyPhone', {
            validate: (v, all) => {
              const ok = phone(v);
              return ok === true && samePhone(v, all.phone)
                ? 'Use a different number from your own.'
                : ok;
            },
          })}
        />
      </Field>
      <Field label="Relation with this person" error={errors.relation?.message}>
        {pick('relation', 'Select relation', RELATIONS)}
      </Field>
      <div className="full actions-row">
        <Button cls="pri" type="submit" disabled={isSubmitting}>
          {submit}
        </Button>
      </div>
    </form>
  );
}
