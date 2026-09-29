import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, IsNull, MoreThanOrEqual, Not, Repository } from 'typeorm';

import { businessDate, businessTime, yearOf } from '../../common/time/business-date';
import type { Environment } from '../../config/environment';
import {
  AnnouncementEntity,
  CompanyEventEntity,
  TelegramDigestDeliveryEntity,
  UserEntity,
} from '../../database/entities';
import { AudienceScope, UserStatus } from '../../database/enums';
import { announcementSpan } from '../announcements/announcements.service';
import { anniversaryIn, ordinal } from '../calendar/calendar.service';
import {
  type AnnouncementEvent,
  type CompanyEventEvent,
  NotificationEvent,
} from '../notifications/notification-events';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { TelegramLinkService } from '../telegram/telegram-link.service';
import { type SendResult, TelegramService } from '../telegram/telegram.service';
import { UsersService } from '../users/users.service';
import { toMinutes } from './due-reminders';
import {
  ANNIVERSARY_DIGEST_KIND,
  announcementText,
  anniversaryText,
  BROADCAST_MAX_AGE_MS,
  eventText,
  isAnnouncementPostable,
  isEventPostable,
} from './group-broadcasts';
import { isWithinAnnounceWindow } from './leave-announcements';

/** How many leftovers one sweep retries, so a long outage drains over a few passes. */
const SWEEP_BATCH = 20;

/**
 * Posting announcements, company events and work anniversaries to the announcement group.
 *
 * Two routes in, one way out. The release of an announcement and the creation of an event
 * are posted the moment they happen, off the same in-process events the in-app notifications
 * use -- so the request that created them has long since answered, and nothing Telegram does
 * can fail it. A sweep every five minutes then retries whatever the first attempt could not
 * send, which is what makes a Telegram outage or a restart cost a delay rather than a
 * message.
 *
 * Neither route can post an item twice. Each item is claimed before it is sent, by an update
 * that only succeeds while `telegram_posted_at` is still empty, so whichever route gets there
 * first sends and the other finds nothing to do. A transient failure releases the claim for
 * the next sweep; a permanent one -- the bot removed from the group -- disconnects the group
 * instead, as the other feeds do. The cost of claiming first is that a process killed between
 * the claim and the send loses that one message, which is the right side to err on for a
 * group everybody reads.
 *
 * Work anniversaries are one message per day, claimed in `telegram_digest_deliveries`, and
 * sent once the working day has started. Birthdays are not posted because no date of birth
 * is stored anywhere; they would need that field, and a decision about who may see it, first.
 */
@Injectable()
export class GroupBroadcastService {
  private readonly logger = new Logger(GroupBroadcastService.name);
  private readonly isTest: boolean;

  constructor(
    @InjectRepository(AnnouncementEntity)
    private readonly announcements: Repository<AnnouncementEntity>,
    @InjectRepository(CompanyEventEntity)
    private readonly events: Repository<CompanyEventEntity>,
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    @InjectRepository(TelegramDigestDeliveryEntity)
    private readonly digests: Repository<TelegramDigestDeliveryEntity>,
    private readonly settings: OrganizationSettingsService,
    private readonly telegram: TelegramService,
    private readonly links: TelegramLinkService,
    private readonly people: UsersService,
    config: ConfigService<Environment, true>,
  ) {
    this.isTest = config.get('NODE_ENV', { infer: true }) === 'test';
  }

  @OnEvent(NotificationEvent.ANNOUNCEMENT_PUBLISHED)
  async onAnnouncementPublished(event: AnnouncementEvent): Promise<void> {
    if (this.isTest) {
      return;
    }

    await this.runSafely('announcement release', () => this.postAnnouncement(event.announcementId));
  }

  @OnEvent(NotificationEvent.EVENT_CREATED)
  async onEventCreated(event: CompanyEventEvent): Promise<void> {
    if (this.isTest) {
      return;
    }

    await this.runSafely('event creation', () => this.postEvent(event.eventId));
  }

