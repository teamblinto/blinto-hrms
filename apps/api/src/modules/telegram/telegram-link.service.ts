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

import type { Environment } from '../../config/environment';
import { TelegramLinkTokenEntity, UserEntity } from '../../database/entities';
import { escapeHtml, TelegramService } from './telegram.service';

/** What the client needs to send somebody to the bot. */
export interface TelegramConnectLink {
  url: string;
  expiresAt: string;
}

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

    await this.tokens.save(this.tokens.create({ userId, token, expiresAt, usedAt: null }));

    return {
      // `?start=` is Telegram's own deep-link parameter: opening this in Telegram shows the
      // bot with a Start button, and pressing it sends `/start <token>` as a message.
      url: `https://t.me/${username}?start=${token}`,
      expiresAt: expiresAt.toISOString(),
    };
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
  async redeem(token: string, chatId: string, username: string | null): Promise<string> {
    const row = await this.tokens.findOne({ where: { token } });

    if (row?.usedAt !== null || row.expiresAt.getTime() < Date.now()) {
      return 'That link has expired or has already been used. Open Blinto HRMS and press Connect Telegram again.';
    }

    /*
     * One chat, one employee.
     *
     * Without this the second person to connect the same Telegram account would take the
     * chat from the first -- the column is unique, so the write would fail anyway, but as a
     * database error rather than as something anybody could act on. Two people sharing a
     * phone is not the case worth supporting; somebody connecting the wrong account is.
     */
    const existing = await this.users.findOne({ where: { telegramChatId: chatId } });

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
      { telegramChatId: chatId, telegramUsername: username, telegramLinkedAt: new Date() },
    );

    this.logger.log(`Telegram connected for user ${user.id}`);

    return `Connected. ${escapeHtml(user.firstName)}, you will get your shift reminders here. Send /stop to disconnect.`;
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
            await this.handle(update.chatId, update.username, update.text.trim());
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
  private async handle(chatId: string, username: string | null, text: string): Promise<void> {
    if (text.startsWith('/start')) {
      const payload = text.slice('/start'.length).trim();

      await this.telegram.send(
        chatId,
        payload
          ? await this.redeem(payload, chatId, username)
          : 'Open Blinto HRMS, go to your profile, and press <b>Connect Telegram</b>. That link brings you back here already connected.',
      );

      return;
    }

    if (text === '/stop' || text === '/unlink') {
      const user = await this.users.findOne({ where: { telegramChatId: chatId } });

      if (user) {
        await this.disconnect(user.id);
      }

      await this.telegram.send(
        chatId,
        'Disconnected. You will not get shift reminders here any more. Connect again from your profile in Blinto HRMS whenever you like.',
      );

      return;
    }

    await this.telegram.send(
      chatId,
      `I only send shift reminders, and I do not read replies. Your attendance lives in Blinto HRMS: ${escapeHtml(this.appUrl)}\n\nSend /stop to disconnect.`,
    );
  }

  /** Clears tokens nobody redeemed. Called by the reminder pass, which already runs. */
  async purgeExpiredTokens(): Promise<void> {
    await this.tokens.delete({ expiresAt: LessThan(new Date(Date.now() - 86_400_000)) });
  }
}
