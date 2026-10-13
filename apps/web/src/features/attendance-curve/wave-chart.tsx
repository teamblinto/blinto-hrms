import type { CurveDay, CurveDayStatus } from '@repo/types';
import { useLayoutEffect, useRef, useState } from 'react';

import { cn } from '@/lib/cn';

import { CURVE_SERIES, describeDay, OFF_DAY_COLOR } from './curve-meta';

/** The three heights the line moves between, top to bottom. Leave rides the top one. */
const LEVELS = [
  { label: 'On time', statuses: ['ON_TIME', 'LEAVE'] },
  { label: 'Late', statuses: ['LATE'] },
  { label: 'Absent', statuses: ['ABSENT'] },
] as const;

const COLOR: Partial<Record<CurveDayStatus, string>> = Object.fromEntries(
  CURVE_SERIES.map((series) => [series.status, series.color]),
);

const HEIGHT = 168;
const PAD_TOP = 16;
const PAD_BOTTOM = 28;
const STROKE = 3;

function levelOf(status: CurveDayStatus): number | null {
  const index = LEVELS.findIndex((level) =>
    (level.statuses as readonly CurveDayStatus[]).includes(status),
  );

  return index < 0 ? null : index;
}

/** The width of an element, followed as it resizes; a sensible guess where it cannot be measured. */
function useWidth(fallback: number): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);

  useLayoutEffect(() => {
    const element = ref.current;

    if (!element) {
      return;
    }

    // Measured at once, so a phone never sees a first frame drawn at the guess.
    const initial = element.getBoundingClientRect().width;

    if (initial > 0) {
      setWidth(initial);
    }

    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) {
        setWidth(entry.contentRect.width);
      }
    });

    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  return [ref, width];
}

export interface WaveChartProps {
  days: readonly CurveDay[];
}

/**
 * The status wave: one step per day, at the height of its status, in its colour.
 *
 * Three levels -- on time at the top, late, absent at the bottom -- and leave drawn on the
 * on-time level in its own colour and dashed, so a week of holiday reads as a calm stretch
 * rather than a drop, and still cannot be mistaken for days worked. Weekends and holidays
 * are grey columns the line does not cross; a day still waiting on a leave decision, or not
 * yet over, is simply not drawn.
 *
 * Drawn in plain SVG rather than by the chart library: colouring each step of one line by
 * its own value is what this chart is, and no library draws that without a fight. Every day
 * is a button-sized target, so a phone can tap one and read it in the line below the chart.
 */
export function WaveChart({ days }: WaveChartProps): React.JSX.Element {
  const [box, width] = useWidth(640);
  const [picked, setPicked] = useState<string | null>(null);
  const plotWidth = Math.max(width, 120);
  const slot = plotWidth / Math.max(days.length, 1);
  const plotHeight = HEIGHT - PAD_TOP - PAD_BOTTOM;
  const yOf = (level: number): number => PAD_TOP + (plotHeight / (LEVELS.length - 1)) * level;
  // A date label every few days, as many as fit without colliding.
  const labelEvery = Math.max(1, Math.ceil(28 / slot));

  const segments: React.ReactNode[] = [];
  let previousLevel: number | null = null;

  days.forEach((day, index) => {
    const level = levelOf(day.status);

    if (level === null) {
      // A gap: the line stops, and starts again on the next counted day.
      previousLevel = null;
      return;
    }

    const x0 = index * slot;
    const x1 = x0 + slot;
    const y = yOf(level);
    const color = COLOR[day.status] ?? '#000000';
    const dashed = day.status === 'LEAVE';

    // The step from yesterday's height to today's, at the boundary between them.
    if (previousLevel !== null && previousLevel !== level) {
      segments.push(
        <line
          key={`step-${day.date}`}
          x1={x0}
          x2={x0}
          y1={yOf(previousLevel)}
          y2={y}
          stroke={color}
          strokeWidth={STROKE}
          strokeLinecap="round"
        />,
      );
    }

    segments.push(
      <line
        key={`run-${day.date}`}
        x1={x0}
        x2={x1}
        y1={y}
        y2={y}
        stroke={color}
        strokeWidth={STROKE}
        strokeLinecap="round"
        strokeDasharray={dashed ? '5 4' : undefined}
      />,
    );

    previousLevel = level;
  });

  const pickedDay = days.find((day) => day.date === picked) ?? null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        {/* The levels, in HTML so they never scale with the drawing. */}
        <div
          aria-hidden="true"
          className="flex shrink-0 flex-col justify-between text-[11px] font-medium text-ink-400"
          style={{ height: HEIGHT - PAD_BOTTOM + 8, paddingTop: PAD_TOP - 8 }}
        >
          {LEVELS.map((level) => (
            <span key={level.label} className="leading-4">
              {level.label}
            </span>
          ))}
        </div>

        <div ref={box} className="min-w-0 flex-1">
          <svg
            width={plotWidth}
            height={HEIGHT}
            role="img"
            aria-label="Attendance wave: each working day at the height of its status"
            className="block overflow-visible"
          >
            {LEVELS.map((level, index) => (
              <line
                key={level.label}
                x1={0}
                x2={plotWidth}
                y1={yOf(index)}
                y2={yOf(index)}
                stroke="#ebebeb"
                strokeWidth={1}
              />
            ))}

            {days.map((day, index) =>
              day.status === 'OFF' ? (
                <rect
                  key={`off-${day.date}`}
                  x={index * slot + 1}
                  y={PAD_TOP - 8}
                  width={Math.max(slot - 2, 1)}
                  height={plotHeight + 16}
                  rx={3}
                  fill={OFF_DAY_COLOR}
                  opacity={0.7}
                />
              ) : null,
            )}

            {segments}

            {days.map((day, index) =>
              index % labelEvery === 0 || index === days.length - 1 ? (
                <text
                  key={`label-${day.date}`}
                  x={index * slot + slot / 2}
                  y={HEIGHT - 8}
                  textAnchor="middle"
                  className="fill-ink-400 text-[10px]"
                >
                  {Number(day.date.slice(8))}
                </text>
              ) : null,
            )}

            {days.map((day, index) => (
              <rect
                key={`hit-${day.date}`}
                x={index * slot}
                y={0}
                width={slot}
                height={HEIGHT - PAD_BOTTOM + 8}
                fill="transparent"
                className={cn(
                  'cursor-pointer outline-none',
                  picked === day.date && 'fill-brand-50/40',
                )}
                tabIndex={0}
                role="button"
                aria-label={describeDay(day)}
                aria-pressed={picked === day.date}
                onClick={() => setPicked(day.date)}
                onFocus={() => setPicked(day.date)}
              />
            ))}
          </svg>
        </div>
      </div>

      <p className="min-h-5 text-xs text-ink-500" aria-live="polite">
        {pickedDay ? describeDay(pickedDay) : 'Tap a day to see it.'}
      </p>
    </div>
  );
}
