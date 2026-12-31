import { fmt } from '@repo/domain';
import type { IsoDate } from '@repo/types';

import { MESSAGES } from '@/design/messages';

export interface StartValue {
  later: boolean;
  date: string;
}
export const STARTS_NOW: StartValue = { later: false, date: '' };

/** The chosen date (null = now), or the message to show under the date (`readStart`). */
export function readStart(
  v: StartValue,
  today: IsoDate,
): { startsOn: IsoDate | null; error?: string } {
  if (!v.later) return { startsOn: null };
  if (!v.date) return { startsOn: null, error: MESSAGES.required };
  if (v.date <= today) return { startsOn: null, error: 'Choose a date after today.' };

  return { startsOn: v.date };
}

/** `startText(d)` (entitle.js). */
export const startText = (startsOn: IsoDate | null): string =>
  startsOn ? `Starts on ${fmt(startsOn)}.` : 'Starts now.';
