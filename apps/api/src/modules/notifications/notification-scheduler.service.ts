import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThanOrEqual, Repository } from 'typeorm';

import { AnnouncementEntity } from '../../database/entities';
import { type AnnouncementEvent, NotificationEvent } from './notification-events';
import { NotificationsService } from './notifications.service';

/**
 * The two things that have to happen without anybody asking.
 *
 * An announcement's status is derived from `publishAt` rather than stored, which is what
 * keeps it from ever being stale -- but a notification is a push, and something has to be
 * awake at the moment of release to send it. That is the whole reason this exists.
 */
@Injectable()
export class NotificationScheduler {
  private readonly logger = new Logger(NotificationScheduler.name);

  constructor(
    @InjectRepository(AnnouncementEntity)
    private readonly announcements: Repository<AnnouncementEntity>,
    private readonly notifications: NotificationsService,
    private readonly events: EventEmitter2,
  ) {}

  /**
   * Notifies the audience of announcements whose release time has arrived.
   *
   * `notifiedAt` is what makes it fire exactly once: without it, every sweep would
   * announce the same item again. Release can therefore lag by up to a minute, which is
   * immaterial for a message somebody scheduled hours or days in advance.
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async releaseScheduledAnnouncements(): Promise<void> {
    const due = await this.announcements.find({
      where: {
        archivedAt: IsNull(),
        notifiedAt: IsNull(),
        publishAt: LessThanOrEqual(new Date()),
      },
      take: 50,
    });

    for (const announcement of due) {
      // Stamped before emitting, so a failure downstream cannot cause the same
      // announcement to be broadcast on every subsequent sweep.
      await this.announcements.update({ id: announcement.id }, { notifiedAt: new Date() });

      const payload: AnnouncementEvent = {
        announcementId: announcement.id,
        title: announcement.title,
        summary: announcement.body.slice(0, 160),
        audienceScope: announcement.audienceScope,
        departmentId: announcement.departmentId,
        actorUserId: announcement.createdById,
      };

      this.events.emit(NotificationEvent.ANNOUNCEMENT_PUBLISHED, payload);
      this.logger.log(`Released scheduled announcement "${announcement.title}"`);
    }
  }

  /** Keeps the attendance feed from growing without limit. */
  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async pruneAttendance(): Promise<void> {
    const removed = await this.notifications.pruneAttendance();

    if (removed > 0) {
      this.logger.log(`Pruned ${String(removed)} attendance notifications past retention`);
    }
  }
}
