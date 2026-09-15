import type { NotificationType } from '@repo/types';

/**
 * The glyph vocabulary, drawn inline rather than imported from `assets/icons`.
 *
 * The imported SVGs render through `<img>`, which cannot be recoloured — and colour is half
 * the meaning here: an approval and a rejection should be told apart before either title is
 * read. Inline paths inherit `currentColor`, so one set of shapes serves every tone.
 *
 * Deliberately few, and deliberately blunt. Most of these are drawn at 11px inside the badge
 * on somebody's photograph, where a calendar with a tick inside it turns to mud — so the
 * glyph carries the verb (approved, refused, timed) and the tone carries the subject. That is
 * also why all three attendance types share the clock: green, grey and amber already say
 * in, out, and late, and three near-identical arrows would say less.
 */
export const GLYPHS = {
  check: <path d="m4.5 12.5 5 5 10-11" />,
  cross: <path d="M6 6l12 12M18 6 6 18" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7v5.2l3.4 2" />
    </>
  ),
  megaphone: (
    <>
      <path d="M4 10v4a1 1 0 0 0 1 1h2.5L13 19V5L7.5 9H5a1 1 0 0 0-1 1Z" />
      <path d="M16.5 9.2a4 4 0 0 1 0 5.6" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <path d="M8.5 3v4M15.5 3v4M3.5 10.5h17" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M18.8 5.2l-1.4 1.4M6.6 17.4l-1.4 1.4" />
    </>
  ),
  minus: <path d="M6.5 12h11" />,
  user: (
    <>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </>
  ),
  userPlus: (
    <>
      <circle cx="10" cy="8.5" r="3.5" />
      <path d="M3.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M19.5 8v6M16.5 11h6" />
    </>
  ),
};

/**
 * One tone, in the four places a row needs it.
 *
 * Kept as one object per tone rather than assembled at the call site, so a notification can
 * never end up with a green badge above an amber rule. The tints are the same five the
 * `Badge` component uses, which is what stops this panel inventing a second colour language
 * for statuses the rest of the application has already named.
 */
interface Tone {
  /** The small disc over the avatar's corner. */
  badge: string;
  /** The larger disc that stands in for an avatar when nobody is named. */
  disc: string;
  /** The rule down the left edge of an unread row. */
  rule: string;
}

export const TONES = {
  brand: {
    badge: 'bg-brand-500 text-white',
    disc: 'bg-brand-50 text-brand-600 ring-1 ring-brand-100',
    rule: 'bg-brand-500',
  },
  success: {
    badge: 'bg-success-600 text-white',
    disc: 'bg-success-50 text-success-600 ring-1 ring-success-500/20',
    rule: 'bg-success-600',
  },
  danger: {
    badge: 'bg-danger-500 text-white',
    disc: 'bg-danger-50 text-danger-700 ring-1 ring-danger-500/20',
    rule: 'bg-danger-500',
  },
  warning: {
    badge: 'bg-warning-600 text-white',
    disc: 'bg-warning-50 text-warning-600 ring-1 ring-warning-500/25',
    rule: 'bg-warning-600',
  },
  neutral: {
    badge: 'bg-ink-500 text-white',
    disc: 'bg-surface-subtle text-ink-500 ring-1 ring-line-300',
    rule: 'bg-ink-300',
  },
} satisfies Record<string, Tone>;

/**
 * What each kind of notification looks like.
 *
 * Per *type* rather than per category, which is the change that makes the panel readable at a
 * glance: five categories gave an approval and a rejection the same blue calendar, so a
 * column of leave notices was a column of identical discs. Fourteen types, five tones, and
 * the tone is chosen by what the reader has to do about it — green is settled, amber wants
 * attention, red went against somebody, blue is waiting on a decision, grey is bookkeeping.
 */
export const VISUALS: Record<
  NotificationType,
  { glyph: keyof typeof GLYPHS; tone: keyof typeof TONES }
> = {
  LEAVE_REQUESTED: { glyph: 'clock', tone: 'brand' },
  LEAVE_APPROVED: { glyph: 'check', tone: 'success' },
  LEAVE_REJECTED: { glyph: 'cross', tone: 'danger' },
  LEAVE_CANCELLED: { glyph: 'minus', tone: 'neutral' },
  ANNOUNCEMENT_PUBLISHED: { glyph: 'megaphone', tone: 'warning' },
  // Grey, unlike a published one: a scheduled announcement has not been said yet, and
  // colouring the two alike would have HR chasing a broadcast that has not gone out.
  ANNOUNCEMENT_SCHEDULED: { glyph: 'megaphone', tone: 'neutral' },
  EVENT_CREATED: { glyph: 'calendar', tone: 'brand' },
  EVENT_CANCELLED: { glyph: 'cross', tone: 'neutral' },
  HOLIDAY_DECLARED: { glyph: 'sun', tone: 'success' },
  CLOCKED_IN: { glyph: 'clock', tone: 'success' },
  CLOCKED_OUT: { glyph: 'clock', tone: 'neutral' },
  ARRIVED_LATE: { glyph: 'clock', tone: 'warning' },
  EMPLOYEE_JOINED: { glyph: 'userPlus', tone: 'brand' },
  SIGNUP_REQUESTED: { glyph: 'user', tone: 'warning' },
};

/** The tone a notification is drawn in, for the parts of the row that are not the avatar. */
export function toneFor(type: NotificationType): Tone {
  return TONES[VISUALS[type].tone];
}
