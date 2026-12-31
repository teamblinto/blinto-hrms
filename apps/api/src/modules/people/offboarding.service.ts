import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { type Actor, canOffboard } from '@repo/domain';
import type { IsoDate, OffboardRequest } from '@repo/types';
import { DataSource, type EntityManager, IsNull, LessThan } from 'typeorm';

import { FORBIDDEN, NOT_FOUND } from '../../common/actor';
import { JOB_LOCK, runExclusive } from '../../common/jobs';
import { DepartmentEntity, SessionEntity, UserEntity } from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { fullNameOf, subjectOf } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';

const BOOTSTRAP_DELAY_MS = 25_000;

/**
 * Offboarding (people.js): HR sets the last working day; sign-in stops after it. Attendance and
 * leave stay. The job runs every ten minutes and shortly after boot.
 */
@Injectable()
export class OffboardingService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(OffboardingService.name);
  private bootTimer: NodeJS.Timeout | undefined;

  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: OrganizationSettingsService,
    private readonly audit: AuditService,
  ) {}

  async set(actor: Actor, userId: string, input: OffboardRequest): Promise<void> {
    const today = await this.settings.today();
    await this.dataSource.transaction(async (manager) => {
      const user = await this.member(manager, actor, userId, 'ACTIVE');
      const led = await manager.getRepository(DepartmentEntity).findOneBy({ leadUserId: userId });
      if (led)
        throw new BadRequestException({
          code: 'DEPARTMENT_LEAD',
          message: `${fullNameOf(user)} leads ${led.name}. Assign a new lead before offboarding.`,
        });
      if (input.lastWorkingDay < user.joinedOn)
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'Choose a day after the joining date.',
          details: { lastWorkingDay: ['Choose a day after the joining date.'] },
        });
      await manager.getRepository(UserEntity).update(
        { id: userId },
        {
          lastWorkingDay: input.lastWorkingDay,
          offboardNote: input.note,
          offboardedAt: new Date(),
          offboardedById: actor.id,
        },
      );
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'MEMBER_OFFBOARDING_SET',
          entityType: 'user',
          entityId: userId,
          newValues: { lastWorkingDay: input.lastWorkingDay },
        },
        manager,
      );
      await this.applyDue(manager, today);
    });
  }

  async undo(actor: Actor, userId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const user = await this.member(manager, actor, userId);
      if (!user.offboardedAt) return;
      await manager.getRepository(UserEntity).update(
        { id: userId },
        {
          status: 'ACTIVE',
          lastWorkingDay: null,
          offboardNote: null,
          offboardedAt: null,
          offboardedById: null,
        },
      );
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'MEMBER_OFFBOARDING_UNDONE',
          entityType: 'user',
          entityId: userId,
          oldValues: { lastWorkingDay: user.lastWorkingDay, status: user.status },
        },
        manager,
      );
    });
  }

  /** Blocks sign-in for everyone whose last working day has passed. */
  async applyDue(manager: EntityManager, today: IsoDate): Promise<number> {
    const users = await manager
      .getRepository(UserEntity)
      .findBy({ status: 'ACTIVE', lastWorkingDay: LessThan(today) });
    for (const user of users) {
      await manager.getRepository(UserEntity).update({ id: user.id }, { status: 'SUSPENDED' });
      await manager
        .getRepository(SessionEntity)
        .update({ userId: user.id, revokedAt: IsNull() }, { revokedAt: new Date() });
      await this.audit.record(
        {
          actorUserId: user.offboardedById,
          action: 'MEMBER_OFFBOARDED',
          entityType: 'user',
          entityId: user.id,
          newValues: { lastWorkingDay: user.lastWorkingDay },
        },
        manager,
      );
    }

    return users.length;
  }

  onApplicationBootstrap(): void {
    this.bootTimer = setTimeout(() => void this.run(), BOOTSTRAP_DELAY_MS);
    this.bootTimer.unref();
  }

  onModuleDestroy(): void {
    clearTimeout(this.bootTimer);
  }

  @Cron('5-55/10 * * * *', { name: 'offboarding' })
  async run(): Promise<void> {
    try {
      const today = await this.settings.today();
      const outcome = await runExclusive(this.dataSource, JOB_LOCK.OFFBOARDING, (manager) =>
        this.applyDue(manager, today),
      );
      if (outcome.ran && outcome.result > 0)
        this.logger.log(`Offboarded ${String(outcome.result)} member(s).`);
    } catch (error) {
      this.logger.error('offboarding failed', error as Error);
    }
  }

  private async member(
    manager: EntityManager,
    actor: Actor,
    userId: string,
    status?: 'ACTIVE',
  ): Promise<UserEntity> {
    const user = await manager.getRepository(UserEntity).findOne({
      where: { id: userId, isSystemAccount: false, ...(status ? { status } : {}) },
      lock: { mode: 'pessimistic_write' },
    });
    if (!user) throw new NotFoundException(NOT_FOUND);
    if (!canOffboard(actor, subjectOf(user))) throw new ForbiddenException(FORBIDDEN);

    return user;
  }
}
