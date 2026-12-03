import type { LeaveRequestItem } from '@repo/types';

/** Decision text: the approver's note, or the line manager's when they rejected. */
export const decisionOf = (r: LeaveRequestItem): string =>
  r.finalNote ?? (r.status === 'REJECTED' ? r.managerNote : null) ?? '';

/** Employee cell: job title, plus the trial type (leave.js:89). */
export const whoSub = (r: LeaveRequestItem): string =>
  r.person.employmentType === 'FULL_TIME'
    ? (r.person.jobTitle ?? '')
    : `${r.person.jobTitle ?? ''}, ${r.person.employmentType.toLowerCase()}`;