  @Cron(CronExpression.EVERY_5_MINUTES)
  async sweep(): Promise<void> {
    if (this.isTest) {
      return;
    }

    await this.runSafely('retry sweep', () => this.retryPending());
    await this.runSafely('anniversary pass', () => this.postAnniversaries());
  }

  /** Posts one announcement if it is due for the group. True when it went out. */
  async postAnnouncement(id: string, now = new Date()): Promise<boolean> {
    const target = await this.target();

    if (!target) {
      return false;
    }

    const row = await this.announcements.findOne({ where: { id } });
    const span = row ? announcementSpan(row, target.timezone) : null;

    if (!row || !span || !isAnnouncementPostable(row, span, now, target.today(now))) {
      return false;
    }

    // Claim first: only one caller can move the column from empty, so only one sends.
    const claim = await this.announcements.update(
      { id, telegramPostedAt: IsNull() },
      { telegramPostedAt: now },
    );

    if (claim.affected !== 1) {
      return false;
    }

    const result = await this.telegram.send(
      target.chatId,
      announcementText(
        { title: row.title, body: row.body, category: row.category, span },
        target.organizationName,
        target.timezone,
      ),
    );

    return this.settle(result, `announcement "${row.title}"`, () =>
      this.announcements.update({ id }, { telegramPostedAt: null }),
    );
  }

  /** Posts one company event if it is due for the group. True when it went out. */
  async postEvent(id: string, now = new Date()): Promise<boolean> {
    const target = await this.target();

    if (!target) {
      return false;
    }

    const row = await this.events.findOne({ where: { id } });

    if (!row || !isEventPostable(row, now, target.today(now))) {
      return false;
    }

    const claim = await this.events.update(
      { id, telegramPostedAt: IsNull() },
      { telegramPostedAt: now },
    );

    if (claim.affected !== 1) {
      return false;
    }

    const result = await this.telegram.send(
      target.chatId,
      eventText(row, target.organizationName, target.timezone),
    );

    return this.settle(result, `event "${row.title}"`, () =>
      this.events.update({ id }, { telegramPostedAt: null }),
    );
  }

  /**
   * Today's work anniversaries, as one message, once the working day has started.
   *
   * Claimed per date in `telegram_digest_deliveries`. The people are fixed for the day --
   * they are a function of joining dates -- so, unlike leave, nothing can become due later in
   * the day and a per-date claim loses nothing.
   */
  async postAnniversaries(now = new Date()): Promise<boolean> {
    const target = await this.target();

    if (!target) {
      return false;
    }

    const today = target.today(now);

    if (await this.digests.existsBy({ digestKind: ANNIVERSARY_DIGEST_KIND, digestDate: today })) {
      return false;
    }

    // The organisation's default shift start, as the leave summary uses: "congratulations"
    // at four in the morning is a message nobody reads.
    const version = await this.people.resolvePolicyVersion({ attendancePolicyId: null }, today);

    if (
      !version ||
      !isWithinAnnounceWindow({
        minutesNow: toMinutes(businessTime(target.timezone, now)),
        workStartTime: version.workStartTime,
      })
    ) {
      return false;
    }

    const colleagues = await this.users.find({
      where: { status: UserStatus.ACTIVE, joinedOn: Not(IsNull()) },
      select: { id: true, firstName: true, lastName: true, joinedOn: true },
    });
    const celebrating = colleagues
      .filter((user) => user.joinedOn && anniversaryIn(user.joinedOn, yearOf(today)) === today)
      .map((user) => ({
        name: `${user.firstName} ${user.lastName}`.trim(),
        years: yearOf(today) - yearOf(user.joinedOn ?? today),
      }))
      .sort((left, right) => left.name.localeCompare(right.name));

    // Nothing is claimed on a day with nobody to congratulate, so a colleague whose joining
    // date is corrected later that morning is still congratulated at the next pass.
    if (celebrating.length === 0) {
      return false;
    }

    const claim = await this.digests
      .createQueryBuilder()
      .insert()
      .values({ digestKind: ANNIVERSARY_DIGEST_KIND, digestDate: today })
      .orIgnore()
      .execute();
    const claimId = claim.identifiers.at(0)?.id as string | undefined;

    if (!claimId) {
      return false;
    }

    const result = await this.telegram.send(
      target.chatId,
      anniversaryText(celebrating, today, target.organizationName, target.timezone, ordinal),
    );

    if (result.ok) {
      await this.digests.update(
        { id: claimId },
        { sentAt: new Date(), externalMessageId: result.messageId },
      );
    } else if (result.permanent) {
      await this.digests.update({ id: claimId }, { failureReason: result.reason.slice(0, 300) });
    }

    return this.settle(result, 'work anniversaries', () => this.digests.delete({ id: claimId }));
  }

