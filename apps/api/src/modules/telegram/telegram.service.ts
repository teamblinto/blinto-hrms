import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Environment } from '../../config/environment';

/** What Telegram answers when a message is accepted. */
export interface SentMessage {
  ok: true;
  messageId: string;
}

/** Why it was not accepted, and whether that chat is worth trying again. */
export interface FailedMessage {
  ok: false;
  reason: string;
  /**
   * True when Telegram says this chat can never be messaged again -- the person blocked the
   * bot, deleted their account, or the chat is gone.
   *
   * Worth distinguishing from an ordinary failure because the two want opposite handling. A
   * timeout should be left alone and tried again tomorrow; a blocked bot means the stored
   * chat id is dead and every future reminder for that employee would fail the same way,
   * quietly, forever. The caller disconnects the chat instead.
   */
  permanent: boolean;
}

export type SendResult = SentMessage | FailedMessage;

/** One update from the bot's queue, narrowed to the part that matters here. */
export interface TelegramUpdate {
  updateId: number;
  chatId: string;
  /** Telegram's optional @username, for showing somebody which account they connected. */
  username: string | null;
  /** The message text, e.g. `/start abc123`. Empty for anything that is not text. */
  text: string;
}

const API_ROOT = 'https://api.telegram.org';

/**
 * The Telegram Bot API, narrowed to the three things this application needs: find out who
 * the bot is, send a message, and read what people have said to it.
 *
 * Called over `fetch` rather than through a bot framework. The frameworks in this space
 * bring a command router, a session store and a dialogue engine, and none of that applies:
 * the bot has one command, holds no conversation, and the reminders are pushed by a
 * scheduler that already exists. Three endpoints against a documented REST API is the
 * smaller thing to own, and it keeps this file the only place that changes if the channel
 * ever does.
 *
 * Nothing here throws. An unconfigured token, a network failure and a refusal from Telegram
 * are ordinary outcomes for a notification channel, and a reminder that cannot be sent must
 * never become an error on somebody's screen or a crashed scheduler pass.
 */
@Injectable()
export class TelegramService {
  private readonly logger = new Logger(TelegramService.name);
  private readonly token: string | undefined;
  /** Asked of Telegram once and remembered, because the connect link is built from it. */
  private botUsername: string | null = null;

  constructor(config: ConfigService<Environment, true>) {
    this.token = config.get('TELEGRAM_BOT_TOKEN', { infer: true });
  }

  get isConfigured(): boolean {
    return Boolean(this.token);
  }

  /**
   * The bot's @username, fetched on first use and cached.
   *
   * Not an environment variable, deliberately. It is a property of the token rather than a
   * separate decision, and configuring both invites the one failure nothing here could
   * detect: a connect link pointing at a different bot, which opens a chat that answers
   * nothing and leaves the employee certain they have done it correctly.
   */
  async username(): Promise<string | null> {
    if (!this.token || this.botUsername) {
      return this.botUsername;
    }

    const me = await this.call<{ username?: string }>('getMe', {});
    this.botUsername = me?.username ?? null;

    if (!this.botUsername) {
      this.logger.error('Telegram accepted the token but returned no bot username');
    }

    return this.botUsername;
  }

  /**
   * Sends one message, HTML-formatted.
   *
   * HTML rather than Telegram's Markdown because the text is assembled from names and times
   * that are escaped once, by {@link escapeHtml}, instead of against a markdown dialect
   * where an underscore in somebody's name silently starts italics.
   */
  async send(chatId: string, text: string): Promise<SendResult> {
    if (!this.token) {
      return { ok: false, reason: 'TELEGRAM_BOT_TOKEN is not set', permanent: false };
    }

    try {
      const response = await fetch(`${API_ROOT}/bot${this.token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          parse_mode: 'HTML',
          link_preview_options: { is_disabled: true },
        }),
      });

      const payload = (await response.json()) as {
        ok?: boolean;
        description?: string;
        error_code?: number;
        result?: { message_id?: number };
      };

      if (response.ok && payload.ok) {
        return { ok: true, messageId: String(payload.result?.message_id ?? '') };
      }

      const reason = payload.description ?? `HTTP ${String(response.status)}`;

      /*
       * 403 is about the person rather than the request: they blocked the bot, or the chat
       * is gone. "Chat not found" is the same situation reached by another route, usually an
       * id belonging to an account that no longer exists.
       *
       * Both mean the stored chat id is dead, and the caller clears it rather than failing
       * identically every day until somebody happens to read the logs.
       */
      const permanent =
        payload.error_code === 403 || /chat not found|user is deactivated/i.test(reason);

      return { ok: false, reason, permanent };
    } catch (error) {
      // A network failure says nothing about the chat: worth trying again tomorrow.
      return {
        ok: false,
        reason: error instanceof Error ? error.message : String(error),
        permanent: false,
      };
    }
  }

  /**
   * Long-polls for updates, returning whatever has arrived since `offset`.
   *
   * Polling rather than a webhook, and not for simplicity. A webhook is a public endpoint
   * anybody may post to -- its only protection is a secret in the path -- it must be
   * registered against one URL, and it makes local development depend on a tunnel. Polling
   * makes the bot an outbound client of an authenticated API, so a laptop and the production
   * host behave identically and nothing new is exposed to the internet. The cost is one
   * held-open request at a time.
   *
   * `timeoutSeconds` is Telegram's own long-poll hold: the request stays open that long
   * waiting for something to happen, so an idle bot costs one connection rather than a
   * request per second.
   */
  async updates(offset: number, timeoutSeconds = 25): Promise<TelegramUpdate[]> {
    if (!this.token) {
      return [];
    }

    const result = await this.call<
      {
        update_id: number;
        message?: {
          text?: string;
          chat?: { id?: number | string };
          from?: { username?: string };
        };
      }[]
    >('getUpdates', {
      offset,
      timeout: timeoutSeconds,
      // Only what this bot acts on. Telegram then drops the rest rather than queueing
      // updates nobody reads: edited messages, channel posts, reactions.
      allowed_updates: ['message'],
    });

    if (!result) {
      return [];
    }

    return result.map((update) => ({
      updateId: update.update_id,
      // Anything that is not a message in a chat still yields a row, because the update id
      // has to advance the caller's offset. An empty chat id is simply not acted on.
      chatId: update.message?.chat?.id === undefined ? '' : String(update.message.chat.id),
      username: update.message?.from?.username ?? null,
      text: update.message?.text ?? '',
    }));
  }

  /** One POST to a bot method, with every failure reduced to null and logged. */
  private async call<T>(method: string, body: Record<string, unknown>): Promise<T | null> {
    if (!this.token) {
      return null;
    }

    try {
      const response = await fetch(`${API_ROOT}/bot${this.token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = (await response.json()) as { ok?: boolean; description?: string; result?: T };

      if (!response.ok || !payload.ok) {
        this.logger.warn(
          `Telegram ${method} failed: ${payload.description ?? `HTTP ${String(response.status)}`}`,
        );

        return null;
      }

      return payload.result ?? null;
    } catch (error) {
      this.logger.warn(
        `Telegram ${method} failed: ${error instanceof Error ? error.message : String(error)}`,
      );

      return null;
    }
  }
}

/**
 * Escapes the characters Telegram's HTML parser reads as markup.
 *
 * Applied to every value that comes from the database -- a name, a job title, a time -- and
 * never to the surrounding template. An employee called `Ali & Sons <Ltd>` would otherwise
 * make Telegram reject the whole message as malformed HTML, which is how a notification
 * channel stops working for exactly one person and nobody notices.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
