import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';

import { JOB_LOCK, runExclusive } from '../../common/jobs';
import { RolloverService } from './rollover.service';

const BOOTSTRAP_DELAY_MS = 30_000;

/**
 * `leave-rollover` (SPEC §5.5): hourly at :20 and once 30 s after boot, so Jan 1 in the org
 * timezone is caught within the hour whatever that timezone is (ENGINEERING L9). Idempotent.
 */
@Injectable()
export class RolloverJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RolloverJob.name);
  private bootTimer: NodeJS.Timeout | undefined;

  constructor(
    private readonly dataSource: DataSource,
    private readonly rollover: RolloverService,
  ) {}

  onApplicationBootstrap(): void {
    this.bootTimer = setTimeout(() => void this.run(), BOOTSTRAP_DELAY_MS);
    this.bootTimer.unref();
  }

  onModuleDestroy(): void {
    clearTimeout(this.bootTimer);
  }

  @Cron('20 * * * *', { name: 'leave-rollover' })
  async run(): Promise<void> {
    try {
      const outcome = await runExclusive(this.dataSource, JOB_LOCK.LEAVE_ROLLOVER, (manager) =>
        this.rollover.run(manager),
      );

      if (outcome.ran && outcome.result > 0) {
        this.logger.log(`Carried Annual leave forward for ${String(outcome.result)} people.`);
      }
    } catch (error) {
      this.logger.error('leave-rollover failed', error as Error);
    }
  }
}
