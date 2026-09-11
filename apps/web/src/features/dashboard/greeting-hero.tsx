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
        The design's two stacked gradients, flattened into one. They exist so white text
        stays legible over a photograph whose brightness varies across the frame — without
        it the greeting is unreadable over the pale water at the left.
      */}
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-gradient-to-tr from-black/55 via-black/25 to-transparent"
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

        {/*
          One column per leave type, not the first type alone. A person with annual, casual
          and sick leave has three balances, and a tile that showed one of them was answering
          a question nobody asked. The columns wrap on a narrow tile rather than shrinking,
          so a figure never loses its label.
        */}
        <HeroTile
          label="Leave Balance"
          icon={calendarIcon}
          iconClassName="bg-success-50"
          body={
            balances.length === 0 ? (
              <p className="text-2xl leading-8 font-medium text-ink-900">—</p>
            ) : (
              <ul
                aria-label="Leave balances"
                className="grid gap-x-3 gap-y-3 grid-cols-[repeat(auto-fit,minmax(72px,1fr))]"
              >
                {balances.map((balance) => (
                  <li key={balance.kind} className="flex flex-col items-start gap-1.5">
                    <p className="text-2xl leading-8 font-medium text-ink-900">
                      {balance.remaining}
                      <span className="font-normal text-ink-900/60">{`/${String(balance.total)}`}</span>
                    </p>
                    <span className="rounded-full bg-white/70 px-2.5 py-1 text-xs font-medium whitespace-nowrap text-ink-700">
                      {/* "Annual", not "Annual Leave": the tile is already headed Leave Balance. */}
                      {balance.label.replace(/\s+leave$/i, '')}
                    </span>
                  </li>
                ))}
              </ul>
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
  /** A single figure with its badge beside it. */
  value?: React.ReactNode;
  badge?: React.ReactNode;
  /** Or the whole lower half, for a tile that shows more than one figure. */
  body?: React.ReactNode;
}

function HeroTile({
  badge,
  body,
  icon,
  iconClassName,
  label,
  value,
}: HeroTileProps): React.JSX.Element {
  return (
    // `bg-white/60` plus a blur, which is what makes the tile readable over an arbitrary
    // photograph. A solid fill would work too and would flatten the hero into two panels.
    <div className="flex flex-col gap-4 rounded-xl bg-white/60 p-4 backdrop-blur-md">
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-sm text-ink-900">{label}</p>
        <span
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-lg',
            iconClassName,
          )}
        >
          <Icon src={icon} size={20} />
        </span>
      </div>
      {body ?? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-2xl leading-8 font-medium text-ink-900">{value}</p>
          {badge}
        </div>
      )}
    </div>
  );
}
