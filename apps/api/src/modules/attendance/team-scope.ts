import { type Actor, canManage } from '@repo/domain';
import type { IsoDate } from '@repo/types';

import type { UserEntity } from '../../database/entities';
import type { DirectoryService } from '../core/directory.service';

/** canManage → all active staff on `date`; a lead → their department, without themselves. */
export async function teamScope(
  directory: DirectoryService,
  actor: Actor,
  date: IsoDate,
): Promise<UserEntity[]> {
  const staff = await directory.activeStaff(date);

  return canManage(actor)
    ? staff
    : staff.filter((u) => u.departmentId === actor.leadsDepartmentId && u.id !== actor.id);
}
