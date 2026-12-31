import { Injectable } from '@nestjs/common';
import type { FirstDayGate } from '@repo/types';
import { DataSource, type EntityManager } from 'typeorm';

import {
  EmployeeInformationEntity,
  OnboardingTaskEntity,
  UserEntity,
} from '../../database/entities';

/**
 * Which page a new employee can open now (`gateFor`, sop.js): their information first, then their
 * first day items. An empty checklist stays closed until HR adds items. Once open, it never
 * closes again, also when HR adds a document later.
 */
@Injectable()
export class FirstDayService {
  constructor(private readonly dataSource: DataSource) {}

  async gate(
    user: Pick<UserEntity, 'id' | 'firstDayLock'>,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<FirstDayGate> {
    if (!user.firstDayLock) return null;
    const info = await manager
      .getRepository(EmployeeInformationEntity)
      .findOneBy({ userId: user.id });
    if (!info?.filledAt) return 'INFORMATION';
    const tasks = await manager.getRepository(OnboardingTaskEntity).findBy({ userId: user.id });

    return !tasks.length || tasks.some((t) => !t.free && !t.doneAt) ? 'READING' : null;
  }

  /** Opens the HRMS when nothing is left; call after anything that can finish the first day. */
  async refresh(manager: EntityManager, userId: string): Promise<void> {
    const users = manager.getRepository(UserEntity);
    const user = await users.findOneByOrFail({ id: userId });
    if (user.firstDayLock && (await this.gate(user, manager)) === null)
      await users.update({ id: userId }, { firstDayLock: false });
  }
}
