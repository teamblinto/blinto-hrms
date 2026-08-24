const LOCALE = 'en-US';

/** `June 25, 2026` */
export function formatLongDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString(LOCALE, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

const ORDINAL_RULES = new Intl.PluralRules(LOCALE, { type: 'ordinal' });
const ORDINAL_SUFFIX: Record<string, string> = {
  few: 'rd',
  one: 'st',
  other: 'th',
  two: 'nd',
};

/** `1st January 2025` — the leave-approval screen writes dates this way. */
export function formatOrdinalDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00`);
  const day = date.getDate();
  const suffix = ORDINAL_SUFFIX[ORDINAL_RULES.select(day)] ?? 'th';
  const monthYear = date.toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' });

  return `${day}${suffix} ${monthYear}`;
}

/** `July 01` — the zero-padded long form used inside leave durations. */
export function formatDayInMonth(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString(LOCALE, {
    day: '2-digit',
    month: 'long',
  });
}

/** `Jun 30` */
export function formatShortDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString(LOCALE, {
    day: 'numeric',
    month: 'short',
  });
}

/** `Oct 31, 2023` */
export function formatMediumDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString(LOCALE, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** `June 2026` */
export function formatMonthYear(date: Date): string {
  return date.toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' });
}

/**
 * `13:00:00` → `1:00 pm`. Accepts any `HH:MM` or `HH:MM:SS` clock string.
 *
 * The single twelve-hour converter for the whole interface. There were three of these,
 * subtly different -- one padded the hour to `08:30 am` and two did not -- and a fourth
 * screen that never got converted at all and still read `09:08`. Whichever of those a
 * reader met first became what they expected everywhere else.
 *
 * Unpadded, because that is what two of the three did and what reads naturally in prose:
 * "8:30 am", not "08:30 am". Lower-case meridiem for the same reason.
 *
 * Not for `<input type="time">`, which requires 24-hour `HH:MM` -- see `toTimeInput`.
 */
export function formatClockTime(time: string): string {
  const [rawHours = '0', minutes = '00'] = time.split(':');
  const hours = Number(rawHours);

  if (!Number.isFinite(hours)) {
    return time;
  }

  const meridiem = hours < 12 ? 'am' : 'pm';
  // 0 and 12 both display as 12, on either side of noon.
  const display = hours % 12 === 0 ? 12 : hours % 12;

  return `${String(display)}:${minutes} ${meridiem}`;
}

/** An ISO instant as a twelve-hour wall-clock time in the reader's own timezone. */
export function formatInstantTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(LOCALE, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

/**
 * A length of time in minutes, as hours and minutes: `45m`, `6h`, `6h 25m`.
 *
 * Raw minutes stop being readable surprisingly early. "360m late" is a number somebody has
 * to divide before it means anything, and the interface was showing exactly that for
 * lateness tallies and monthly totals -- where a figure in the hundreds is normal.
 *
 * Hours are the largest unit on purpose. A monthly total of 1500 minutes is far clearer as
 * "25h" than as "1d 1h": nobody is thinking in working days, and days would raise the
 * question of how long a day is.
 *
 * An exact hour drops the minutes -- `6h`, not `6h 0m` -- and anything under an hour keeps
 * them, so the string is never longer than the fact needs.
 */
export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;

  if (hours === 0) {
    return `${String(rest)}m`;
  }

  return rest === 0 ? `${String(hours)}h` : `${String(hours)}h ${String(rest)}m`;
}

/** The same, from seconds: what the attendance clock measures. */
export function formatDurationFromSeconds(seconds: number): string {
  return formatDuration(Math.floor(Math.max(0, seconds) / 60));
}

/** `29,000 BDT` — the design always trails the currency code. */
export function formatCurrency(
  amount: number,
  { currency = 'BDT', fractionDigits = 0 }: { currency?: string; fractionDigits?: number } = {},
): string {
  const value = amount.toLocaleString(LOCALE, {
    maximumFractionDigits: fractionDigits,
    minimumFractionDigits: fractionDigits,
  });

  return `${value} ${currency}`;
}

/** `BDT 29,000` — used inside the payslip breakdown panel. */
export function formatCurrencyPrefixed(amount: number, currency = 'BDT'): string {
  return `${currency} ${amount.toLocaleString(LOCALE)}`;
}

/** `AS` for `Abu Sayem` — matches the initials avatars in the design. */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/u).filter(Boolean);
  if (parts.length === 0) return '?';

  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '';

  return `${first}${last}`.toUpperCase();
}
