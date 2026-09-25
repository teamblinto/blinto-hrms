import { useNavigate } from 'react-router-dom';

import { ROUTES } from '@/app/navigation';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/states';
import { useAnnouncements } from '@/data/queries';
import type { Announcement } from '@/data/types';
import { cn } from '@/lib/cn';
import { formatInstantTime, formatMediumDate } from '@/lib/format';

/** How many fit the panel before it starts competing with the page for height. */
const FEED_SIZE = 4;

/**
 * The two-tone pill the design gives each announcement, one pair per category.
 *
 * Taken from the design's state palette rather than the project's `Badge` tones, because the
 * point here is to tell four categories apart at a glance — and `Badge` has five tones that
 * all mean severity, so Policy and Event would have had to share one.
 */
const CATEGORY_PILL: Record<string, string> = {
  EVENT: 'bg-[#cac0ff] text-[#351a75]',
  GENERAL: 'bg-[#ebebeb] text-[#262626]',
  POLICY: 'bg-[#c0d5ff] text-[#122368]',
  URGENT: 'bg-[#ffc0c5] text-[#681219]',
};

/**
 * When it went out, in the design's own register.
 *
 * "Today, 8:45 am" then "Yesterday" then a day count then a real date — each step drops
 * precision the reader has stopped needing. An absolute timestamp on something from an hour
 * ago makes them do the arithmetic; "9 days ago" on something from last month makes them do
 * it in the other direction.
 */
function publishedLabel(iso: string | null): string {
  if (!iso) {
    return 'Draft';
  }

  const published = new Date(iso);
  const startOfDay = (date: Date): number =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((startOfDay(new Date()) - startOfDay(published)) / 86_400_000);

  if (days <= 0) return `Today, ${formatInstantTime(iso)}`;
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${String(days)} days ago`;
  if (days < 14) return '1 week ago';

  return formatMediumDate(iso);
}

export interface AnnouncementsCardProps {
  className?: string;
}

/**
 * The most recent broadcasts, as a reading panel rather than a table.
 *
 * The design pairs each item with a priority pill, which is the one thing here the schema
 * cannot answer: an announcement carries a category and nothing else, so a priority would
 * have to be invented per render and would mean nothing. The second pill states the audience
 * instead — real, stored, and the other question a reader has about a broadcast, which is
 * whether it was addressed to everybody or just to them.
 */
export function AnnouncementsCard({ className }: AnnouncementsCardProps): React.JSX.Element {
  const navigate = useNavigate();
  const { data, isPending } = useAnnouncements(1, FEED_SIZE);
  const items = data?.items ?? [];

  return (
    <Card className={cn('flex flex-col overflow-hidden', className)}>
      <div className="flex items-start justify-between gap-4 p-5">
        <div className="min-w-0">
          <h2 className="font-display text-xl leading-tight font-semibold tracking-tight text-ink-900 sm:text-2xl">
            Recent Announcements
          </h2>
          <p className="mt-1 text-sm text-ink-500">Stay updated with the latest company news</p>
        </div>
        <button
          type="button"
          onClick={() => void navigate(ROUTES.announcements)}
          className="shrink-0 rounded-lg border border-line-200 bg-white px-2.5 py-1.5 text-sm font-medium text-ink-500 shadow-card transition-all duration-200 ease-out hover:border-brand-200 hover:text-brand-600"
        >
          See All
        </button>
      </div>

      {items.length === 0 && !isPending ? (
        <EmptyState
          title="Nothing announced yet"
          description="Broadcasts from HR appear here as soon as they go out."
        />
      ) : (
        <ul className="flex flex-col gap-2.5 px-5 pb-5">
          {items.map((announcement, index) => (
            <li key={announcement.id}>
              {index > 0 ? <hr className="mb-2.5 border-line-200" /> : null}
              <AnnouncementRow
                announcement={announcement}
                onOpen={() => void navigate(ROUTES.announcements)}
              />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

interface AnnouncementRowProps {
  announcement: Announcement;
  onOpen: () => void;
}

function AnnouncementRow({ announcement, onOpen }: AnnouncementRowProps): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex w-full flex-col gap-3 rounded-lg text-left transition-colors duration-150"
    >
      <div className="flex w-full flex-col gap-1">
        <div className="flex items-start justify-between gap-3">
          <span className="min-w-0 flex-1 truncate text-base font-medium text-ink-900 group-hover:text-brand-600">
            {announcement.subject}
          </span>
          <span className="shrink-0 text-[11px] tracking-wide text-ink-400">
            {publishedLabel(announcement.publishedAt)}
          </span>
        </div>
        {/*
          Two lines and then it stops. The summary is the first stretch of the body, so left
          alone it would set the height of this whole panel from whichever broadcast happened
          to be the longest.

          16px, matching the page this card links to: at 12px it was the smallest text on the
          dashboard and the one thing on the card anybody actually reads. The leading opens
          with it so two lines still read as two lines rather than as a block.
        */}
        <p className="line-clamp-2 text-base leading-6 text-ink-500">{announcement.summary}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span
          className={cn(
            'rounded-full px-2 py-0.5 text-xs font-medium',
            CATEGORY_PILL[announcement.category] ?? CATEGORY_PILL.GENERAL,
          )}
        >
          {/* Sentence case: the API sends `POLICY`, and a row of shouted words is a row
              nobody reads. */}
          {announcement.category.charAt(0) + announcement.category.slice(1).toLowerCase()}
        </span>
        <span className="rounded-full bg-[#c0eaff] px-2 py-0.5 text-xs font-medium text-[#124b68]">
          {announcement.audience}
        </span>
      </div>
    </button>
  );
}
