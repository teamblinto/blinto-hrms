import { randomBytes } from 'node:crypto';

import {
  BadRequestException,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThan, Repository } from 'typeorm';

import type { TelegramGroupLink } from '@repo/types';

import type { Environment } from '../../config/environment';
import {
  type OrganizationSettingsEntity,
  TelegramLinkTokenEntity,
  UserEntity,
} from '../../database/entities';
import { TelegramLinkPurpose } from '../../database/enums';
import { hasPermission, Permission } from '../rbac/permission';
import { effectivePermissionsFor } from '../rbac/role-permissions';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { escapeHtml, TelegramService } from './telegram.service';

/** What the client needs to send somebody to the bot. */
export interface TelegramConnectLink {
  url: string;
  expiresAt: string;
}

/** The chat a token was presented in, which decides what the token may do. */
interface RedeemingChat {
  id: string;
  type: string;
  /** The group's name, when it is one. */
  title: string | null;
  /** The sender's @username, for a private chat. */
  username: string | null;
}

/**
 * The two group feeds, which are deliberately never the same chat.
 *
 * A leave summary posted into a room filling up with arrivals all morning would be missed by
 * exactly the people who needed it, so the purposes are distinct all the way down: distinct
 * tokens, distinct settings columns, and a refusal when somebody points both at one chat.
 */
export type GroupPurpose =
  | typeof TelegramLinkPurpose.GROUP
  | typeof TelegramLinkPurpose.LEAVE_GROUP
  | typeof TelegramLinkPurpose.ANNOUNCEMENT_GROUP;

/** The chat kinds a group feed may be pointed at: groups, and channels the bot can post in. */
const POSTABLE_CHAT_TYPES = new Set(['group', 'supergroup', 'channel']);

/** How long a connect link is good for. Long enough to switch apps, short enough to matter. */
const LINK_TTL_MINUTES = 15;

/** Telegram's `/start` payload is limited to 64 characters, which this fits inside. */
const TOKEN_BYTES = 24;

/** How long to wait before looking again for a bot token nobody has saved yet. */
const IDLE_POLL_MS = 30_000;

/** And after a failed pass, so a Telegram outage is not hammered. */
const RETRY_POLL_MS = 5_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Connects an employee's account to a Telegram chat, and keeps the connection honest.
 *
 * The problem this solves is that Telegram and this application have no identifier in
 * common. A bot learns a chat id the first time somebody messages it, and a chat id is not
 * something anybody knows about themselves or could type into a form. So the exchange runs
 * in the one direction that works: the employee, already signed in here, asks for a link;
 * that mints a single-use token; the token travels as the payload of `/start`, which
 * Telegram hands to the bot together with the chat id. Both halves meet in
 * {@link redeem}, and only there.
 *
 * The token is a bearer credential for somebody's notifications -- whoever presents it gets
 * that employee's reminders on their own phone -- so it is random, short-lived, single-use,
 * and invalidated in bulk when a new one is asked for.
 */
@Injectable()
export class TelegramLinkService implements OnApplicationBootstrap {
  private readonly logger = new Logger(TelegramLinkService.name);
  private readonly appUrl: string;
  private readonly isTest: boolean;
  /** Telegram's cursor: updates at or below this have been dealt with. */
  private offset = 0;
  private polling = false;

  constructor(
    @InjectRepository(TelegramLinkTokenEntity)
    private readonly tokens: Repository<TelegramLinkTokenEntity>,
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    private readonly telegram: TelegramService,
    private readonly settings: OrganizationSettingsService,
    config: ConfigService<Environment, true>,
  ) {
    this.appUrl = config.getOrThrow<string>('APP_URL');
    this.isTest = config.get('NODE_ENV', { infer: true }) === 'test';
  }

  /**
   * Starts listening for `/start` once the application is up.
   *
   * Started whether or not a bot is configured yet, which is the change that makes the token
   * an administrator's to set: they save one in Settings and the loop picks it up on its next
   * turn, rather than the API needing a restart before anybody can connect. The loop idles
   * cheaply while there is nothing to listen as.
   */
  onApplicationBootstrap(): void {
    if (this.isTest) {
      return;
    }

    this.polling = true;
    void this.poll();
  }

