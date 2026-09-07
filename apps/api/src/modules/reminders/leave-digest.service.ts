import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { businessDate, businessTime } from '../../common/time/business-date';
import type { Environment } from '../../config/environment';
import { LeaveRequestDayEntity, TelegramDigestDeliveryEntity } from '../../database/entities';
import { LeaveRequestStatus } from '../../database/enums';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { TelegramLinkService } from '../telegram/telegram-link.service';
import { TelegramService } from '../telegram/telegram.service';
import { UsersService } from '../users/users.service';
import { toMinutes } from './due-reminders';
import { isLeaveDigestDue, type LeaveToday, leaveDigestText } from './leave-digest';

/** The one digest this service sends, and the key that stops it going twice in a day. */
const DIGEST_KIND = 'LEAVE_TODAY';

/**
 * The daily "who is on leave today" summary, posted to the leave group.
 *
 * Deliberately a different chat from the clock-in feed, and the separation is the point of
 * the design rather than a detail of it: an attendance room fills up with arrivals all
 * morning, and a leave summary posted into it would be missed by exactly the people who
 * needed it. This service reads `telegramLeaveGroupChatId` and never the attendance one; the
 * clock alerts read the attendance one and never this. Binding the same chat to both is
 * refused when the group is connected, so the two cannot be crossed by accident either.
 *
 * One bot serves both. A Telegram bot can be a member of any number of chats and every send
 * names the chat it is for, so a second token would buy nothing and add a credential to look
 * after.
 *
 * Nothing is sent on a day nobody is away. A channel that posts "nobody is on leave today"
 * every morning is one people mute, and then they miss the morning that mattered.
 */
@Injectable()
export class LeaveDigestService {
  private readonly logger = new Logger(LeaveDigestService.name);
  private readonly isTest: boolean;

  constructor(
    @InjectRepository(TelegramDigestDeliveryEntity)
    private readonly deliveries: Repository<TelegramDigestDeliveryEntity>,
    @InjectRepository(LeaveRequestDayEntity)
    private readonly leaveDays: Repository<LeaveRequestDayEntity>,
    private readonly settings: OrganizationSettingsService,
    private readonly telegram: TelegramService,
    private readonly links: TelegramLinkService,
    private readonly users: UsersService,
    config: ConfigService<Environment, true>,
  ) {
    this.isTest = config.get('NODE_ENV', { infer: true }) === 'test';
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async runScheduled(): Promise<void> {
    if (this.isTest) {
      return;
    }

    try {
      await this.run();
    } catch (error) {
      // A pass that throws must not take the scheduler down: the next minute is a perfectly
      // good retry, and the catch-up window means one failure loses nothing.
      this.logger.error(
        'Leave digest pass failed',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /** One pass. Returns true when a summary went out, which is what the logs and tests read. */
  async run(now = new Date()): Promise<boolean> {
    const settings = await this.settings.get();
    const chatId = settings.telegramLeaveGroupChatId;

    // No leave group connected is the switch: there is nowhere to post, so there is no
    // preference to keep in step with it.
    if (!chatId || !(await this.telegram.isConfigured())) {
      return false;
    }

    const today = businessDate(settings.timezone, now);
    const minutesNow = toMinutes(businessTime(settings.timezone, now));

    /*
     * The shift start of the policy in force today, read the same way every employee's is.
     *
     * Passing a user with no policy of their own resolves the organisation's default, which
     * is the right answer for a message about the whole office -- and it means moving the
     * shift moves the summary with it, rather than leaving a second time to remember.
     */
    const version = await this.users.resolvePolicyVersion({ attendancePolicyId: null }, today);

    if (!version || !isLeaveDigestDue({ minutesNow, workStartTime: version.workStartTime })) {
      return false;
    }

    const entries = await this.onLeaveOn(today);

    /*
     * Nobody away, so nothing is said.
     *
     * Checked after the timing rather than before, so a quiet day costs one query a day
     * instead of one a minute -- and deliberately not claimed as a delivery either: a day
     * with nobody on leave has no message to be sent twice.
     */
    if (entries.length === 0) {
      return false;
    }

    return this.deliver(chatId, today, entries, settings.timezone);
  }

  /**
   * Everybody with approved leave covering a date, with the fraction of the day.
   *
   * Read from the per-day rows rather than from the request span, which is what makes
   * weekends and holidays fall out for free: those days are stored with a zero fraction, so
   * filtering on a positive one leaves exactly the days somebody is actually away. A public
   * holiday therefore produces an empty list and no message, with no holiday check here.
   *
   * Somebody who clocks in anyway still appears. The summary reports what was approved, which
   * at the shift start is all anybody knows -- and a name quietly missing from the list would
   * be read as "they are in", which nothing here can promise yet.
   */
  private async onLeaveOn(date: string): Promise<LeaveToday[]> {
    const days = await this.leaveDays.find({
      where: {
        leaveDate: date,
        leaveRequest: { status: LeaveRequestStatus.APPROVED },
      },
      relations: { leaveRequest: { leaveType: true, user: true } },
    });

    return days
      .filter((day) => Number(day.dayFraction) > 0)
      .map((day) => ({
        employeeName: `${day.leaveRequest.user.firstName} ${day.leaveRequest.user.lastName}`.trim(),
        leaveTypeName: day.leaveRequest.leaveType.name,
        dayFraction: Number(day.dayFraction),
      }));
  }

  /**
   * Claims the day, then sends.
   *
   * The claim is an insert that ignores conflicts, so the unique key on (kind, date) decides
   * who sends: exactly one caller gets a row back and everybody else stops. Doing it in this
   * order is what makes the catch-up window safe -- sending first and recording afterwards
   * turns a slow write into a group told twice.
   */
  private async deliver(
    chatId: string,
    date: string,
    entries: LeaveToday[],
    timezone: string,
  ): Promise<boolean> {
    const claim = await this.deliveries
      .createQueryBuilder()
      .insert()
      .values({ digestKind: DIGEST_KIND, digestDate: date })
      .orIgnore()
      .execute();

    const claimed = claim.identifiers.at(0)?.id as string | undefined;

    if (!claimed) {
      return false;
    }

    const label = new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
      timeZone: timezone,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });

    const result = await this.telegram.send(chatId, leaveDigestText(entries, label));

    if (result.ok) {
      await this.deliveries.update(
        { id: claimed },
        { sentAt: new Date(), externalMessageId: result.messageId },
      );

      return true;
    }

    await this.deliveries.update({ id: claimed }, { failureReason: result.reason.slice(0, 300) });

    if (result.permanent) {
      /*
       * The bot was removed from the group, or the group is gone. Unbound rather than
       * retried, so the screen stops claiming a group is connected -- removing the bot from
       * a chat is an instruction, and reading it as one is more honest than logging the same
       * refusal every morning.
       */
      this.logger.warn(`Disconnecting the Telegram leave group: ${result.reason}`);
      await this.links.disconnectLeaveGroup();
    }

    return false;
  }
}
