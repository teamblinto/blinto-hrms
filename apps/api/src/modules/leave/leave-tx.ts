import { BadRequestException, ConflictException } from '@nestjs/common';
import type { EntityManager, FindOptionsWhere } from 'typeorm';

import { LeaveRequestEntity } from '../../database/entities';

export const LEAVE_STATE_CHANGED = {
  code: 'LEAVE_STATE_CHANGED',
  message: 'This request has changed. Refresh and try again.',
} as const;

export const LEAVE_STARTED = {
  code: 'LEAVE_STARTED',
  message: 'This leave has already started, so it can no longer be withdrawn.',
} as const;

/** Conditional `UPDATE … WHERE <expected state>`; 0 rows → 409 (§7.11). */
export async function transition(
  manager: EntityManager,
  where: FindOptionsWhere<LeaveRequestEntity> & { id: string },
  set: Partial<LeaveRequestEntity>,
): Promise<void> {
  const result = await manager.getRepository(LeaveRequestEntity).update(where, set);

  if (!result.affected) throw new ConflictException(LEAVE_STATE_CHANGED);
}

/** 400 with field-level messages (the web shows them under the field). */
export function invalid(details: Record<string, string>): BadRequestException {
  return new BadRequestException({
    code: 'VALIDATION_FAILED',
    message: Object.values(details)[0] ?? 'Request validation failed.',
    details: Object.fromEntries(Object.entries(details).map(([k, v]) => [k, [v]])),
  });
}

export const REQUIRED = 'This field is required.';
