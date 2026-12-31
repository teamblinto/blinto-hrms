import type { IsoDate } from '@repo/types';

import { MONTHS } from '../format';

const digits = (s: string): string => s.replace(/\D/g, '');

/** `phoneOk` (info.js): digits with the usual separators, 10 to 15 of them. */
export const isPhone = (s: string): boolean =>
  /^\+?[\d\s()-]+$/.test(s) && digits(s).length >= 10 && digits(s).length <= 15;

/** `phoneKey` (info.js): the same number with or without the country code. */
export const samePhone = (a: string, b: string): boolean =>
  digits(a).slice(-10) === digits(b).slice(-10);

/** People are at least 15 and at most 79 (`bdayField`, info.js). */
export const birthYears = (today: IsoDate): number[] =>
  Array.from({ length: 65 }, (_, i) => Number(today.slice(0, 4)) - 15 - i);

/** The date, or why the day does not exist: "February 2001 doesn't have 30 days." */
export function birthDate(
  year: number,
  month: number,
  day: number,
): { date: IsoDate } | { error: string } {
  if (day > new Date(Date.UTC(year, month, 0)).getUTCDate())
    return {
      error: `${MONTHS[month - 1] ?? ''} ${String(year)} doesn't have ${String(day)} days.`,
    };

  return {
    date: `${String(year)}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
  };
}

export const isBirthDate = (d: string, today: IsoDate): boolean => {
  const [y = 0, m = 0, day = 0] = d.split('-').map(Number);

  return (
    birthYears(today).includes(y) && m >= 1 && m <= 12 && day >= 1 && 'date' in birthDate(y, m, day)
  );
};
