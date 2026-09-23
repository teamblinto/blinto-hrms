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

/**
 * How loudly each day's heading reads, as a colour.
 *
 * The cards are otherwise identical, so a reader scrolling a long history has nothing to
 * tell one day's heading from another's at a glance. Colour does it without a second size
 * or a rule: today carries the brand blue and is the one thing on the page that does, and
 * each older day steps back a shade until "Earlier" sits at the weight of a caption --
 * which is about how much attention a fortnight-old request deserves.
 *
 * Every one of these is a text colour on white from the palette's own scale, so the
 * quietest is still darker than the muted text beside it.
 */
const TONES: Record<string, string> = {
  Today: 'text-brand-700',
  Yesterday: 'text-ink-900',
  '2 days ago': 'text-ink-600',
};

export interface LeaveDaySection {
  label: string;
  /** The heading's text colour, by how recent the day is. See {@link TONES}. */
  tone: string;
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
      sections.push({ label, tone: TONES[label] ?? 'text-ink-400', requests: [request] });
    }
  }

  return sections;
}
