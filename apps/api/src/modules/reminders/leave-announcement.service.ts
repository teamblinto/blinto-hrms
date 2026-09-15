import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';

import { businessDate, businessTime } from '../../common/time/business-date';
import type { Environment } from '../../config/environment';
import { LeaveAnnouncementEntity, LeaveRequestDayEntity } from '../../database/entities';
import { LeaveRequestStatus } from '../../database/enums';
import { NotificationEvent } from '../notifications/notification-events';
import type { LeaveDecidedEvent } from '../notifications/notification-events';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { TelegramLinkService } from '../telegram/telegram-link.service';
import { TelegramService } from '../telegram/telegram.service';
import { UsersService } from '../users/users.service';
import { toMinutes } from './due-reminders';
import {
  isWithinAnnounceWindow,
  type LeaveAnnouncement,
  leaveAnnouncementText,
  positionAmong,
} from './leave-announcements';

/**
 * Telling the leave group who is away, one day of leave at a time.
 *
 * What this replaces sent a single summary per calendar date, claimed in
 * `telegram_digest_deliveries`, inside a five-minute window at the shift start. Both halves of
 * that were wrong in the same way -- they turned an ordinary hiccup into silence:
 *
 * - Five minutes is not long enough to survive a restart, a deploy or one slow query, and a
 *   missed window lost the whole day with nothing in the logs to say so.
 * - The claim was per *date*, so once the day was spoken for, leave approved later that
 *   morning could never be announced. Somebody applying for leave starting today, after the
 *   window, simply never appeared.
 *
 * Now a row is claimed per person per day. That is what makes the rest fall out: passes can
 * run as often as they like without repeating themselves, leave approved at eleven is
 * announced at the next pass, and a three-day absence is announced on each of its three
 * mornings -- with the span on every line, so the third is not read as a fresh absence.
 *
 * Leave for today gets said at once rather than waiting for a pass: approving it fires
 * {@link NotificationEvent.LEAVE_DECIDED}, and a decision covering today runs a pass there
 * and then. The claim makes that safe to do alongside the schedule -- whichever gets there
 * first sends, and the other finds nothing to do.
 *
 * Posted to the leave group and never the clock-in one. An attendance room fills up with
 * arrivals all morning, and a leave notice posted into it is missed by the people who needed
 * it; binding one chat to both is refused when the group is connected.
 */
@Injectable()
export class LeaveAnnouncementService {
  private readonly logger = new Logger(LeaveAnnouncementService.name);
  private readonly isTest: boolean;

