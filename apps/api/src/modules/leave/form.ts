import type { LeavePreviewRequest } from '@repo/types';

import type { UserEntity } from '../../database/entities';

/**
 * The form as the prototype builds it (`draft(f)`, app.js:127-131): trial staff can only take
 * Casual with Emergency/Sickness; full-time staff choose Regular/Emergency; only Casual can be
 * a half day, and a half day ends the day it starts.
 */
export function normalizeForm<T extends LeavePreviewRequest>(
  user: Pick<UserEntity, 'employmentType'>,
  d: T,
): T {
  const trial = user.employmentType !== 'FULL_TIME';
  const type = trial ? 'CASUAL' : d.type;
  const half = type === 'CASUAL' ? d.half : null;

  return {
    ...d,
    type,
    urgency: trial
      ? d.urgency === 'SICKNESS'
        ? 'SICKNESS'
        : 'EMERGENCY'
      : d.urgency === 'EMERGENCY'
        ? 'EMERGENCY'
        : 'REGULAR',
    half,
    to: half ? d.from : d.to,
  };
}
