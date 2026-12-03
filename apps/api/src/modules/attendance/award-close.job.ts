import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';

import { JOB_LOCK, runExclusive } from '../../common/jobs';
import { AwardsService } from './awards.service';

const BOOTSTRAP_DELAY_MS = 30_000;

/**
 * `award-close` (SPEC §5.5): hourly at :15 and once 30 s after boot. Hourly because "today" is
 * the org timezone's date (ENGINEERING L9): the first run after local midnight closes the month
 * whatever that timezone is. Idempotent and a no-op until due.
 */
@Injectable()
export class AwardCloseJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AwardCloseJob.name);
  private bootTimer: NodeJS.Timeout | undefined;

  constructor(
    private readonly dataSource: DataSource,
    private readonly awards: AwardsService,
  ) {}

  onApplicationBootstrap(): void {
    this.bootTimer = setTimeout(() => void this.run(), BOOTSTRAP_DELAY_MS);
    this.bootTimer.unref();
  }

  onModuleDestroy(): void {
    clearTimeout(this.bootTimer);
  }

  @Cron('15 * * * *', { name: 'award-close' })
  async run(): Promise<void> {
    try {
      const outcome = await runExclusive(this.dataSource, JOB_LOCK.AWARD_CLOSE, (manager) =>
        this.awards.closePreviousMonth(manager),
      );

      if (outcome.ran && outcome.result && outcome.result.inserted > 0) {
        this.logger.log(
          `Closed awards for ${outcome.result.month}: ${String(outcome.result.inserted)} stored.`,
        );
      }
    } catch (error) {
      this.logger.error('award-close failed', error as Error);
    }
  }
}
