import type { DaySpan } from '../../common/time/lifecycle';
import { lifecycleOf } from '../../common/time/lifecycle';
import { AnnouncementCategory, AudienceScope } from '../../database/enums';
import { escapeHtml } from '../telegram/telegram.service';
import { formatDay } from './leave-announcements';

/**
 * How long after its release an announcement, or after its creation an event, is still worth
 * posting to the group.
 *
 * The retry sweep only looks this far back. It is what lets a Telegram outage or a restart
 * heal itself on the next pass, while making sure a group connected today is not flooded
 * with last month's news -- and that an item somebody chose not to post, by leaving the group
 * disconnected, does not turn up weeks later.
 */
export const BROADCAST_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Telegram refuses messages over 4096 characters; the body is cut well short of that. */
const BODY_LIMIT = 3000;

/** The digest key a day's work anniversaries are claimed under in `telegram_digest_deliveries`. */
export const ANNIVERSARY_DIGEST_KIND = 'WORK_ANNIVERSARIES';

/** What decides whether an announcement goes to the group. */
export interface PostableAnnouncement {
  audienceScope: AudienceScope;
  publishAt: Date | null;
  archivedAt: Date | null;
  telegramPostedAt: Date | null;
}

/**
 * Whether an announcement should be posted to the group now.
 *
 * Organisation-wide only: the group is read by everybody, so a departmental announcement
 * posted there would reach exactly the people its author chose not to address. Released,
 * not withdrawn, not already posted, recent enough to still be news, and not about days that
 * are already over.
 */
export function isAnnouncementPostable(
  row: PostableAnnouncement,
  span: DaySpan | null,
  now: Date,
  today: string,
): boolean {
  return (
    row.audienceScope === AudienceScope.ALL &&
    row.archivedAt === null &&
    row.telegramPostedAt === null &&
    row.publishAt !== null &&
    row.publishAt.getTime() <= now.getTime() &&
    now.getTime() - row.publishAt.getTime() <= BROADCAST_MAX_AGE_MS &&
    span !== null &&
    lifecycleOf(span, today) !== 'PAST'
  );
}

/** What decides whether a company event goes to the group. */
export interface PostableEvent {
  visibilityScope: AudienceScope;
  startDate: string;
  endDate: string;
  cancelledAt: Date | null;
  telegramPostedAt: Date | null;
  createdAt: Date;
}

/** The same rule for a company event: organisation-wide, live, fresh, and not already over. */
export function isEventPostable(row: PostableEvent, now: Date, today: string): boolean {
  return (
    row.visibilityScope === AudienceScope.ALL &&
    row.cancelledAt === null &&
    row.telegramPostedAt === null &&
    now.getTime() - row.createdAt.getTime() <= BROADCAST_MAX_AGE_MS &&
    lifecycleOf(row, today) !== 'PAST'
  );
}

/* ------------------------------------------------------------------ *
 * Message text
 *
 * HTML, with every value from the database escaped once and the template never escaped --
 * the same convention as every other message this bot sends.
 * ------------------------------------------------------------------ */

function signature(organizationName: string): string {
  return `— ${escapeHtml(organizationName)} HRMS`;
}

/**
 * `Mon, 5 Oct 2026`, or `Mon, 5 Oct 2026 – Wed, 7 Oct 2026` for a span.
 *
 * Both ends in full: the shortened first half `en-GB` produces drops its comma, and a date
 * range that reads differently at each end looks like a mistake.
 */
export function formatSpan(span: DaySpan, timezone: string): string {
  const day = (date: string) =>
    formatDay(date, timezone, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

  return span.startDate === span.endDate
    ? day(span.startDate)
    : `${day(span.startDate)} – ${day(span.endDate)}`;
}

function truncate(value: string, limit: number): string {
  const trimmed = value.trim();

  return trimmed.length <= limit ? trimmed : `${trimmed.slice(0, limit).trimEnd()}…`;
}

export interface AnnouncementMessage {
  title: string;
  body: string;
  category: AnnouncementCategory;
  span: DaySpan;
}

export function announcementText(
  message: AnnouncementMessage,
  organizationName: string,
  timezone: string,
): string {
  const heading =
    message.category === AnnouncementCategory.URGENT
      ? '🚨 <b>Urgent Announcement</b>'
      : '📢 <b>New Announcement</b>';

  return [
    heading,
    '',
    `<b>${escapeHtml(message.title)}</b>`,
    '',
    escapeHtml(truncate(message.body, BODY_LIMIT)),
    '',
    `📅 ${escapeHtml(formatSpan(message.span, timezone))}`,
    '',
    signature(organizationName),
  ].join('\n');
}

export interface EventMessage {
  title: string;
  description: string | null;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  location: string | null;
}

export function eventText(event: EventMessage, organizationName: string, timezone: string): string {
  const lines = ['🗓️ <b>Company Event</b>', '', `<b>${escapeHtml(event.title)}</b>`];

  if (event.description?.trim()) {
    lines.push(escapeHtml(truncate(event.description, BODY_LIMIT)));
  }

  lines.push('', `📅 ${escapeHtml(formatSpan(event, timezone))}`);

  // Postgres hands `time` back as HH:MM:SS; the seconds are noise in a chat message.
  if (event.startTime && event.endTime) {
    lines.push(`🕒 ${event.startTime.slice(0, 5)} – ${event.endTime.slice(0, 5)}`);
  }

  if (event.location?.trim()) {
    lines.push(`📍 ${escapeHtml(event.location.trim())}`);
  }

  lines.push('', signature(organizationName));

  return lines.join('\n');
}

export interface AnniversaryPerson {
  name: string;
  /** Completed years, 1 or more. */
  years: number;
}

export function anniversaryText(
  people: readonly AnniversaryPerson[],
  date: string,
  organizationName: string,
  timezone: string,
  ordinal: (value: number) => string,
): string {
  const day = escapeHtml(formatSpan({ startDate: date, endDate: date }, timezone));
  const [only] = people;

  if (people.length === 1 && only) {
    return [
      '🎊 <b>Work Anniversary</b>',
      '',
      `Congratulations to <b>${escapeHtml(only.name)}</b> on their ${ordinal(only.years)} work anniversary! 🎉`,
      '',
      `📅 ${day}`,
      '',
      signature(organizationName),
    ].join('\n');
  }

  return [
    '🎊 <b>Work Anniversaries</b>',
    '',
    'Congratulations to:',
    ...people.map(
      (person) => `• <b>${escapeHtml(person.name)}</b> — ${ordinal(person.years)} work anniversary`,
    ),
    '',
    `📅 ${day}`,
    '',
    signature(organizationName),
  ].join('\n');
}

/** What the Settings screen's "Send test message" posts. */
export function groupTestText(organizationName: string): string {
  return [
    '✅ <b>Test message</b>',
    '',
    `This group is connected to ${escapeHtml(organizationName)} HRMS. Announcements, company events and work anniversaries will be posted here.`,
    '',
    signature(organizationName),
  ].join('\n');
}
