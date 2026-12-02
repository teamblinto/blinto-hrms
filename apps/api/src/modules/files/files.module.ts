import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import type { Environment } from '../../config/environment';
import { FileEntity, LeaveRequestEntity } from '../../database/entities';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';
import { FilesSweeper } from './files.sweeper';
import { SingleFileInterceptor } from './single-file.interceptor';
import { LocalDiskStorage } from './storage/local-disk.storage';
import { MemoryStorage } from './storage/memory.storage';
import { OBJECT_STORAGE, type ObjectStorage } from './storage/object-storage';
import { R2Storage } from './storage/r2.storage';

function storageFor(config: ConfigService<Environment, true>): ObjectStorage {
  switch (config.get('FILES_DRIVER', { infer: true })) {
    case 'r2':
      return new R2Storage({
        accountId: config.getOrThrow('R2_ACCOUNT_ID'),
        accessKeyId: config.getOrThrow('R2_ACCESS_KEY_ID'),
        secretAccessKey: config.getOrThrow('R2_SECRET_ACCESS_KEY'),
        bucket: config.getOrThrow('R2_BUCKET'),
      });
    case 'local':
      return new LocalDiskStorage(config.get('FILES_LOCAL_DIR', { infer: true }));
    case 'memory':
      return new MemoryStorage();
  }
}

/** Uploads, downloads and the sweep. Exports `FilesService` (attach/remove) for domain modules. */
@Module({
  imports: [TypeOrmModule.forFeature([FileEntity, LeaveRequestEntity])],
  controllers: [FilesController],
  providers: [
    FilesService,
    FilesSweeper,
    SingleFileInterceptor,
    { provide: OBJECT_STORAGE, inject: [ConfigService], useFactory: storageFor },
  ],
  exports: [FilesService, SingleFileInterceptor, OBJECT_STORAGE],
})
export class FilesModule {}
