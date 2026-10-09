import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Environment } from '../../config/environment';
import { OrganizationSettingsService } from '../settings/organization-settings.service';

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
  /**
   * Whether this arrived in a one-to-one chat or in a group.
   *
   * It decides what a `/start` may do: a private chat can connect the person who sent it, a
   * group can be bound as the one clock-ins are posted to.
   *
   * Telegram's own string, not a narrowed union. The documented values are `private`,
   * `group`, `supergroup` and `channel` -- both `group` and `supergroup` are groups, and a
   * fifth kind arriving one day must not be silently read as one of these four, which is
   * what a union with a fallback would do.
   */
  chatType: string;
  /** The group's name, when it is a group. Shown back so a screen can name the chat. */
  chatTitle: string | null;
  /** Telegram's optional @username, for showing somebody which account they connected. */
  username: string | null;
  /** The message text, e.g. `/start abc123`. Empty for anything that is not text. */
  text: string;
  /** Somebody asked to join a group through a join-request link. */
  joinRequest?: TelegramJoinRequest;
  /** Somebody's membership of a group changed: they joined, left, or were removed. */
  memberChange?: TelegramMemberChange;
}

/** A request to join a group, which an administrator -- here, the bot -- must answer. */
export interface TelegramJoinRequest {
  chatId: string;
  /** The Telegram user asking. Also their private chat id with the bot. */
  userId: string;
  /** The link they came through, when Telegram says. Matched against the links the bot sent. */
  inviteLink: string | null;
}

/** A change to one person's membership of a group. */
export interface TelegramMemberChange {
  chatId: string;
  userId: string;
  /** Whether they are in the group after the change. */
  isMember: boolean;
}

/** What Telegram says the bot, or a person, is in one chat. */
export interface TelegramChatMember {
  /** `creator`, `administrator`, `member`, `restricted`, `left` or `kicked`. */
  status: string;
  isMember: boolean;
  /** Administrators only: whether they may invite people. */
  canInviteUsers: boolean;
}

/** An invite link Telegram created, or why it would not. */
export type InviteLinkResult =
  { ok: true; inviteLink: string; expiresAt: Date } | { ok: false; reason: string };

/**
 * Whether a member status counts as being in the chat.
 *
 * `restricted` is the awkward one: a restricted user may or may not still be a member, and
 * Telegram says which with `is_member`.
 */
function isMemberStatus(status: string | undefined, restrictedMember?: boolean): boolean {
  return (
    status === 'creator' ||
    status === 'administrator' ||
    status === 'member' ||
    (status === 'restricted' && restrictedMember === true)
  );
}

interface RawChatMember {
  status?: string;
  is_member?: boolean;
  can_invite_users?: boolean;
  user?: { id?: number | string };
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
  /** The token from the environment, which is the fallback rather than the first answer. */
  private readonly environmentToken: string | undefined;
  /** `undefined` means not yet resolved; `null` means resolved to nothing. */
  private cachedToken: string | null | undefined;
  /** Asked of Telegram once and remembered, because the connect link is built from it. */
  private botUsername: string | null = null;
  /** The bot's own user id, asked once: it is how the bot asks what it may do in a group. */
  private botId: string | null = null;

  constructor(
    private readonly settings: OrganizationSettingsService,
    config: ConfigService<Environment, true>,
  ) {
    this.environmentToken = config.get('TELEGRAM_BOT_TOKEN', { infer: true });
  }

  /**
   * The bot token: the one an administrator saved, or the environment's if they have not.
   *
   * Two sources, in that order, and the order is the point. Settings first, because an
   * administrator adding a bot from a screen should not need shell access to a host and a
   * restart -- which is what the environment alone required, and it put a feature nobody
   * could switch on behind whoever owned the deployment. The environment stays supported
   * because it is how a deployment can arrive already configured, and because a running
   * installation that already uses it must not break.
   *
   * Cached, and the cache is dropped by {@link forget} whenever the row changes, exactly as
   * the settings row's own cache is. A token read on every send would be a query per
   * message.
   */
  private async token(): Promise<string | null> {
    if (this.cachedToken === undefined) {
      const stored = (await this.settings.get()).telegramBotToken?.trim();
      // An empty stored value is a token an administrator removed, which falls through to
      // the environment rather than counting as one -- hence the length check and not `??`.
      this.cachedToken = stored?.length ? stored : (this.environmentToken ?? null);
    }

    return this.cachedToken;
  }

  async isConfigured(): Promise<boolean> {
    return Boolean(await this.token());
  }

  /**
   * Where the token in use came from, so a screen can say whether it may be removed.
   *
   * An administrator can delete one they saved; one that lives in the environment is not
   * theirs to delete from a browser, and a Remove button that silently did nothing would be
   * worse than its absence.
   */
  async tokenSource(): Promise<'settings' | 'environment' | null> {
    const stored = (await this.settings.get()).telegramBotToken?.trim();

    if (stored) {
      return 'settings';
    }

    return this.environmentToken ? 'environment' : null;
  }

