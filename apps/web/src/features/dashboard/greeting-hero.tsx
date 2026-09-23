import { Link } from 'react-router-dom';

import { ROUTES } from '@/app/navigation';
import calendarIcon from '@/assets/icons/calendar.svg';
import clockIcon from '@/assets/icons/clock.svg';
import heroBackdrop from '@/assets/images/hero-backdrop.jpg';
import { Avatar } from '@/components/ui/avatar';
import { Icon } from '@/components/ui/icon';
import type { ArrivalVerdict, CurrentUser, LeaveBalance, TodayStatus } from '@/data/types';
import { cn } from '@/lib/cn';

/**
 * Morning, afternoon, or evening, from the reader's own clock.
 *
 * Their clock rather than the organisation's timezone, deliberately: this is a greeting, and
 * it is answering "what time is it where you are sitting" — being told good morning at six in
 * the evening because head office is elsewhere is worse than no greeting at all.
 */
function greetingFor(hour: number): string {
  if (hour < 12) return 'Good Morning';
  if (hour < 17) return 'Good Afternoon';

  return 'Good Evening';
}

const ORDINAL_RULES = new Intl.PluralRules('en-US', { type: 'ordinal' });
const ORDINAL_SUFFIX: Record<string, string> = { few: 'rd', one: 'st', other: 'th', two: 'nd' };

/** `Sunday, 7th December` — the long form the hero uses, and only it. */
function heroDate(date: Date): string {
  const day = date.getDate();
  const suffix = ORDINAL_SUFFIX[ORDINAL_RULES.select(day)] ?? 'th';

  return `${date.toLocaleDateString('en-US', { weekday: 'long' })}, ${String(day)}${suffix} ${date.toLocaleDateString('en-US', { month: 'long' })}`;
}

/**
 * The badge on the arrival tile.
 *
 * The same four verdicts Today's Status distinguishes, and worded identically, because both
 * are on this screen at once: a tile reading "On Time" beside a card reading "Within Grace"
 * would be two answers to one question.
 */
const ARRIVAL_BADGE: Record<ArrivalVerdict, { label: string; className: string } | null> = {
  grace: { className: 'bg-warning-600 text-white', label: 'Within Grace' },
  late: { className: 'bg-danger-500 text-white', label: 'Late' },
  'on-time': { className: 'bg-success-600 text-white', label: 'On Time' },
  // Nothing worth asserting: the record carries no verdict, so the tile shows the time alone.
  unknown: null,
};

/**
 * Days used and days granted, added up across every leave type.
 *
 * Null when the person holds no leave types at all, which is a real state -- a contractor,
 * or an account nobody has configured yet -- and is shown as a dash rather than as "0/0",
 * which would read as an entitlement of nothing.
 *
 * `used` and not `remaining`: the tile is answering "how much have I taken this year", and
 * the two numbers are the ones a person checks against each other. What is left is the
 * subtraction, and it is on My Leaves per type, where the question is usually asked.
 */
function totalTaken(balances: readonly LeaveBalance[]): { used: number; total: number } | null {
  if (balances.length === 0) {
    return null;
  }

  return {
    used: balances.reduce((sum, balance) => sum + balance.used, 0),
    total: balances.reduce((sum, balance) => sum + balance.total, 0),
  };
}

export interface GreetingHeroProps {
  user: CurrentUser;
  status: TodayStatus;
  /** Every leave type this person holds, in the order the balances endpoint lists them. */
  balances: readonly LeaveBalance[];
  className?: string;
}

/**
 * The photographic hero: who you are, what today is, and the two figures worth a glance.
 *
 * The tiles float over the image on a blurred white wash rather than sitting below it, which
 * is what lets a 300px band carry a greeting and two metrics without becoming a stack of
 * three panels. Both figures are already on the page in fuller form — the arrival on Today's
 * Status, the balance on the leave cards — so they are deliberately terse here.
 */
