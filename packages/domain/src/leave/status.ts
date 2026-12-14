import type { LeaveStatus, Role } from '@repo/types';

import { finalBy } from '../policy';

/** statusText (screens.js:14) with V2 statuses (SPEC §7.11). */
export function statusText(status: LeaveStatus, requester: { role: Role }): string {
  switch (status) {
    case 'DRAFT':
      return 'Draft';
    case 'PENDING_MANAGER':
      return 'Pending manager';
    case 'PENDING_FINAL':
      return `Pending ${finalBy(requester)} approval`;
    case 'APPROVED':
      return 'Approved';
    case 'REJECTED':
      return 'Rejected';
    case 'WITHDRAWN':
      return 'Withdrawn';
  }
}

/** Status chip class: warn pending, ok approved, bad rejected, neutral otherwise. */
export const statusChipKind = (status: LeaveStatus): 'ok' | 'warn' | 'bad' | 'neutral' =>
  status === 'PENDING_MANAGER' || status === 'PENDING_FINAL'
    ? 'warn'
    : status === 'APPROVED'
      ? 'ok'
      : status === 'REJECTED'
        ? 'bad'
        : 'neutral';

/** Queue status filter options (leave.js:90). */
export const queueStatusOptions = (leadOnly: boolean): string[] => [
  'Pending manager',
  'Pending HR approval',
  ...(leadOnly ? [] : ['Pending Admin approval', 'Pending Owner approval']),
  'Approved',
  'Rejected',
  'Withdrawn',
];
