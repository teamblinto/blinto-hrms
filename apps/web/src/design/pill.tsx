import type { ReactNode } from 'react';

/** `pill(label, value, of)` (leave.js:12). Lay several out in a `.pills` row. */
export function Pill({
  label,
  value,
  of,
}: {
  label: ReactNode;
  value: ReactNode;
  of?: ReactNode;
}): React.JSX.Element {
  return (
    <div className="pill">
      <span>{label}</span>
      <b>
        {value}
        {of === undefined ? null : <em>/{of}</em>}
      </b>
    </div>
  );
}
