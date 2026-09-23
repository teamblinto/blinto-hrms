import type { LeaveRequest } from '@/data/types';

/** The three days that get a name of their own; everything older shares one. */
const NAMED_DAYS = ['Today', 'Yesterday', '2 days ago'] as const;
const OLDER = 'Earlier';

/**
 * How many whole calendar days ago an instant falls, read in the reader's own timezone.
 *
 * Compared as calendar dates rather than as elapsed hours, which is how a person reads it: a
 * request filed at 11pm last night was filed *yesterday*, not "three hours ago", and one
 * filed at one minute past midnight this morning is from today however recent it feels.
 */
function daysAgo(iso: string, now: Date): number {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);

  const then = new Date(iso);
  then.setHours(0, 0, 0, 0);

  return Math.round((midnight.getTime() - then.getTime()) / 86_400_000);
}

/**
 * Which section a request belongs to, by the day it was filed.
 *
 * Filed rather than taken, deliberately. The history is opened after "somebody asked for
 * leave", and it is already ordered newest-filed-first, so these sections fall out of the
 * order the rows are already in -- no gaps, no row in the wrong place. Sectioning by the
 * dates of the leave itself would leave every future request outside all three.
 *
 * A timestamp in the future -- a clock a little ahead somewhere -- reads as today rather
 * than as older than everything, which is what a negative number would otherwise mean.
 */
export function filingSection(iso: string, now: Date = new Date()): string {
  const ago = daysAgo(iso, now);

  if (ago <= 0) {
    return NAMED_DAYS[0];
  }

  return NAMED_DAYS[ago] ?? OLDER;
}

export interface LeaveDaySection {
  label: string;
  requests: LeaveRequest[];
}

/**
 * Requests under the day they were filed, in the order they arrived in.
 *
 * Consecutive runs rather than a lookup keyed by day, which keeps the server's ordering
 * intact: the list is already newest-first, so walking it in order produces the sections in
 * the right sequence without sorting anything again. A day nothing was filed on produces no
 * heading at all, rather than an empty one.
 */
export function groupByFilingDay(
  requests: readonly LeaveRequest[],
  now: Date = new Date(),
): LeaveDaySection[] {
  const sections: LeaveDaySection[] = [];

  for (const request of requests) {
    const label = filingSection(request.appliedOn, now);
    const last = sections.at(-1);

    if (last?.label === label) {
      last.requests.push(request);
    } else {
      sections.push({ label, requests: [request] });
    }
  }

  return sections;
}
