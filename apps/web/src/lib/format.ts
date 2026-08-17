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