  /**
   * Mints a connect link for one employee.
   *
   * Their outstanding tokens are expired first. Two live links would mean a person who
   * opened the screen twice leaving a working credential behind in the first tab, and the
   * only reason to ask for a second link is that the first one is not being used.
   */
  async createLink(userId: string): Promise<TelegramConnectLink> {
    const username = await this.telegram.username();

    if (!username) {
      throw new BadRequestException({
        code: 'TELEGRAM_NOT_CONFIGURED',
        message: 'Telegram is not set up on this server yet. Ask an administrator to add a bot.',
      });
    }

    await this.tokens.update({ userId, usedAt: IsNull() }, { expiresAt: new Date() });

    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    const expiresAt = new Date(Date.now() + LINK_TTL_MINUTES * 60_000);

    await this.tokens.save(
      this.tokens.create({
        userId,
        token,
        expiresAt,
        usedAt: null,
        purpose: TelegramLinkPurpose.EMPLOYEE,
      }),
    );

    return {
      // `?start=` is Telegram's own deep-link parameter: opening this in Telegram shows the
      // bot with a Start button, and pressing it sends `/start <token>` as a message.
      url: `https://t.me/${username}?start=${token}`,
      expiresAt: expiresAt.toISOString(),
    };
  }

  /**
   * Mints a link that binds a Telegram group as the one clock-ins are posted to.
   *
   * `?startgroup=` rather than `?start=`: Telegram opens a chooser, adds the bot to the group
   * the administrator picks, and delivers `/start <token>` there -- so joining the group and
   * identifying it are the same step. The code is returned alongside the link because a bot
   * already in the group is not re-added by that flow, and pasting `/start <code>` into the
   * group does the same thing.
   *
   * The token is marked as a group token, and only somebody who may change settings can ask
   * for one. Without that distinction any employee's personal link, pasted into a group,
   * would repoint the whole organisation's attendance feed.
   */
  async createGroupLink(
    userId: string,
    purpose: GroupPurpose = TelegramLinkPurpose.GROUP,
  ): Promise<TelegramGroupLink> {
    const username = await this.telegram.username();

    if (!username) {
      throw new BadRequestException({
        code: 'TELEGRAM_NOT_CONFIGURED',
        message: 'Add a Telegram bot first, under Settings, Reminders.',
      });
    }

    await this.tokens.update({ userId, usedAt: IsNull(), purpose }, { expiresAt: new Date() });

    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    const expiresAt = new Date(Date.now() + LINK_TTL_MINUTES * 60_000);

    await this.tokens.save(
      this.tokens.create({
        userId,
        token,
        expiresAt,
        usedAt: null,
        purpose,
      }),
    );

    return {
      url: `https://t.me/${username}?startgroup=${token}`,
      command: `/start ${token}`,
      expiresAt: expiresAt.toISOString(),
    };
  }

  /** Stops posting clock-ins. Removing the bot from the chat has the same effect. */
  async disconnectGroup(): Promise<void> {
    await this.settings.update({ telegramGroupChatId: null, telegramGroupTitle: null });
  }

  /** Stops posting the daily leave summary. The attendance group is left alone. */
  async disconnectLeaveGroup(): Promise<void> {
    await this.settings.update({
      telegramLeaveGroupChatId: null,
      telegramLeaveGroupTitle: null,
    });
  }

  /** Stops posting announcements, events and anniversaries. The other feeds are untouched. */
  async disconnectAnnouncementGroup(): Promise<void> {
    await this.settings.update({
      telegramAnnouncementGroupChatId: null,
      telegramAnnouncementGroupTitle: null,
    });
  }

