import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Not, IsNull, Repository } from 'typeorm';

import type { Environment } from '../../config/environment';
import { businessDate, businessTime, isoWeekday } from '../../common/time/business-date';
import { HolidayEntity, ReminderDeliveryEntity, UserEntity } from '../../database/entities';
import { ReminderKind, UserStatus } from '../../database/enums';
import { AttendanceService, type PresenceToday } from '../attendance/attendance.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { TelegramLinkService } from '../telegram/telegram-link.service';
import { escapeHtml, TelegramService } from '../telegram/telegram.service';
import { UsersService } from '../users/users.service';
import { formatClock, remindersDue, toMinutes } from './due-reminders';

/**
 * The four shift reminders, sent to Telegram.
 *
 * Every minute, this asks a single question of every employee who has connected a chat: has
 * one of their four moments passed since the last pass, and does it still apply? The moments
 * come from the attendance policy in force for that person on that date, so an organisation
 * running two shifts gets two sets of timings without anything here knowing that.
 *
 * Nobody is messaged on a day the office is shut -- a holiday, or a weekday the policy does
 * not work -- or while they are on approved leave. That is the difference between a reminder
 * and a nuisance, and it is also why the leave check reads the same presence the workforce
 * board reads rather than a second interpretation of the same tables.
 *
 * Sending is idempotent through `reminder_deliveries`: the row is claimed before the message
 * is sent, and a claim that conflicts means somebody has already been told. Two processes,
 * a restart mid-pass, and the catch-up window above all rest on that.
 */
@Injectable()
export class ShiftReminderService {
  private readonly logger = new Logger(ShiftReminderService.name);
  private readonly appUrl: string;
  private readonly isTest: boolean;
  /** So an unconfigured deployment says so once rather than every minute forever. */
  private warnedUnconfigured = false;