  /**
   * Drops the cached token and everything derived from it.
   *
   * Called after an administrator saves or clears one. The username matters as much as the
   * token: it is cached from `getMe`, so a new bot with the old username still remembered
   * would hand out connect links pointing at the previous bot -- a link that opens a chat
   * which answers nothing.
   */
  forget(): void {
    this.cachedToken = undefined;
    this.botUsername = null;
    this.botId = null;
  }

  /**
   * Asks Telegram whether a candidate token is real, and whose bot it is.
   *
   * Called before one is stored, so a typo is refused while the administrator is still
   * looking at the field rather than discovered days later by an employee whose reminders
   * never arrived. It also answers with the username, which is the thing a connect link
   * needs, so verifying and configuring are one round trip rather than two.
   */
  async verify(candidate: string): Promise<string | null> {
    const me = await this.call<{ username?: string }>('getMe', {}, candidate);

    return me?.username ?? null;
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
    if (this.botUsername || !(await this.token())) {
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
    const token = await this.token();

    if (!token) {
      return { ok: false, reason: 'No Telegram bot is configured', permanent: false };
    }

    try {
      const response = await fetch(`${API_ROOT}/bot${token}/sendMessage`, {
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
   * What Telegram knows about a chat the bot can see, or null when it cannot see it.
   *
   * Used to check a chat id typed into Settings before it is stored. A group the bot is not a
   * member of answers "chat not found", exactly like a mistyped id, and both are reported the
   * same way: store it anyway and every post would fail quietly. The id Telegram answers with
   * is the one kept, so `@public_channel` is stored as the number it resolves to.
   */
  async chat(chatId: string): Promise<{ id: string; type: string; title: string | null } | null> {
    const chat = await this.call<{ id?: number | string; type?: string; title?: string }>(
      'getChat',
      { chat_id: chatId },
    );

    if (chat?.id === undefined || !chat.type) {
      return null;
    }

    return { id: String(chat.id), type: chat.type, title: chat.title ?? null };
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
    if (!(await this.token())) {
      return [];
    }

    const result = await this.call<
      {
        update_id: number;
        message?: {
          text?: string;
          chat?: { id?: number | string; type?: string; title?: string };
          from?: { username?: string };
        };
        chat_join_request?: RawJoinRequest;
        chat_member?: RawMemberUpdate;
      }[]
    >('getUpdates', {
      offset,
      timeout: timeoutSeconds,
      // Only what this bot acts on. Telegram then drops the rest rather than queueing
      // updates nobody reads: edited messages, channel posts, reactions. The two membership
      // kinds are for the team group -- join requests to approve, and joins and departures
      // to keep its list honest -- and `chat_member` is only ever sent when asked for here.
      allowed_updates: ['message', 'chat_join_request', 'chat_member'],
    });

    if (!result) {
      return [];
    }

    return result.map((update) => ({
      updateId: update.update_id,
      // Anything that is not a message in a chat still yields a row, because the update id
      // has to advance the caller's offset. An empty chat id is simply not acted on.
      chatId: update.message?.chat?.id === undefined ? '' : String(update.message.chat.id),
      chatType: update.message?.chat?.type ?? 'private',
      chatTitle: update.message?.chat?.title ?? null,
      username: update.message?.from?.username ?? null,
      text: update.message?.text ?? '',
      joinRequest: toJoinRequest(update.chat_join_request),
      memberChange: toMemberChange(update.chat_member),
    }));
  }

  /**
   * The bot's own Telegram user id, fetched on first use and cached with the username.
   *
   * Needed to ask what the bot may do in a group: `getChatMember` takes a user id, and the
   * bot is a user like any other there.
   */
  async botUserId(): Promise<string | null> {
    if (this.botId || !(await this.token())) {
      return this.botId;
    }

    const me = await this.call<{ id?: number | string; username?: string }>('getMe', {});
    this.botId = me?.id === undefined ? null : String(me.id);
    this.botUsername ??= me?.username ?? null;

    return this.botId;
  }

  /**
   * Somebody's standing in a chat, or null when Telegram would not say.
   *
   * Null covers a chat the bot is not in and a network failure alike. Callers treat it as
   * "unknown", never as "not a member": refusing somebody because Telegram was slow would
   * be worse than asking again.
   */
  async chatMember(chatId: string, userId: string): Promise<TelegramChatMember | null> {
    const member = await this.call<RawChatMember>('getChatMember', {
      chat_id: chatId,
      user_id: userId,
    });

    if (!member?.status) {
      return null;
    }

    return {
      status: member.status,
      isMember: isMemberStatus(member.status, member.is_member),
      canInviteUsers:
        member.status === 'creator' ||
        (member.status === 'administrator' && member.can_invite_users === true),
    };
  }

  /**
   * Creates a personal join-request link into a group.
   *
   * A join *request*, not a direct join: Telegram cannot tie a link to one person, so the
   * link only asks, and the bot approves the request when it comes from the right account.
   * Telegram refuses `member_limit` together with join requests, which is fine -- the
   * approval is the limit.
   *
   * Reports Telegram's reason on failure, because the usual one -- the bot is not an
   * administrator there -- is something a person can fix, and they need to be told so.
   */
  async createInviteLink(chatId: string, name: string, expiresAt: Date): Promise<InviteLinkResult> {
    const { description, result } = await this.request<{ invite_link?: string }>(
      'createChatInviteLink',
      {
        chat_id: chatId,
        // Telegram's limit. Shown in the group's own list of links, which is how an
        // administrator can tell whose link is whose.
        name: name.slice(0, 32),
        expire_date: Math.floor(expiresAt.getTime() / 1000),
        creates_join_request: true,
      },
    );

    if (!result?.invite_link) {
      return { ok: false, reason: description ?? 'Telegram did not create the link' };
    }

    return { ok: true, inviteLink: result.invite_link, expiresAt };
  }

  /** Withdraws a link so it can no longer be used. False when Telegram refused. */
  async revokeInviteLink(chatId: string, inviteLink: string): Promise<boolean> {
    const result = await this.call<unknown>('revokeChatInviteLink', {
      chat_id: chatId,
      invite_link: inviteLink,
    });

    return result !== null;
  }

  /**
   * Lets somebody into a group they asked to join.
   *
   * Telegram answers `HIDE_REQUESTER_MISSING` when the request has already been answered --
   * by an administrator by hand, or by this bot on an earlier pass -- and
   * `USER_ALREADY_PARTICIPANT` when they are in already. Both are success here.
   */
  async approveJoinRequest(chatId: string, userId: string): Promise<boolean> {
    const { description, result } = await this.request<boolean>('approveChatJoinRequest', {
      chat_id: chatId,
      user_id: userId,
    });

    return (
      result === true || /HIDE_REQUESTER_MISSING|USER_ALREADY_PARTICIPANT/i.test(description ?? '')
    );
  }

  async declineJoinRequest(chatId: string, userId: string): Promise<boolean> {
    const { description, result } = await this.request<boolean>('declineChatJoinRequest', {
      chat_id: chatId,
      user_id: userId,
    });

    return result === true || /HIDE_REQUESTER_MISSING/i.test(description ?? '');
  }

  /**
   * One POST to a bot method, with every failure reduced to null and logged.
   *
   * `candidate` is for {@link verify}, which has to call `getMe` with a token that is not
   * the configured one -- and must not become the configured one if it turns out to be
   * wrong.
   */
  private async call<T>(
    method: string,
    body: Record<string, unknown>,
    candidate?: string,
  ): Promise<T | null> {
    return (await this.request<T>(method, body, candidate)).result;
  }

  /**
   * {@link call}, keeping Telegram's reason for a refusal.
   *
   * The reason is Telegram's own sentence ("not enough rights to manage chat invite links"),
   * never anything built from the URL, so it is safe to show: the token appears only in the
   * path, and nothing returned here repeats the path.
   */
  private async request<T>(
    method: string,
    body: Record<string, unknown>,
    candidate?: string,
  ): Promise<{ result: T | null; description: string | null }> {
    const token = candidate ?? (await this.token());

    if (!token) {
      return { result: null, description: 'No Telegram bot is configured' };
    }

    try {
      const response = await fetch(`${API_ROOT}/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = (await response.json()) as { ok?: boolean; description?: string; result?: T };

      if (!response.ok || !payload.ok) {
        const description = payload.description ?? `HTTP ${String(response.status)}`;
        this.logger.warn(`Telegram ${method} failed: ${description}`);

        return { result: null, description };
      }

      return { result: payload.result ?? null, description: null };
    } catch (error) {
      // A network error's message can carry the request URL, and the URL carries the token.
      // Logged for the operator; only a generic sentence goes back to a caller.
      this.logger.warn(
        `Telegram ${method} failed: ${error instanceof Error ? error.message : String(error)}`,
      );

      return { result: null, description: 'Could not reach Telegram' };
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

interface RawJoinRequest {
  chat?: { id?: number | string };
  from?: { id?: number | string };
  invite_link?: { invite_link?: string };
}

interface RawMemberUpdate {
  chat?: { id?: number | string };
  new_chat_member?: RawChatMember;
}

function toJoinRequest(raw: RawJoinRequest | undefined): TelegramJoinRequest | undefined {
  if (raw?.chat?.id === undefined || raw.from?.id === undefined) {
    return undefined;
  }

  return {
    chatId: String(raw.chat.id),
    userId: String(raw.from.id),
    inviteLink: raw.invite_link?.invite_link ?? null,
  };
}

function toMemberChange(raw: RawMemberUpdate | undefined): TelegramMemberChange | undefined {
  const member = raw?.new_chat_member;

  if (raw?.chat?.id === undefined || member?.user?.id === undefined) {
    return undefined;
  }

  return {
    chatId: String(raw.chat.id),
    userId: String(member.user.id),
    isMember: isMemberStatus(member.status, member.is_member),
  };
}