  /** Whatever the immediate attempts could not send, still fresh enough to be news. */
  private async retryPending(now = new Date()): Promise<void> {
    if (!(await this.target())) {
      return;
    }

    const since = new Date(now.getTime() - BROADCAST_MAX_AGE_MS);
    const [announcements, events] = await Promise.all([
      this.announcements.find({
        where: {
          audienceScope: AudienceScope.ALL,
          archivedAt: IsNull(),
          telegramPostedAt: IsNull(),
          publishAt: Between(since, now),
        },
        select: { id: true },
        order: { publishAt: 'ASC' },
        take: SWEEP_BATCH,
      }),
      this.events.find({
        where: {
          visibilityScope: AudienceScope.ALL,
          cancelledAt: IsNull(),
          telegramPostedAt: IsNull(),
          createdAt: MoreThanOrEqual(since),
        },
        select: { id: true },
        order: { createdAt: 'ASC' },
        take: SWEEP_BATCH,
      }),
    ]);

    // One at a time, oldest first, so the group reads them in the order they happened.
    for (const { id } of announcements) {
      await this.postAnnouncement(id, now);
    }

    for (const { id } of events) {
      await this.postEvent(id, now);
    }
  }

  /** Where to post, or null when there is nowhere: no group connected, or no bot. */
  private async target(): Promise<{
    chatId: string;
    timezone: string;
    organizationName: string;
    today: (at: Date) => string;
  } | null> {
    const settings = await this.settings.get();
    const chatId = settings.telegramAnnouncementGroupChatId;

    if (!chatId || !(await this.telegram.isConfigured())) {
      return null;
    }

    return {
      chatId,
      timezone: settings.timezone,
      organizationName: settings.organizationName,
      today: (at) => businessDate(settings.timezone, at),
    };
  }

  /**
   * Handles what Telegram answered after a claim.
   *
   * A transient failure hands the item back for the next sweep. A permanent one means the bot
   * can no longer post there at all, so the group is disconnected -- the Settings screen then
   * says so, rather than claiming a group is connected while every post fails.
   */
  private async settle(
    result: SendResult,
    what: string,
    release: () => Promise<unknown>,
  ): Promise<boolean> {
    if (result.ok) {
      this.logger.log(`Posted ${what} to the announcement group`);

      return true;
    }

    if (result.permanent) {
      this.logger.warn(`Disconnecting the Telegram announcement group: ${result.reason}`);
      await this.links.disconnectAnnouncementGroup();

      return false;
    }

    await release();
    this.logger.warn(`Telegram post of ${what} deferred to the next sweep: ${result.reason}`);

    return false;
  }

  private async runSafely(reason: string, work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (error) {
      // Never out of here: the caller is an event listener or the scheduler, and neither an
      // announcement nor an event may fail because the group could not be told about it.
      this.logger.error(
        `Announcement group ${reason} failed`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
