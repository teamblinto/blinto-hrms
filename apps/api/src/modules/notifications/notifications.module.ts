import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  AnnouncementEntity,
  NotificationEntity,
  NotificationRecipientEntity,
  UserEntity,
} from '../../database/entities';
import { NotificationAudienceService } from './notification-audience.service';
import { NotificationDispatcher } from './notification-dispatcher.service';
import { NotificationScheduler } from './notification-scheduler.service';
import { NotificationStreamService } from './notification-stream.service';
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
      AnnouncementEntity,
    ]),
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