  constructor(
    @InjectRepository(LeaveAnnouncementEntity)
    private readonly announcements: Repository<LeaveAnnouncementEntity>,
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

  /**
   * Hourly, and only the passes inside the working day do anything.
   *
   * Frequency is free here, which is the point of claiming a row per person per day: a pass
   * that finds nothing new sends nothing, so running often costs one indexed query and can
   * never produce a second message. What it buys is lateness -- the common case is leave
   * booked last week whose first morning is today, and nothing can announce that before the
   * day itself, so the only question is how long after the shift starts the group hears. An
   * hour is the worst case; two-hourly would have made it two.
   *
   * It is also why a pass lost to a restart costs nothing: the next one announces whatever
   * the last should have. The window decides when the group is worth interrupting; it can
   * never decide that something goes unsaid.
   */
  @Cron(CronExpression.EVERY_HOUR)
  async runScheduled(): Promise<void> {
    if (this.isTest) {
      return;
    }

    await this.runSafely('scheduled pass');
  }

  /**
   * Leave approved for today, announced now rather than at the next pass.
   *
   * Only when the decision covers today: leave approved for next week is announced on the
   * morning it starts, which is when the group can do anything with it.
   */
  @OnEvent(NotificationEvent.LEAVE_DECIDED)
  async onLeaveDecided(event: LeaveDecidedEvent): Promise<void> {
    if (this.isTest || !event.approved) {
      return;
    }

    const today = businessDate(await this.settings.timezone());

    if (event.startDate > today || event.endDate < today) {
      return;
    }

    await this.runSafely('approval of leave covering today');
  }

  private async runSafely(reason: string): Promise<void> {
    try {
      await this.run();
    } catch (error) {
      // A pass that throws must not take the scheduler down, and must not take an approval
      // down with it either: the next pass is a perfectly good retry.
      this.logger.error(
        `Leave announcement pass failed (${reason})`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /** One pass. Returns true when something went out, which is what the tests read. */
  async run(now = new Date()): Promise<boolean> {
    const settings = await this.settings.get();
    const chatId = settings.telegramLeaveGroupChatId;

    // No leave group connected is the switch: there is nowhere to post, so there is nothing
    // to decide and no preference to keep in step with it.
    if (!chatId || !(await this.telegram.isConfigured())) {
      return false;
    }

    const today = businessDate(settings.timezone, now);

    /*
     * The shift start of the policy in force today, resolved the way every employee's is.
     *
     * Passing a user with no policy of their own gives the organisation's default, which is
     * the right answer for a message about the whole office -- and it means moving the shift
     * moves the announcements with it rather than leaving a second time to remember.
     */
    const version = await this.users.resolvePolicyVersion({ attendancePolicyId: null }, today);

    if (
      !version ||
      !isWithinAnnounceWindow({
        minutesNow: toMinutes(businessTime(settings.timezone, now)),
        workStartTime: version.workStartTime,
      })
    ) {
      return false;
    }

    const pending = await this.unannounced(today);

    if (pending.length === 0) {
      return false;
    }

    return this.deliver(chatId, today, pending, settings.timezone);
  }

  /**
   * Everybody on approved leave today whose day has not been announced yet.
   *
   * Read from the per-day rows rather than from the request span, which is what makes
   * weekends and holidays fall out for free: those are stored with a zero fraction, so a
   * positive one leaves exactly the days somebody is actually away. A public holiday
   * therefore produces nothing, with no holiday check here.
   *
   * The already-announced ones are filtered before anything is claimed. The claim would
   * catch them anyway -- that is what the unique key is for -- but a pass that ran every two
   * hours and claimed nothing would still be writing rows it had to throw away.
   */
  private async unannounced(
    today: string,
  ): Promise<(LeaveAnnouncement & { leaveRequestId: string })[]> {
    const todays = await this.leaveDays.find({
      where: { leaveDate: today, leaveRequest: { status: LeaveRequestStatus.APPROVED } },
      relations: { leaveRequest: { leaveType: true, user: true } },
    });

    const taken = todays.filter((day) => Number(day.dayFraction) > 0);

    if (taken.length === 0) {
      return [];
    }

    const requestIds = taken.map((day) => day.leaveRequestId);
    const [alreadySaid, everyDay] = await Promise.all([
      this.announcements.find({
        where: { leaveDate: today, leaveRequestId: In(requestIds) },
        select: { leaveRequestId: true },
      }),
      // Every day of those requests, so today's position within the leave can be counted.
      this.leaveDays.find({
        where: { leaveRequestId: In(requestIds) },
        select: { leaveRequestId: true, leaveDate: true, dayFraction: true },
      }),
    ]);

    const said = new Set(alreadySaid.map((row) => row.leaveRequestId));

    return taken.flatMap((day) => {
      if (said.has(day.leaveRequestId)) {
        return [];
      }

      const position = positionAmong(
        everyDay
          .filter((row) => row.leaveRequestId === day.leaveRequestId)
          .map((row) => ({ leaveDate: row.leaveDate, dayFraction: Number(row.dayFraction) })),
        today,
      );

      // Unreachable -- today is in the list by construction -- but the alternative to
      // checking is a message claiming "day NaN of NaN".
      if (!position) {
        return [];
      }

      return [
        {
          leaveRequestId: day.leaveRequestId,
          employeeName:
            `${day.leaveRequest.user.firstName} ${day.leaveRequest.user.lastName}`.trim(),
          leaveTypeName: day.leaveRequest.leaveType.name,
          dayFraction: Number(day.dayFraction),
          ...position,
        },
      ];
    });
  }

  /**
   * Claims each day, then sends one message for whatever was claimed.
   *
   * The claim is an insert that ignores conflicts, so the unique key on (request, date)
   * decides who sends when two passes overlap -- or when a pass and an approval do. Claiming
   * before sending is what makes that safe: sending first and recording afterwards turns a
   * slow write into a group told twice.
   *
   * The cost of that order is a claim whose send then fails, which would be a day announced
   * to nobody and remembered as done. So a transient failure releases the claims again and
   * the next pass retries them. A permanent one does not: by then the group has been
   * disconnected, and there is nothing left to retry against.
   */
  private async deliver(
    chatId: string,
    today: string,
    pending: (LeaveAnnouncement & { leaveRequestId: string })[],
    timezone: string,
  ): Promise<boolean> {
    const claimed: { id: string; entry: LeaveAnnouncement }[] = [];

    for (const entry of pending) {
      const claim = await this.announcements
        .createQueryBuilder()
        .insert()
        .values({ leaveRequestId: entry.leaveRequestId, leaveDate: today })
        .orIgnore()
        .execute();

      const id = claim.identifiers.at(0)?.id as string | undefined;

      if (id) {
        claimed.push({ id, entry });
      }
    }

    if (claimed.length === 0) {
      return false;
    }

    const ids = claimed.map((row) => row.id);
    const result = await this.telegram.send(
      chatId,
      leaveAnnouncementText(
        claimed.map((row) => row.entry),
        today,
        timezone,
      ),
    );

    if (result.ok) {
      await this.announcements.update(
        { id: In(ids) },
        { sentAt: new Date(), externalMessageId: result.messageId },
      );

      return true;
    }

    if (result.permanent) {
      /*
       * The bot was removed from the group, or the group is gone. Unbound rather than
       * retried, so the screen stops claiming a group is connected -- removing the bot from a
       * chat is an instruction, and reading it as one is more honest than logging the same
       * refusal every two hours. The claims stay, because there is nothing to retry into.
       */
      await this.announcements.update(
        { id: In(ids) },
        { failureReason: result.reason.slice(0, 300) },
      );
      this.logger.warn(`Disconnecting the Telegram leave group: ${result.reason}`);
      await this.links.disconnectLeaveGroup();

      return false;
    }

    // Transient: give the days back, so the next pass says what this one could not.
    await this.announcements.delete({ id: In(ids) });
    this.logger.warn(`Leave announcement deferred to the next pass: ${result.reason}`);

    return false;
  }
}
