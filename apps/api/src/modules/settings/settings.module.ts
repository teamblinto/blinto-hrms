import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { OrganizationSettingsEntity } from '../../database/entities';
import { OrganizationSettingsService } from './organization-settings.service';

/** Global: the org timezone decides what "today" means for every module. */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([OrganizationSettingsEntity])],
  providers: [OrganizationSettingsService],
  exports: [OrganizationSettingsService],
})
export class SettingsModule {}