  /**
   * Points the announcement feed at a chat id typed into Settings.
   *
   * The alternative to the `/start` link, for an administrator who already knows the id --
   * or for a channel, where a bot cannot be sent a command. Telegram is asked about the chat
   * first, so a mistyped id, or a group the bot has not been added to, is refused while the
   * administrator is still looking at the field rather than discovered when nothing arrives.
   * Returns the chat's title, which is what the screen names it by.
   */
  async connectAnnouncementGroup(chatId: string): Promise<string> {
    if (!(await this.telegram.isConfigured())) {
      throw new BadRequestException({
        code: 'TELEGRAM_NOT_CONFIGURED',
        message: 'Add a Telegram bot first, under Settings, Reminders.',
      });
    }

    const chat = await this.telegram.chat(chatId);

    if (!chat) {
      throw new BadRequestException({
        code: 'TELEGRAM_CHAT_NOT_FOUND',
        message:
          'Telegram does not know that chat, or the bot is not in it. Add the bot to the group first, then check the id.',
      });
    }

    if (!POSTABLE_CHAT_TYPES.has(chat.type)) {
      throw new BadRequestException({
        code: 'TELEGRAM_CHAT_NOT_A_GROUP',
        message: 'That is a private chat. Announcements go to a group or a channel.',
      });
    }

    const refusal = this.announcementClash(await this.settings.get(), chat.id);

    if (refusal) {
      throw new BadRequestException({ code: 'TELEGRAM_CHAT_IN_USE', message: refusal });
    }

    const title = chat.title ?? chat.id;

    await this.settings.update({
      telegramAnnouncementGroupChatId: chat.id,
      telegramAnnouncementGroupTitle: title.slice(0, 150),
    });
    this.logger.log(`Telegram announcement group connected: ${title}`);

    return title;
  }

  /**
   * Why a chat may not be the announcement feed, or null when it may.
   *
   * Only the clock-in room is refused: a morning of arrivals would bury the news, which is
   * the same reason the leave summary is kept out of it. Sharing a room with the daily leave
   * summary is allowed -- both are a few messages a day that everybody is meant to read.
   */
  private announcementClash(settings: OrganizationSettingsEntity, chatId: string): string | null {
    return settings.telegramGroupChatId === chatId
      ? 'This group already receives clock-ins. Use a different group for announcements, or disconnect the clock-in feed first.'
      : null;
  }

  /** Disconnects a chat, which is also the way somebody turns reminders off. */
  async disconnect(userId: string): Promise<void> {
    await this.users.update(
      { id: userId },
      { telegramChatId: null, telegramUsername: null, telegramLinkedAt: null },
    );
    await this.tokens.update({ userId, usedAt: IsNull() }, { expiresAt: new Date() });
  }

  /**
   * Redeems a token against the chat that presented it.
   *
   * Returns what to say back in the chat, because the person is waiting in Telegram and the
   * only feedback they can see is the bot's reply. Every refusal is a sentence rather than a
   * code for the same reason.
   */
  async redeem(token: string, chat: RedeemingChat): Promise<string> {
    const row = await this.tokens.findOne({ where: { token } });

    if (row?.usedAt !== null || row.expiresAt.getTime() < Date.now()) {
      return 'That link has expired or has already been used. Open Blinto HRMS and press Connect Telegram again.';
    }

    const inGroup = chat.type === 'group' || chat.type === 'supergroup';

    /*
     * A token is only good for the kind of chat it was minted for.
     *
     * Both directions matter. A personal token redeemed in a group would connect an
     * employee's reminders to a chat the whole office reads, and a group token redeemed in a
     * private chat would point the attendance feed at one person. Neither is something the
     * person doing it would have intended, so both are refused by name.
     */
    if (row.purpose !== TelegramLinkPurpose.EMPLOYEE && !inGroup) {
      return 'That link is for connecting a group. Add me to the group and send it there instead.';
    }

    if (row.purpose === TelegramLinkPurpose.EMPLOYEE && inGroup) {
      return 'That link connects one person, and this is a group. Send it to me in a private chat instead.';
    }

    if (row.purpose !== TelegramLinkPurpose.EMPLOYEE) {
      return this.bindGroup(row, chat, row.purpose);
    }

    /*
     * One chat, one employee.
     *
     * Without this the second person to connect the same Telegram account would take the
     * chat from the first -- the column is unique, so the write would fail anyway, but as a
     * database error rather than as something anybody could act on. Two people sharing a
     * phone is not the case worth supporting; somebody connecting the wrong account is.
     */
    const existing = await this.users.findOne({ where: { telegramChatId: chat.id } });

    if (existing && existing.id !== row.userId) {
      return 'This Telegram account is already connected to another employee. Disconnect it there first.';
    }

    const user = await this.users.findOne({ where: { id: row.userId } });

    if (!user) {
      return 'That account no longer exists.';
    }

    await this.tokens.update({ id: row.id }, { usedAt: new Date() });
    await this.users.update(
      { id: user.id },
      { telegramChatId: chat.id, telegramUsername: chat.username, telegramLinkedAt: new Date() },
    );

    this.logger.log(`Telegram connected for user ${user.id}`);

    return `Connected. ${escapeHtml(user.firstName)}, you will get your shift reminders here. Send /stop to disconnect.`;
  }

