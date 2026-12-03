import type { CSSProperties } from 'react';

import { Table } from './table';
import { tip } from './tip';

export interface ColumnItem {
  /** Axis label. */
  l: string;
  /** Tooltip / accessible name; defaults to the axis label. */
  name?: string;
  tip: string;
  /** Text above the column. */
  top?: string;
  parts: readonly (readonly [cls: string, value: number])[];
}

export interface ColumnChartOptions {
  max: number;
  ticks: readonly number[];
  fmt?: (tick: number) => string;
  /** A reference line: [value, label]. */
  refLine?: readonly [number, string];
  /** Plot height in px (default 180). */
  h?: number;
  /** Label every n-th column only. */
  every?: number;
}

const pct = (v: number, max: number) => `${(v / max) * 100}%`;

/** `columns(items, o)` (charts.js:50-55): stacked columns with gridlines and tooltips. */
export function ColumnChart({
  items,
  max,
  ticks,
  fmt,
  refLine,
  h = 180,
  every,
}: { items: readonly ColumnItem[] } & ColumnChartOptions): React.JSX.Element {
  return (
    <div className="colchart" style={{ '--h': `${h}px` } as CSSProperties}>
      <div className="plot">
        {ticks.map((t) => (
          <span key={t} className="gl" style={{ bottom: pct(t, max) }}>
            <em>{fmt ? fmt(t) : t}</em>
          </span>
        ))}
        {refLine ? (
          <span className="gl ref" style={{ bottom: pct(refLine[0], max) }}>
            <b>{refLine[1]}</b>
          </span>
        ) : null}
        <div className="cols">
          {items.map((it) => (
            <div
              key={it.l + (it.name ?? '')}
              className="col"
              tabIndex={0}
              role="img"
              aria-label={`${it.name ?? it.l}: ${it.tip}`}
              {...tip(it.tip, it.name ?? it.l)}
            >
              <div className="bars">
                {it.parts
                  .filter((p) => p[1] > 0)
                  .map(([cls, v]) => (
                    <i key={cls} className={cls} style={{ height: pct(v, max) }} />
                  ))}
              </div>
              {it.top ? (
                <span
                  className="cap"
                  style={{
                    bottom: pct(
                      it.parts.reduce((n, p) => n + p[1], 0),
                      max,
                    ),
                  }}
                >
                  {it.top}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      </div>
      <div className="xl" aria-hidden="true">
        {items.map((it, i) => (
          <span key={it.l + (it.name ?? '')}>{!every || i % every === 0 ? it.l : ''}</span>
        ))}
      </div>
    </div>
  );
}

/** `hbars(rows)` (charts.js:56): [label, value, shown value] as horizontal bars. */
export function HBars({
  rows,
}: {
  rows: readonly (readonly [label: string, value: number, shown: string])[];
}): React.JSX.Element {
  const m = Math.max(...rows.map((r) => r[1]), 1);

  return (
    <div className="hbars">
      {rows.map(([label, value, shown]) => (
        <div
          key={label}
          tabIndex={0}
          role="img"
          aria-label={`${label}: ${shown}`}
          {...tip(shown, label)}
        >
          <span>{label}</span>
          <span className="track">
            <i style={{ width: pct(value, m) }} />
          </span>
          <b>{shown}</b>
        </div>
      ))}
    </div>
  );
}

/** `asTable(cols, rows)` (charts.js:41): the chart's numbers behind "View as table". */
export function AsTable({
  columns,
  rows,
}: {
  columns: readonly { label: string; className?: string }[];
  rows: readonly (readonly string[])[];
}): React.JSX.Element {
  return (
    <details className="astable">
      <summary>View as table</summary>
      <Table
        columns={columns}
        cardsOnPhone={false}
        rows={rows.map((r) => ({ key: r.join('|'), cells: r }))}
      />
    </details>
  );
}
