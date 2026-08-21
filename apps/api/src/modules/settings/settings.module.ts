import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { OrganizationSettingsEntity } from '../../database/entities';
import { OrganizationSettingsService } from './organization-settings.service';

/**
 * Global because the organisation timezone decides what "today" means, and nearly every
 * module needs it.
 */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([OrganizationSettingsEntity])],
  providers: [OrganizationSettingsService],
  exports: [OrganizationSettingsService],
})
export class SettingsModule {}
