import { type ComponentProps, type ReactNode, useId, useState } from 'react';

import { cn } from '@/lib/cn';

import { FieldContext, unitText, useFieldAttrs } from './field-context';

export interface FieldProps {
  label: string;
  /** The message under the field (`role=alert`); empty hides it. */
  error?: string | undefined;
  help?: ReactNode;
  /** Shows "(optional)" after the label. */
  optional?: boolean;
  /** Spans both columns of a `.form` grid. */
  full?: boolean;
  /** Days box: adds " in days" for screen readers (ui.js:125). */
  unit?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * `field()` (ui.js:118-126): label, control, help and error. The control inside (`Input`,
 * `Textarea`, `UnitInput`, `Select`, `DatePicker`, `TimePicker`) picks up the id, the
 * `aria-describedby` and `aria-invalid` from context.
 */
export function Field({
  label,
  error,
  help,
  optional,
  full,
  unit,
  className,
  children,
}: FieldProps): React.JSX.Element {
  const id = useId();
  const errId = `${id}e`;

  return (
    <FieldContext value={{ id, errId, invalid: !!error, label }}>
      <div className={cn('field', full && 'full', className)}>
        <label htmlFor={id}>
          {label}
          {unit ? <span className="sr"> in days</span> : null}{' '}
          {optional ? <em>(optional)</em> : null}
        </label>
        {children}
        {help ? <span className="help">{help}</span> : null}
        <span className="err" id={errId} role="alert">
          {error}
        </span>
      </div>
    </FieldContext>
  );
}

/** `.inp` text input. Spread `register()` into it. */
export function Input({ className, ...props }: ComponentProps<'input'>): React.JSX.Element {
  return <input type="text" className={cn('inp', className)} {...useFieldAttrs()} {...props} />;
}

/** `.inp` textarea. Spread `register()` into it. */
export function Textarea({ className, ...props }: ComponentProps<'textarea'>): React.JSX.Element {
  return <textarea className={cn('inp', className)} {...useFieldAttrs()} {...props} />;
}

/** Number box with the unit word after the typed number (ui.js:115-116, 123). */
export function UnitInput({ onChange, ...props }: ComponentProps<'input'>): React.JSX.Element {
  const [typed, setTyped] = useState(String(props.defaultValue ?? ''));
  const value = props.value === undefined ? typed : String(props.value);

  return (
    <div className="unitw" style={{ '--n': value.length } as React.CSSProperties}>
      <input
        type="number"
        className="inp"
        {...useFieldAttrs()}
        {...props}
        onChange={(e) => {
          setTyped(e.currentTarget.value);
          onChange?.(e);
        }}
      />
      <span className="unit" aria-hidden="true">
        {unitText(value)}
      </span>
    </div>
  );
}
