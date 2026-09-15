import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  AnnouncementEntity,
  NotificationEntity,
  NotificationRecipientEntity,
  UserEntity,
  UserPermissionOverrideEntity,
} from '../../database/entities';
import { NotificationAudienceService } from './notification-audience.service';
import { NotificationDispatcher } from './notification-dispatcher.service';
import { NotificationScheduler } from './notification-scheduler.service';
import { NotificationStreamService } from './notification-stream.service';
import { SettingsModule } from '../settings/settings.module';
import { TeamsModule } from '../teams/teams.module';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

/**
 * Global so that any feature module can emit a domain event without importing this one.
 *
 * The feature services never call in here directly -- they emit through the event bus and
 * the dispatcher decides who is told -- but the module still has to be instantiated once
 * for its listeners and its cron to be registered at all.
 */
@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([
      NotificationEntity,
      NotificationRecipientEntity,
      UserEntity,
      UserPermissionOverrideEntity,
      AnnouncementEntity,
    ]),
    // For the organisation's timezone. A notification that names a time has to name it in
    // the timezone the office keeps, not in whatever the server happens to be set to.
    SettingsModule,
    // A leave notification goes to whoever decides it, which is a question about the
    // organisation chart rather than about capabilities alone.
    TeamsModule,
  ],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    NotificationAudienceService,
    NotificationStreamService,
    NotificationDispatcher,
    NotificationScheduler,
  ],
  exports: [NotificationsService, NotificationStreamService],
})
export class NotificationsModule {}
