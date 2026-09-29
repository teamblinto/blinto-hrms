import type { LifecycleStatus } from '@repo/types';

/** An inclusive run of calendar days, as `YYYY-MM-DD`. */
export interface DaySpan {
  startDate: string;
  endDate: string;
}

/**
 * Where a span of days sits relative to today.
 *
 * The one statement of the rule. Announcements and company events both answer to it, and
 * the SQL that filters them ({@link lifecycleCondition}) is written against the same three
 * cases, so a row cannot be "upcoming" in a list and "current" on the card beside it.
 *
 * `today` is the organisation's business date, never the server's: a UTC date is yesterday
 * for the first hours of every morning east of Greenwich.
 */
export function lifecycleOf(span: DaySpan, today: string): LifecycleStatus {
  if (today < span.startDate) {
    return 'UPCOMING';
  }

  return today > span.endDate ? 'PAST' : 'CURRENT';
}

/**
 * The same rule as a SQL predicate, for filtering in the database rather than in memory.
 *
 * `start` and `end` are SQL expressions for the span's bounds; `:today` must be bound by the
 * caller. Several statuses are OR-ed, so `['CURRENT', 'UPCOMING']` reads "not over yet".
 */
export function lifecycleCondition(
  statuses: readonly LifecycleStatus[],
  bounds: { start: string; end: string },
): string {
  const clauses = statuses.map((status) => {
    switch (status) {
      case 'UPCOMING':
        return `(${bounds.start} > :today)`;
      case 'CURRENT':
        return `(${bounds.start} <= :today AND ${bounds.end} >= :today)`;
      case 'PAST':
        return `(${bounds.end} < :today)`;
    }
  });

  return `(${clauses.join(' OR ')})`;
}