  constructor(
    @InjectRepository(ReminderDeliveryEntity)
    private readonly deliveries: Repository<ReminderDeliveryEntity>,
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    @InjectRepository(HolidayEntity)
    private readonly holidays: Repository<HolidayEntity>,
    private readonly attendance: AttendanceService,
    private readonly usersService: UsersService,
    private readonly settings: OrganizationSettingsService,
    private readonly telegram: TelegramService,
    private readonly links: TelegramLinkService,
    config: ConfigService<Environment, true>,
  ) {
    this.appUrl = config.getOrThrow<string>('APP_URL');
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
      // A pass that throws must not take the scheduler down with it: the next minute is a
      // perfectly good retry, and the catch-up window means nothing is lost by one failure.
      this.logger.error(
        'Reminder pass failed',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /** One pass. Returns how many messages went out, which is what the tests and logs read. */
  async run(now = new Date()): Promise<number> {
    const settings = await this.settings.get();

    if (!settings.remindersEnabled) {
      return 0;
    }

    if (!(await this.telegram.isConfigured())) {
      if (!this.warnedUnconfigured) {
        this.logger.warn(
          'Shift reminders are enabled but TELEGRAM_BOT_TOKEN is not set; nothing will be sent',
        );
        this.warnedUnconfigured = true;
      }

      return 0;
    }

    const today = businessDate(settings.timezone, now);
    const minutesNow = toMinutes(businessTime(settings.timezone, now));

    // A declared holiday stops everything, for everybody, before a single row is read.
    const holiday = await this.holidays.findOne({
      where: { holidayDate: today, isActive: true },
    });

    if (holiday) {
      return 0;
    }

    const recipients = await this.users.find({
      where: {
        status: In([UserStatus.ACTIVE, UserStatus.SUSPENDED]),
        telegramChatId: Not(IsNull()),
      },
    });

    if (recipients.length === 0) {
      return 0;
    }

    const presence = await this.attendance.presenceOn(today);
    const weekday = isoWeekday(today);
    let sent = 0;

    for (const employee of recipients) {
      try {
        sent += await this.remindOne({
          employee,
          today,
          weekday,
          minutesNow,
          presence: presence.get(employee.id),
          clockInGrace: settings.clockInReminderMinutes,
          clockOutGrace: settings.clockOutReminderMinutes,
        });
      } catch (error) {
        // One employee's failure is not the organisation's. A missing policy, a chat that
        // has gone strange: the rest of the roster still gets its reminders.
        this.logger.error(
          `Could not send reminders to user ${employee.id}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }

    await this.links.purgeExpiredTokens();

    return sent;
  }

  /** Everything owed to one person right now, which is usually nothing. */
  private async remindOne(input: {
    employee: UserEntity;
    today: string;
    weekday: number;
    minutesNow: number;
    presence: PresenceToday | undefined;
    clockInGrace: number;
    clockOutGrace: number;
  }): Promise<number> {
    const { employee, presence } = input;

    if (presence?.presence === 'ON_LEAVE') {
      // Approved leave, and no clock-in: they are not expected, so there is nothing to
      // remind them of. Somebody who came in anyway reads as CLOCKED_IN and is reminded.
      return 0;
    }

    const version = await this.usersService.resolvePolicyVersion(employee, input.today);

    if (!version?.workingDays.includes(input.weekday)) {
      // No policy to take the times from, or a day this person's week does not include.
      return 0;
    }

    let sent = 0;

    const due = remindersDue({
      minutesNow: input.minutesNow,
      weekday: input.weekday,
      workingDays: version.workingDays,
      workStartTime: version.workStartTime,
      workEndTime: version.workEndTime,
      presence: presence?.presence ?? 'NOT_STARTED',
      clockInGrace: input.clockInGrace,
      clockOutGrace: input.clockOutGrace,
    });

    for (const kind of due) {
      const text = this.compose(kind, {
        startsAt: formatClock(version.workStartTime),
        endsAt: formatClock(version.workEndTime),
        clockInGrace: input.clockInGrace,
        clockOutGrace: input.clockOutGrace,
      });

      if (await this.deliver(employee, input.today, kind, text)) {
        sent += 1;
      }
    }

    return sent;
  }

  /**
   * What each reminder actually says.
   *
   * Written as the sentence somebody reads on a phone, with their own shift times in it
   * rather than a generic instruction. "It is 30 minutes past your 8:30 am start" is
   * actionable in a way that "you have not clocked in" is not, and it also lets somebody
   * spot a wrong shift time in a policy nobody had reason to look at.
   *
   * Every value is escaped for the reason every value here is: Telegram parses this as HTML,
   * and one malformed message is a message that does not arrive at all.
   */
  private compose(
    kind: ReminderKind,
    shift: { startsAt: string; endsAt: string; clockInGrace: number; clockOutGrace: number },
  ): string {
    const startsAt = escapeHtml(shift.startsAt);
    const endsAt = escapeHtml(shift.endsAt);
    const wording: Record<ReminderKind, [string, string]> = {
      [ReminderKind.SHIFT_START]: [
        '⏰ <b>Your shift starts now</b>',
        `Shift start is ${startsAt}. Clock in once you are at your desk.`,
      ],
      [ReminderKind.MISSING_CLOCK_IN]: [
        '⚠️ <b>You have not clocked in</b>',
        `It is ${String(shift.clockInGrace)} minutes past your ${startsAt} start and there is no clock-in against today.`,
      ],
      [ReminderKind.SHIFT_END]: [
        '🌙 <b>Your shift is over</b>',
        `Shift end is ${endsAt}. Clock out so today's hours are recorded.`,
      ],
      [ReminderKind.MISSING_CLOCK_OUT]: [
        '⚠️ <b>You are still clocked in</b>',
        `Your shift ended at ${endsAt}, ${String(shift.clockOutGrace)} minutes ago, and your session is still open. Clock out, or the day is closed automatically and lands in HR's review queue.`,
      ],
    };

    const [heading, body] = wording[kind];

    return `${heading}\n${body}\n\n<a href="${this.appUrl}">Open Blinto HRMS</a>`;
  }

  /**
   * Claims the reminder, then sends it.
   *
   * The claim is an insert that ignores conflicts, so the unique key on
   * (employee, kind, date) decides who sends: exactly one caller gets a row back and
   * everybody else gets nothing and stops. Doing it in this order is what makes the
   * catch-up window safe -- the alternative, sending and then recording, turns a slow write
   * into a duplicate message and a person who stops trusting the channel.
   */
  private async deliver(
    employee: UserEntity,
    date: string,
    kind: ReminderKind,
    text: string,
  ): Promise<boolean> {
    const claim = await this.deliveries
      .createQueryBuilder()
      .insert()
      .values({ userId: employee.id, reminderKind: kind, reminderDate: date })
      .orIgnore()
      .execute();

    const claimed = claim.identifiers.at(0)?.id as string | undefined;

    if (!claimed) {
      return false;
    }

    const chatId = employee.telegramChatId;

    if (!chatId) {
      return false;
    }

    const result = await this.telegram.send(chatId, text);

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
       * The chat is gone -- blocked, or the account deleted -- so the stored id is dead and
       * every future reminder for this person would fail the same way, silently, forever.
       *
       * Disconnecting says it out loud instead: their profile goes back to "not connected",
       * which is both true and something they can act on. It is also what blocking a bot
       * means, so treating it as an instruction rather than an error is the honest reading.
       */
      this.logger.warn(`Disconnecting Telegram for user ${employee.id}: ${result.reason}`);
      await this.links.disconnect(employee.id);
    }

    return false;
  }
}
