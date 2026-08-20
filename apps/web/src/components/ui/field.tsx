import { type ReactNode, useId } from 'react';

import { cn } from '@/lib/cn';

export interface FieldProps {
  label: ReactNode;
  required?: boolean;
  hint?: ReactNode;
  className?: string;
  /** Receives the generated id so the control stays associated with the label. */
  children: (props: { id: string; 'aria-describedby': string | undefined }) => ReactNode;
}

/**
 * Label + control + hint wrapper. Every form control in the design uses the
 * same 8px label gap, so the spacing lives here rather than at each call site.
 */
export function Field({
  children,
  className,
  hint,
  label,
  required = false,
}: FieldProps): React.JSX.Element {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;

  return (
    <div className={cn('flex min-w-0 flex-col gap-2', className)}>
      <label htmlFor={id} className="text-sm font-semibold tracking-wide text-ink-700">
        {label}
        {required ? (
          <span className="text-danger-500" aria-hidden="true">
            {' '}
            *
          </span>
        ) : null}
      </label>
      {children({ 'aria-describedby': hintId, id })}
      {hint ? (
        <p id={hintId} className="text-xs leading-relaxed text-ink-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