  /**
   * Binds this group as the one clock-ins are announced in.
   *
   * The authority is checked here rather than only when the link was minted, because the
   * minting and the redeeming are minutes and one app apart: an administrator could be
   * demoted in between, and the token would still be sitting in somebody's clipboard.
   */
  private async bindGroup(
    row: TelegramLinkTokenEntity,
    chat: RedeemingChat,
    purpose: GroupPurpose,
  ): Promise<string> {
    // With the overrides, because the answer is about this person and not their role: the
    // Telegram switch can be handed to somebody who is not an administrator, and taken from
    // one who was.
    const actor = await this.users.findOne({
      where: { id: row.userId },
      relations: { permissionOverrides: true },
    });

    if (
      !actor ||
      !hasPermission({ permissions: effectivePermissionsFor(actor) }, Permission.CONFIG_TELEGRAM)
    ) {
      return 'Only somebody who manages the Telegram bot can connect a group.';
    }

    /*
     * One chat, one feed.
     *
     * The two are separate so that a leave summary is not lost in a morning of arrivals, and
     * binding the same room to both would undo that silently -- the screens would each show
     * a group connected and be telling the truth. Refused by name, in the chat, where
     * whoever is doing it can act on it.
     */
    const settings = await this.settings.get();
    const attendanceChat = settings.telegramGroupChatId;
    const leaveChat = settings.telegramLeaveGroupChatId;

    if (purpose === TelegramLinkPurpose.GROUP && leaveChat === chat.id) {
      return 'This group already receives the daily leave summary. Use a different group for clock-ins, or disconnect the leave summary first.';
    }

    if (purpose === TelegramLinkPurpose.LEAVE_GROUP && attendanceChat === chat.id) {
      return 'This group already receives clock-ins. Use a different group for the leave summary, or disconnect the clock-in feed first.';
    }

    if (
      purpose === TelegramLinkPurpose.GROUP &&
      settings.telegramAnnouncementGroupChatId === chat.id
    ) {
      return 'This group already receives announcements. Use a different group for clock-ins, or disconnect the announcements first.';
    }

    if (purpose === TelegramLinkPurpose.ANNOUNCEMENT_GROUP) {
      const refusal = this.announcementClash(settings, chat.id);

      if (refusal) {
        return refusal;
      }

      await this.tokens.update({ id: row.id }, { usedAt: new Date() });
      await this.settings.update({
        telegramAnnouncementGroupChatId: chat.id,
        telegramAnnouncementGroupTitle: chat.title,
      });

      this.logger.log(`Telegram announcement group connected: ${chat.title ?? chat.id}`);

      return 'Connected. Announcements, company events and work anniversaries will be posted here.';
    }

    await this.tokens.update({ id: row.id }, { usedAt: new Date() });

    if (purpose === TelegramLinkPurpose.LEAVE_GROUP) {
      await this.settings.update({
        telegramLeaveGroupChatId: chat.id,
        telegramLeaveGroupTitle: chat.title,
      });

      this.logger.log(`Telegram leave group connected: ${chat.title ?? chat.id}`);

      return 'Connected. Each morning, whoever is on leave that day will be posted here. Nothing is sent on a day nobody is away.';
    }

    await this.settings.update({
      telegramGroupChatId: chat.id,
      telegramGroupTitle: chat.title,
    });

    this.logger.log(`Telegram group connected: ${chat.title ?? chat.id}`);

    return 'Connected. Clock-ins and clock-outs will be posted here.';
  }

