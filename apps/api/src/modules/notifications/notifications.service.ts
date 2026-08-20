import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Notification, NotificationCategory, NotificationCounts } from '@repo/types';
import { In, IsNull, LessThan, Repository } from 'typeorm';

import { NotificationEntity, NotificationRecipientEntity } from '../../database/entities';
import {
  NOTIFICATION_CATEGORY_VALUES,
  NotificationCategory as CategoryEnum,
} from '../../database/enums';
import { toPersonSummary } from '../users/user.mapper';
import type { NotificationDraft } from './notification-events';
import { NotificationStreamService } from './notification-stream.service';

/**
 * How long attendance notifications are kept.
 *
 * Every clock-in and clock-out is delivered to all thirty employees, which is by far the
 * largest source of rows -- roughly forty thousand a month. Nobody scrolls back to who
 * arrived six weeks ago, so these are swept while leave, announcements, and events are
 * kept indefinitely.
 */
const ATTENDANCE_RETENTION_DAYS = 30;

export interface ListNotificationsQuery {
  category?: NotificationCategory;
  limit: number;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(NotificationEntity)
    private readonly notifications: Repository<NotificationEntity>,
    @InjectRepository(NotificationRecipientEntity)
    private readonly recipients: Repository<NotificationRecipientEntity>,
    private readonly stream: NotificationStreamService,
  ) {}

  /**
   * Writes one notification and a row per recipient, then pushes it to whoever is
   * connected.
   *
   * Never throws. A notification is a side effect of something that already happened and
   * succeeded -- failing to announce an approved leave request must not make the approval
   * look as though it failed.
   */
  async publish(draft: NotificationDraft): Promise<void> {
    if (draft.recipientIds.length === 0) {
      return;
    }

    try {
      const notification = await this.notifications.save(
        this.notifications.create({
          category: draft.category,
          type: draft.type,
          title: draft.title,
          body: draft.body ?? null,
          entityType: draft.entityType ?? null,
          entityId: draft.entityId ?? null,
          actorUserId: draft.actorUserId ?? null,
        }),
      );

      // Deduplicated because an audience can legitimately be built from overlapping
      // sources, and the unique index would otherwise reject the whole insert.
      const unique = [...new Set(draft.recipientIds)];

      await this.recipients.insert(
        unique.map((userId) => ({ notificationId: notification.id, userId })),
      );

      const saved = await this.notifications.findOneOrFail({
        where: { id: notification.id },
        relations: { actor: { department: true, designation: true } },
      });

      for (const userId of unique) {
        this.stream.publishNotification(userId, toNotification(saved, null, null));
      }
    } catch (error) {
      this.logger.error(`Could not publish ${draft.type}`, error as Error);
    }
  }

  async list(userId: string, query: ListNotificationsQuery): Promise<Notification[]> {
    const rows = await this.recipients.find({
      where: {
        userId,
        ...(query.category ? { notification: { category: query.category } } : {}),
      },
      relations: { notification: { actor: { department: true, designation: true } } },
      order: { createdAt: 'DESC' },
      take: query.limit,
    });

    return rows.flatMap((row) =>
      row.notification ? [toNotification(row.notification, row.seenAt, row.readAt)] : [],
    );
  }

  /**
   * Unread totals for the badge and every sidebar section, in one query.
   *
   * Both surfaces read the same numbers, so the bell and the sidebar cannot disagree
   * about how much is waiting.
   */
  async counts(userId: string): Promise<NotificationCounts> {
    // The bell's number is unseen, not unread: it answers "is there anything new", which
    // opening the bell settles. The sidebar's numbers are unread, because a section is
    // only dealt with once you go there.
    const unseen = await this.recipients.countBy({ userId, seenAt: IsNull() });
    const rows = await this.recipients
      .createQueryBuilder('recipient')
      .innerJoin('recipient.notification', 'notification')
      .select('notification.category', 'category')
      .addSelect('COUNT(*)', 'count')
      .where('recipient.user_id = :userId', { userId })
      .andWhere('recipient.read_at IS NULL')
      .groupBy('notification.category')
      .getRawMany<{ category: NotificationCategory; count: string }>();

    // Every category is present even at zero, so a client can render a badge without
    // having to know which keys the server happened to include.
    const byCategory = Object.fromEntries(
      NOTIFICATION_CATEGORY_VALUES.map((category) => [category, 0]),
    ) as NotificationCounts['byCategory'];

    let unread = 0;

    for (const row of rows) {
      const count = Number(row.count);
      byCategory[row.category] = count;
      unread += count;
    }

    return { unseen, unread, byCategory };
  }

  /** Opening the bell: clears the badge without clearing the highlights. */
  async markAllSeen(userId: string): Promise<void> {
    await this.recipients.update({ userId, seenAt: IsNull() }, { seenAt: new Date() });
  }

  /** Opening an item, or a whole section from the sidebar. */
  async markRead(userId: string, ids: string[], category?: NotificationCategory): Promise<void> {
    const now = new Date();

    if (category) {
      await this.recipients
        .createQueryBuilder()
        .update(NotificationRecipientEntity)
        .set({ readAt: now, seenAt: now })
        .where('user_id = :userId', { userId })
        .andWhere('read_at IS NULL')
        .andWhere(
          'notification_id IN (SELECT id FROM notifications WHERE category = :category)',
          { category },
        )
        .execute();

      return;
    }

    if (ids.length === 0) {
      return;
    }

    await this.recipients.update(
      { userId, notificationId: In(ids) },
      { readAt: now, seenAt: now },
    );
  }

  /**
   * Drops attendance *notifications* past their retention window.
   *
   * Notifications only. `attendance_records` -- the actual clock-in history, and the source
   * of every late report and monthly tally -- is never deleted by anything in this codebase.
   * What expires here is the bell entry saying somebody clocked in, not the fact that they
   * did: a report for March next year still counts March's late days exactly.
   *
   * Only the attendance category is pruned, because it is the only one generated per person
   * per day and the only one whose value expires. Deleting the parent rows cascades to the
   * recipient copies.
   */
  async pruneAttendance(): Promise<number> {
    const cutoff = new Date(Date.now() - ATTENDANCE_RETENTION_DAYS * 86_400_000);
    const result = await this.notifications.delete({
      category: CategoryEnum.ATTENDANCE,
      createdAt: LessThan(cutoff),
    });

    return result.affected ?? 0;
  }
}

function toNotification(
  row: NotificationEntity,
  seenAt: Date | null,
  readAt: Date | null,
): Notification {
  return {
    id: row.id,
    category: row.category,
    type: row.type,
    title: row.title,
    body: row.body,
    entityType: row.entityType,
    entityId: row.entityId,
    actor: row.actor ? toPersonSummary(row.actor) : null,
    seenAt: seenAt?.toISOString() ?? null,
    readAt: readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}
