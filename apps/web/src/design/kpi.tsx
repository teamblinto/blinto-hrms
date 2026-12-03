import type { ReactNode } from 'react';

/** `kpi(label, value, note, extra)` (charts.js:44). Lay several out in a `.kpis` row. */
export function Kpi({
  label,
  value,
  note,
  children,
}: {
  label: ReactNode;
  value: ReactNode;
  note?: ReactNode;
  /** The prototype's `extra`, between the value and the note (usually a `Meter`). */
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <div className="kpi">
      <span>{label}</span>
      <b>{value}</b>
      {children}
      {note ? <small>{note}</small> : null}
    </div>
  );
}
