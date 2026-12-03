import { clock, parseTime, toMinutes } from '@repo/domain';

/** Validation copy shared by every form (ui.js:136-138). */
export const MESSAGES = {
  required: 'This field is required.',
  email: 'Enter a valid email address.',
  time: 'Enter a time like 8:40 AM.',
} as const;

/** Whether typed text is a time `TimePicker` accepts ("8:40 AM", "840am", "20:40"). */
export const isTime = (text: string): boolean => parseTime(text) !== '';

/** Typed text as "8:40 AM", or null when it is not a time. */
export function normalizeTime(text: string): string | null {
  const t = parseTime(text);

  return t ? clock(toMinutes(t)) : null;
}
