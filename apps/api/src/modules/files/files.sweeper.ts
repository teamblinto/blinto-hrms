import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';

import { JOB_LOCK, runExclusive } from '../../common/jobs';
import { FilesService } from './files.service';

const BOOTSTRAP_DELAY_MS = 30_000;

/** `files-sweep` (SPEC §5.5): daily 03:00 Dhaka and once 30 s after boot. */
@Injectable()
export class FilesSweeper implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(FilesSweeper.name);
  private bootTimer: NodeJS.Timeout | undefined;

  constructor(
    private readonly dataSource: DataSource,
    private readonly files: FilesService,
  ) {}

  onApplicationBootstrap(): void {
    this.bootTimer = setTimeout(() => void this.run(), BOOTSTRAP_DELAY_MS);
    this.bootTimer.unref();
  }

  onModuleDestroy(): void {
    clearTimeout(this.bootTimer);
  }

  @Cron('0 3 * * *', { name: 'files-sweep', timeZone: 'Asia/Dhaka' })
  async run(): Promise<void> {
    try {
      const outcome = await runExclusive(this.dataSource, JOB_LOCK.FILES_SWEEP, (manager) =>
        this.files.sweep(manager),
      );

      if (outcome.ran && outcome.result > 0) {
        this.logger.log(`Swept ${String(outcome.result)} unattached file(s).`);
      }
    } catch (error) {
      this.logger.error('files-sweep failed', error as Error);
    }
  }
}
