import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';

import { JOB_LOCK, runExclusive } from '../../common/jobs';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { ScheduledChangesService } from './scheduled-changes.service';

const BOOTSTRAP_DELAY_MS = 20_000;

/**
 * `leave-scheduled-changes`: every ten minutes and shortly after boot, so a change starts within
 * minutes of its date in the org timezone, also when the server was down at midnight.
 */
@Injectable()
export class ScheduledChangesJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ScheduledChangesJob.name);
  private bootTimer: NodeJS.Timeout | undefined;

  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: OrganizationSettingsService,
    private readonly changes: ScheduledChangesService,
  ) {}

  onApplicationBootstrap(): void {
    this.bootTimer = setTimeout(() => void this.run(), BOOTSTRAP_DELAY_MS);
    this.bootTimer.unref();
  }

  onModuleDestroy(): void {
    clearTimeout(this.bootTimer);
  }

  @Cron('*/10 * * * *', { name: 'leave-scheduled-changes' })
  async run(): Promise<void> {
    try {
      const today = await this.settings.today();
      const outcome = await runExclusive(this.dataSource, JOB_LOCK.LEAVE_SCHEDULED, (manager) =>
        this.changes.applyDue(manager, today),
      );
      if (outcome.ran && outcome.result > 0)
        this.logger.log(`Applied ${String(outcome.result)} scheduled leave changes.`);
    } catch (error) {
      this.logger.error('leave-scheduled-changes failed', error as Error);
    }
  }
}
