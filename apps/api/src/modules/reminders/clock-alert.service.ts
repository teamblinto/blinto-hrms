import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { businessTime } from '../../common/time/business-date';
import { UserEntity } from '../../database/entities';
import type { AttendanceClockedEvent } from '../notifications/notification-events';
import { NotificationEvent } from '../notifications/notification-events';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { TelegramLinkService } from '../telegram/telegram-link.service';
import { escapeHtml, TelegramService } from '../telegram/telegram.service';
import { formatClock } from './due-reminders';

/**
 * Announces clocking in and out: to the office group, and to the person who did it.
 *
 * Two audiences, and they are told different things on purpose.
 *
 * The group gets the fact and the time -- who arrived, when -- because that is what makes an
 * attendance feed useful to colleagues looking for each other. It does **not** get how late
 * somebody was. That would put a running commentary on one person's timekeeping in front of
 * everybody, and it contradicts a decision already made deliberately elsewhere: the Late
 * Today panel is restricted to HR precisely because lateness is somebody's record rather
 * than a shared fact about the day.
 *
 * The person gets a receipt: the same fact, addressed to them. Their minutes are not repeated
 * here either -- they are on their own dashboard card, under the word Late, where there is
 * room to explain what the figure is measured from.
 *
 * Driven by the event the attendance service already emits, so clocking in from anywhere --
 * the dashboard button, an HR correction -- announces itself without the clock-in path
 * knowing that Telegram exists.
 */
@Injectable()
export class ClockAlertService {
  private readonly logger = new Logger(ClockAlertService.name);

  constructor(
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    private readonly settings: OrganizationSettingsService,
    private readonly telegram: TelegramService,
    private readonly links: TelegramLinkService,
  ) {}

  @OnEvent(NotificationEvent.ATTENDANCE_CLOCKED)
  async onClocked(event: AttendanceClockedEvent): Promise<void> {
    try {
      await this.announce(event);
    } catch (error) {
      /*
       * Swallowed, and that is the whole point of doing this on an event.
       *
       * The clock-in has already been recorded and answered; there is nobody left to tell.
       * A Telegram outage must not turn somebody's arrival into an error on their screen,
       * and it certainly must not roll one back.
       */
      this.logger.error(
        `Could not announce a clock-${event.direction === 'IN' ? 'in' : 'out'} for user ${event.userId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private async announce(event: AttendanceClockedEvent): Promise<void> {
    const settings = await this.settings.get();

    if (!settings.clockAlertsEnabled || !(await this.telegram.isConfigured())) {
      return;
    }

    const employee = await this.users.findOne({ where: { id: event.userId } });

    if (!employee) {
      return;
    }

    const time = formatClock(businessTime(settings.timezone, new Date(event.at)));

    if (settings.telegramGroupChatId) {
      await this.toGroup(settings.telegramGroupChatId, employee, event.direction, time);
    }

    if (employee.telegramChatId) {
      await this.toEmployee(employee, event.direction, time);
    }
  }

  /** The office feed: who, what, when, and nothing about their record. */
  private async toGroup(
    chatId: string,
    employee: UserEntity,
    direction: 'IN' | 'OUT',
    time: string,
  ): Promise<void> {
    const result = await this.telegram.send(chatId, groupAlertText(employee, direction, time));

    if (!result.ok && result.permanent) {
      /*
       * The bot was removed from the group, or the group is gone.
       *
       * Unbound rather than retried, so the screen stops claiming a group is connected and
       * an administrator can see that it is not. Removing the bot from a chat is an
       * instruction, and reading it as one is more honest than logging the same refusal
       * every time anybody arrives.
       */
      this.logger.warn(`Disconnecting the Telegram group: ${result.reason}`);
      await this.links.disconnectGroup();
    }
  }

  /**
   * Their own copy of it.
   *
   * Worth sending even though they just pressed the button themselves: it is the receipt.
   * The commonest attendance dispute is whether a clock-in registered at all, and a message
   * in a chat they keep answers it without anybody opening the app.
   */
  private async toEmployee(
    employee: UserEntity,
    direction: 'IN' | 'OUT',
    time: string,
  ): Promise<void> {
    const result = await this.telegram.send(
      employee.telegramChatId ?? '',
      employeeAlertText(direction, time),
    );

    if (!result.ok && result.permanent) {
      await this.links.disconnect(employee.id);
    }
  }
}

/** Just enough of an employee to be announced. */
export type AnnouncedEmployee = Pick<UserEntity, 'firstName' | 'lastName' | 'telegramChatId'>;

/**
 * What the group is told: who, and when.
 *
 * Deliberately not how late they were. That would put a running commentary on one person's
 * timekeeping in front of their colleagues, and it would contradict a decision already made
 * elsewhere in this product on purpose -- the Late Today panel is restricted to HR because
 * lateness is somebody's record rather than a shared fact about the day. The employee's own
 * message and their own dashboard card are where that figure belongs.
 */
export function groupAlertText(
  employee: AnnouncedEmployee,
  direction: 'IN' | 'OUT',
  time: string,
): string {
  const icon = direction === 'IN' ? '🟢' : '🔴';
  const verb = direction === 'IN' ? 'clocked in' : 'clocked out';

  return `${icon} ${mention(employee)} ${verb} at <b>${escapeHtml(time)}</b>`;
}

/**
 * What the person is told: the receipt.
 *
 * Worth sending even though they pressed the button themselves. The commonest attendance
 * dispute is whether a clock-in registered at all, and a message in a chat they keep answers
 * it without anybody opening the app.
 */
export function employeeAlertText(direction: 'IN' | 'OUT', time: string): string {
  return `✅ You clocked ${direction === 'IN' ? 'in' : 'out'} at <b>${escapeHtml(time)}</b>`;
}

/**
 * The employee's name, as a real Telegram mention when one can be managed.
 *
 * `tg://user?id=` turns the name into a link that notifies them, and it works without their
 * @username -- which is optional on Telegram and changeable by its owner, so not something
 * to depend on. It needs their numeric id, which is exactly what connecting a chat provided:
 * somebody who connected gets a mention that pings them, everybody else gets their name in
 * bold. The two read the same in the group; only one taps through.
 */
function mention(employee: AnnouncedEmployee): string {
  const name = escapeHtml(`${employee.firstName} ${employee.lastName}`.trim());

  return employee.telegramChatId
    ? `<a href="tg://user?id=${employee.telegramChatId}">${name}</a>`
    : `<b>${name}</b>`;
}
