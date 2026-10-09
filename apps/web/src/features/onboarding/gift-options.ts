import type { GiftStatus } from '@repo/types';

/** The three answers about the welcome gift. No text: HR picks one. */
export const GIFT_OPTIONS: { value: GiftStatus; label: string }[] = [
  { value: 'HANDED_OVER', label: 'Handed over' },
  { value: 'NOT_HANDED_OVER', label: 'Not handed over' },
  { value: 'NOT_APPLICABLE', label: 'N/A' },
];
