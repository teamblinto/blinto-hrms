import { HALF_DAY_TYPES } from '@repo/domain';
import type { LeavePreviewRequest } from '@repo/types';

import type { UserEntity } from '../../database/entities';

/**
 * The form as the prototype builds it (`draft(f)`, app.js): trial staff take casual leave for an
 * emergency or sickness, or a category HR gave them; full-time staff choose Regular/Emergency;
 * only casual and sick leave can be a half day, and a half day ends the day it starts.
 */
export function normalizeForm<T extends LeavePreviewRequest>(
  user: Pick<UserEntity, 'employmentType'>,
  d: T,
): T {
  const trial = user.employmentType !== 'FULL_TIME';
  const type = trial ? (d.type ?? 'CASUAL') : d.type;
  const half = type && HALF_DAY_TYPES.includes(type) ? d.half : null;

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