  /**
   * The polling loop: read what has been said to the bot, act on it, repeat.
   *
   * Runs for the life of the process and is deliberately unkillable by a single failure --
   * a network blip, Telegram returning a 502 -- because the alternative is a bot that
   * silently stops accepting connections until somebody restarts the API. A failed pass
   * waits a few seconds and tries again; a successful one returns immediately, since the
   * long-poll hold has already done the waiting.
   */
  private async poll(): Promise<void> {
    while (this.polling) {
      try {
        if (!(await this.telegram.isConfigured())) {
          /*
           * No bot yet, so there is nothing to listen as.
           *
           * Waiting rather than returning is what lets an administrator add a token from
           * Settings and have it work: the next turn of this loop finds it. Returning would
           * mean the connect exchange stayed dead until somebody restarted the API, which is
           * exactly the dependency moving the token out of the environment was meant to
           * remove.
           */
          await sleep(IDLE_POLL_MS);
          continue;
        }

        const updates = await this.telegram.updates(this.offset);

        for (const update of updates) {
          // Advanced before the message is handled, not after: an update that throws would
          // otherwise be fetched again forever, and the reply that failed is the one thing
          // that must not be retried in a loop.
          this.offset = Math.max(this.offset, update.updateId + 1);

          if (update.chatId) {
            await this.handle(
              {
                id: update.chatId,
                type: update.chatType,
                title: update.chatTitle,
                username: update.username,
              },
              update.text.trim(),
            );
          }
        }
      } catch (error) {
        this.logger.warn(
          `Telegram polling failed; retrying: ${error instanceof Error ? error.message : String(error)}`,
        );
        await sleep(RETRY_POLL_MS);
      }
    }
  }

  /** The bot's whole vocabulary: connect, disconnect, and an explanation of both. */
  private async handle(chat: RedeemingChat, text: string): Promise<void> {
    const inGroup = chat.type === 'group' || chat.type === 'supergroup';

    // Telegram appends `@the_bot` to commands sent in groups, which is how a group with
    // several bots in it addresses one of them. Stripped so the same handling works in both.
    const command = text.replace(/^(\/[a-z_]+)@[A-Za-z0-9_]+/, '$1');

    if (command.startsWith('/start')) {
      const payload = command.slice('/start'.length).trim();

      await this.telegram.send(
        chat.id,
        payload
          ? await this.redeem(payload, chat)
          : inGroup
            ? 'To post clock-ins here, an administrator connects this group from Settings, Reminders in Blinto HRMS.'
            : 'Open Blinto HRMS, go to your profile, and press <b>Connect Telegram</b>. That link brings you back here already connected.',
      );

      return;
    }

    if (command === '/stop' || command === '/unlink') {
      if (inGroup) {
        // In a group, stopping means stopping the feed -- but only if this is the group the
        // feed points at, so a bot sitting in some other chat cannot switch it off.
        const settings = await this.settings.get();

        if (settings.telegramGroupChatId === chat.id) {
          await this.disconnectGroup();
          await this.telegram.send(
            chat.id,
            'Stopped. Clock-ins will not be posted here any more. An administrator can connect this group again from Settings, Reminders.',
          );

          return;
        }

        if (settings.telegramAnnouncementGroupChatId === chat.id) {
          await this.disconnectAnnouncementGroup();
          await this.telegram.send(
            chat.id,
            'Stopped. Announcements will not be posted here any more. An administrator can connect this group again from Settings, Reminders.',
          );

          return;
        }

        await this.telegram.send(chat.id, 'Nothing is being posted to this group.');

        return;
      }

      const user = await this.users.findOne({ where: { telegramChatId: chat.id } });

      if (user) {
        await this.disconnect(user.id);
      }

      await this.telegram.send(
        chat.id,
        'Disconnected. You will not get shift reminders here any more. Connect again from your profile in Blinto HRMS whenever you like.',
      );

      return;
    }

    if (inGroup) {
      // Deliberately silent otherwise. A bot that answers every stray message in a group
      // chat is a bot somebody mutes, and then the clock-in feed goes unread with it.
      return;
    }

    await this.telegram.send(
      chat.id,
      `I only send shift reminders, and I do not read replies. Your attendance lives in Blinto HRMS: ${escapeHtml(this.appUrl)}\n\nSend /stop to disconnect.`,
    );
  }

  /** Clears tokens nobody redeemed. Called by the reminder pass, which already runs. */
  async purgeExpiredTokens(): Promise<void> {
    await this.tokens.delete({ expiresAt: LessThan(new Date(Date.now() - 86_400_000)) });
  }
}
