import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';

import { JOB_LOCK, runExclusive } from '../../common/jobs';
import { ReadsService } from './reads.service';

const BOOTSTRAP_DELAY_MS = 30_000;

/** `notification-reads-prune` (SPEC §5.5): daily 03:30 Dhaka and once 30 s after boot. */
@Injectable()
export class ReadsPruneJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ReadsPruneJob.name);
  private bootTimer: NodeJS.Timeout | undefined;

  constructor(
    private readonly dataSource: DataSource,
    private readonly reads: ReadsService,
  ) {}

  onApplicationBootstrap(): void {
    this.bootTimer = setTimeout(() => void this.run(), BOOTSTRAP_DELAY_MS);
    this.bootTimer.unref();
  }

  onModuleDestroy(): void {
    clearTimeout(this.bootTimer);
  }

  @Cron('30 3 * * *', { name: 'notification-reads-prune', timeZone: 'Asia/Dhaka' })
  async run(): Promise<void> {
    try {
      const outcome = await runExclusive(this.dataSource, JOB_LOCK.READS_PRUNE, (manager) =>
        this.reads.prune(manager),
      );

      if (outcome.ran && outcome.result > 0) {
        this.logger.log(`Pruned ${String(outcome.result)} notification read(s).`);
      }
    } catch (error) {
      this.logger.error('notification-reads-prune failed', error as Error);
    }
  }
}
