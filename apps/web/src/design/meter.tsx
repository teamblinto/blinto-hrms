import { tip } from './tip';

/** [class, value, name, shown value] (charts.js:46). */
export type MeterPart = readonly [cls: string, value: number, name: string, shown?: string];

/** `meter(parts, total, label)` (charts.js:47): a stacked bar; each part carries a tooltip. */
export function Meter({
  parts,
  total,
  label,
}: {
  parts: readonly MeterPart[];
  total: number;
  label: string;
}): React.JSX.Element {
  return (
    <div className="meter" role="img" aria-label={label}>
      {parts
        .filter((p) => p[1] > 0)
        .map(([cls, value, name, shown]) => (
          <i
            key={name}
            className={cls}
            style={{ width: `${(value / total) * 100}%` }}
            {...tip(shown ?? value, name)}
          />
        ))}
    </div>
  );
}