export function GreetingHero({
  balances,
  className,
  status,
  user,
}: GreetingHeroProps): React.JSX.Element {
  const now = new Date();
  const arrival = ARRIVAL_BADGE[status.arrival];
  const taken = totalTaken(balances);

  return (
    <section
      className={cn(
        'relative isolate flex min-h-[300px] flex-col justify-between overflow-hidden rounded-2xl bg-slate-900 p-4 sm:p-5',
        className,
      )}
    >
      <img
        src={heroBackdrop}
        alt=""
        aria-hidden="true"
        // `absolute inset-0` with `object-cover` rather than a background image, so the
        // browser can pick it up as a normal resource and the crop stays predictable as the
        // card changes width across breakpoints.
        className="absolute inset-0 -z-10 size-full object-cover"
      />
      {/*
        A light wash under the greeting, and nothing more.

        The design draws none: its photograph opens on a deep blue sky exactly where the name
        and the date sit, and white reads cleanly against it. But the card is 300px tall at
        any width, so on a phone the crop swings across to the sunlit orange, where white at
        75% would not survive. This holds the corner the text occupies and clears entirely
        before the wall, which is what keeps the picture looking like the picture.
      */}
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-gradient-to-tr from-black/40 via-black/15 to-transparent"
      />

      <div className="flex items-center gap-4">
        <Avatar
          name={user.name}
          src={user.avatarUrl}
          size={56}
          className="shrink-0 ring-white/40 sm:size-16"
        />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-white/75">{heroDate(now)}</p>
          <p className="truncate text-lg leading-snug font-semibold text-white sm:text-2xl">
            {`${greetingFor(now.getHours())}! ${user.firstName} 👋`}
          </p>
        </div>
      </div>

      {/*
        Two tiles on any width above a phone. They stack below `sm` rather than shrinking,
        because a 24px figure and a pill will not both fit on half of a 360px screen and the
        result is a wrapped badge that reads as broken.
      */}
      <div className="mt-6 grid gap-3 sm:grid-cols-2 sm:gap-4">
        <HeroTile
          label="Today's Attendance"
          icon={clockIcon}
          iconClassName="bg-brand-50"
          to={ROUTES.attendance}
          linkLabel="Open your attendance history"
          value={status.checkInAt ?? 'Not in yet'}
          badge={
            arrival ? (
              <span
                className={cn(
                  'rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap',
                  arrival.className,
                )}
              >
                {arrival.label}
              </span>
            ) : null
          }
        />

        <HeroTile
          label="Leave Balance"
          icon={calendarIcon}
          iconClassName="bg-success-50"
          to={ROUTES.leaves}
          linkLabel="Open your leave requests"
          /*
            One figure for the whole year, not one per leave type. A person with annual,
            casual and sick leave was given three columns to add up in their head, and the
            question the tile is asked at a glance is "how much have I used" -- so it answers
            that, and the per-type breakdown stays on My Leaves, one click away through the
            icon above.
          */
          value={
            taken === null ? (
              '—'
            ) : (
              <>
                {taken.used}
                <span className="font-normal text-ink-900/60">{`/${String(taken.total)}`}</span>
              </>
            )
          }
          badge={
            taken === null ? null : (
              // Named, because the number reverses the old card's meaning: this tile used to
              // read "18/20 Annual" for days *left*, and an unlabelled "11/29" would be read
              // the same way by anyone who saw the old one.
              <span className="rounded-full bg-white/70 px-2.5 py-1 text-xs font-medium whitespace-nowrap text-ink-700">
                Days taken
              </span>
            )
          }
        />
      </div>
    </section>
  );
}

interface HeroTileProps {
  label: string;
  icon: string;
  iconClassName: string;
  value: React.ReactNode;
  badge?: React.ReactNode;
  /** Where the icon leads: the page this tile is a one-line summary of. */
  to: string;
  /** What that link is called, since the icon itself carries no text. */
  linkLabel: string;
}

function HeroTile({
  badge,
  icon,
  iconClassName,
  label,
  linkLabel,
  to,
  value,
}: HeroTileProps): React.JSX.Element {
  return (
    // `bg-white/60` plus a blur, which is what makes the tile readable over an arbitrary
    // photograph. A solid fill would work too and would flatten the hero into two panels.
    <div className="flex flex-col gap-4 rounded-xl bg-white/60 p-4 backdrop-blur-md">
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-sm text-ink-900">{label}</p>
        {/*
          The icon is the way through to the full screen behind the figure. A link rather
          than the whole tile being clickable: the tile carries a status badge and a number
          somebody may want to select, and wrapping all of it would make every stray click a
          navigation.
        */}
        <Link
          to={to}
          aria-label={linkLabel}
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-lg',
            'transition-transform duration-200 ease-out hover:-translate-y-px hover:brightness-95',
            'focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:outline-none',
            iconClassName,
          )}
        >
          <Icon src={icon} size={20} />
        </Link>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-2xl leading-8 font-medium text-ink-900">{value}</p>
        {badge}
      </div>
    </div>
  );
}
