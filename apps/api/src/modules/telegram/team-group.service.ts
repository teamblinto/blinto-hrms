import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DEFAULT_DIRECT_WELCOME,
  DEFAULT_GROUP_WELCOME,
  type TeamGroupBulkInviteResult,
  type TeamGroupHealth,
  type TeamGroupStatus,
  type WelcomeValues,
  welcomeLines,
  welcomeRole,
} from '@repo/types';
import { In, IsNull, LessThan, Not, QueryFailedError, type Repository } from 'typeorm';

import { OnboardingEntity, TelegramTeamInviteEntity, UserEntity } from '../../database/entities';
import { TeamInviteStatus, UserStatus } from '../../database/enums';
import { AuditAction, AuditService } from '../audit/audit.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import {
  escapeHtml,
  type TelegramJoinRequest,
  type TelegramMemberChange,
  TelegramService,
} from './telegram.service';

/** How long a personal invite stays usable. A day: long enough to see it, short enough to matter. */
const INVITE_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * How soon a second request reuses the live link rather than minting another.
 *
 * Somebody tapping "Send me a new link" three times, or HR pressing resend twice, gets the
 * same link -- not three, two of them revoked a second after they were sent.
 */
const REUSE_WINDOW_MS = 60 * 1000;

/** A gap between invites when inviting everybody, under Telegram's rate limits. */
const BULK_GAP_MS = 150;

/** PostgreSQL's unique-violation code: two requests raced to create the one live invite. */
const UNIQUE_VIOLATION = '23505';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof QueryFailedError &&
    (error as QueryFailedError & { driverError?: { code?: string } }).driverError?.code ===
      UNIQUE_VIOLATION
  );
}

/** How somebody came into the group: for the first time, or back after leaving it. */
type Arrival = 'FIRST' | 'RETURNED';

/**
 * Which greeting somebody gets: a new joiner is introduced, an established employee joining
 * is said hello to, and somebody coming back is welcomed back.
 */
export type WelcomeKind = 'NEW_JOINER' | 'MEMBER' | 'RETURNED';

/** What the welcome messages say about the person. */
export interface WelcomePerson {
  telegramUserId: string;
  firstName: string;
  fullName: string;
  designation: string | null;
  department: string | null;
  managerName: string | null;
}

export const TeamGroupErrorCode = {
  NOT_CONFIGURED: 'TELEGRAM_TEAM_GROUP_NOT_CONFIGURED',
  BOT_NOT_CONFIGURED: 'TELEGRAM_NOT_CONFIGURED',
  NOT_CONNECTED: 'TELEGRAM_NOT_CONNECTED',
  NOT_ACTIVE: 'EMPLOYEE_NOT_ACTIVE',
  NOT_READY: 'TELEGRAM_TEAM_GROUP_NOT_READY',
} as const;

/**
 * Inviting employees into the team's Telegram group, and keeping track of who is in it.
 *
 * Telegram does not let a bot add anybody to a group, and it cannot tie an invite link to a
 * person. So each employee gets a personal *join-request* link, sent by the bot in their
 * private chat; tapping it asks to join; and the bot approves the request only when it comes
 * from the Telegram account that employee connected. A forwarded link is declined.
 *
 * Everything here is safe to call before the bot has the rights it needs. Until it is an
 * administrator of the group with permission to invite users, creating a link fails with a
 * sentence saying so, the settings screen shows the same sentence, and nobody is sent
 * anything broken.
 */
@Injectable()
export class TeamGroupService {
  private readonly logger = new Logger(TeamGroupService.name);

  constructor(
    @InjectRepository(TelegramTeamInviteEntity)
    private readonly invites: Repository<TelegramTeamInviteEntity>,
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    @InjectRepository(OnboardingEntity)
    private readonly onboardings: Repository<OnboardingEntity>,
    private readonly telegram: TelegramService,
    private readonly settings: OrganizationSettingsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Where one employee stands with the team group.
   *
   * `forSelf` decides whether the live link itself is included. It is the employee's to use,
   * so only they are shown it; HR sees that one was sent and when it runs out.
   */
  async status(userId: string, forSelf: boolean): Promise<TeamGroupStatus> {
    const settings = await this.settings.get();
    const chatId = settings.telegramTeamGroupChatId;
    const base: TeamGroupStatus = {
      state: 'NOT_CONFIGURED',
      groupTitle: settings.telegramTeamGroupTitle,
      inviteLink: null,
      inviteExpiresAt: null,
      joinedAt: null,
    };

    if (!chatId) {
      return base;
    }

    const latest = await this.latest(userId, chatId);

    // In the group whatever else is true: somebody who joined and later disconnected their
    // reminders is still a member.
    if (latest?.status === TeamInviteStatus.JOINED) {
      return { ...base, state: 'JOINED', joinedAt: latest.joinedAt?.toISOString() ?? null };
    }

    const user = await this.users.findOne({ where: { id: userId } });

    if (!user?.telegramChatId) {
      return { ...base, state: 'NOT_CONNECTED' };
    }

    if (latest && this.isLive(latest)) {
      return {
        ...base,
        state: 'LINK_SENT',
        inviteLink: forSelf ? latest.inviteLink : null,
        inviteExpiresAt: latest.expiresAt?.toISOString() ?? null,
      };
    }

    return { ...base, state: latest?.status === TeamInviteStatus.LEFT ? 'LEFT' : 'NOT_INVITED' };
  }

  /**
   * Sends one employee a personal link into the team group.
   *
   * Checks first whether they are already in it, in which case that is recorded and nothing
   * is sent. A live link from the last minute is reused rather than replaced. Anything else
   * replaces the live link: the old one is revoked so only one ever works.
   *
   * `actorUserId` is whoever asked -- the employee, HR, or null for the bot itself as the
   * person connects -- and is what the audit entry names.
   */
  async invite(userId: string, actorUserId: string | null): Promise<TeamGroupStatus> {
    const settings = await this.settings.get();
    const chatId = settings.telegramTeamGroupChatId;
    const title = settings.telegramTeamGroupTitle ?? 'the team group';

    if (!chatId) {
      throw new BadRequestException({
        code: TeamGroupErrorCode.NOT_CONFIGURED,
        message: 'No team group is set up yet. An administrator chooses one in Settings.',
      });
    }

    if (!(await this.telegram.isConfigured())) {
      throw new BadRequestException({
        code: TeamGroupErrorCode.BOT_NOT_CONFIGURED,
        message: 'Telegram is not set up on this server yet.',
      });
    }

    const user = await this.users.findOne({ where: { id: userId } });

    if (!user) {
      throw new NotFoundException('That employee does not exist.');
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw new BadRequestException({
        code: TeamGroupErrorCode.NOT_ACTIVE,
        message: 'Only an active employee can be invited into the team group.',
      });
    }

    if (!user.telegramChatId) {
      throw new BadRequestException({
        code: TeamGroupErrorCode.NOT_CONNECTED,
        message:
          'They have not connected Telegram yet. Once they do, the bot sends them the link by itself.',
      });
    }

    // Already in? Then there is nothing to send, only something to record.
    const member = await this.telegram.chatMember(chatId, user.telegramChatId);

    if (member?.isMember) {
      await this.recordJoined(user.id, chatId, user.telegramChatId);

      return this.status(user.id, actorUserId === user.id);
    }

    const live = await this.invites.findOne({
      where: { userId: user.id, chatId, status: TeamInviteStatus.SENT },
    });

    if (live && this.isLive(live) && Date.now() - live.createdAt.getTime() < REUSE_WINDOW_MS) {
      return this.status(user.id, actorUserId === user.id);
    }

    const created = await this.telegram.createInviteLink(
      chatId,
      `${user.firstName} ${user.lastName}`.trim() || 'New member',
      new Date(Date.now() + INVITE_TTL_MS),
    );

    if (!created.ok) {
      this.logger.warn(`Could not create a team group link for user ${user.id}: ${created.reason}`);

      throw new BadRequestException({
        code: TeamGroupErrorCode.NOT_READY,
        message: `The bot could not create an invite link for ${title}. It needs to be an administrator there with permission to invite users. Telegram said: ${created.reason}`,
      });
    }

    let replaced: TelegramTeamInviteEntity | null;

    try {
      replaced = await this.invites.manager.transaction(async (manager) => {
        const repository = manager.getRepository(TelegramTeamInviteEntity);
        const previous = await repository.findOne({
          where: { userId: user.id, chatId, status: TeamInviteStatus.SENT },
        });

        if (previous) {
          await repository.update({ id: previous.id }, { status: TeamInviteStatus.REVOKED });
        }

        await repository.save(
          repository.create({
            userId: user.id,
            chatId,
            inviteLink: created.inviteLink,
            status: TeamInviteStatus.SENT,
            expiresAt: created.expiresAt,
            joinedAt: null,
            requesterTelegramId: null,
            createdById: actorUserId,
          }),
        );

        return previous;
      });
    } catch (error) {
      // Two requests for the same person at once: the other one won, and its link is the
      // live one. Ours is withdrawn so it can never be used.
      if (isUniqueViolation(error)) {
        await this.telegram.revokeInviteLink(chatId, created.inviteLink);

        return this.status(user.id, actorUserId === user.id);
      }

      throw error;
    }

    if (replaced?.inviteLink) {
      await this.telegram.revokeInviteLink(chatId, replaced.inviteLink);
    }

    const sent = await this.telegram.send(
      user.telegramChatId,
      inviteText(user.firstName, settings.organizationName, title, created.inviteLink),
    );

    if (!sent.ok) {
      // Not fatal: the link is on their profile page too. Logged, because an employee who
      // blocked the bot will never see a link sent this way.
      this.logger.warn(`Team group link for user ${user.id} was not delivered: ${sent.reason}`);
    }

    await this.audit.record({
      actorUserId,
      action: AuditAction.TELEGRAM_TEAM_INVITE_SENT,
      entityType: 'user',
      entityId: user.id,
      // Never the link: it is the person's key into the group.
      newValues: { group: title, delivered: sent.ok },
    });

    return this.status(user.id, actorUserId === user.id);
  }

  /**
   * Offers the team group to somebody who has just connected Telegram.
   *
   * Never throws and never sends twice: a person already in the group, or with a link still
   * waiting, is left alone, and a bot without the rights it needs is a log line rather than
   * a broken connect.
   */
  async offerAfterConnect(telegramUserId: string): Promise<void> {
    try {
      const settings = await this.settings.get();

      if (!settings.telegramTeamGroupChatId) {
        return;
      }

      const user = await this.users.findOne({ where: { telegramChatId: telegramUserId } });

      if (user?.status !== UserStatus.ACTIVE) {
        return;
      }

      const current = await this.status(user.id, false);

      if (current.state === 'JOINED' || current.state === 'LINK_SENT') {
        return;
      }

      await this.invite(user.id, null);
    } catch (error) {
      this.logger.warn(
        `Did not offer the team group after connecting: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * Answers a request to join the team group.
   *
   * Approved only when it comes from the Telegram account of the employee the link was sent
   * to, and that employee is still active. A request through somebody else's link is
   * declined. A request through a link this bot did not send is left alone -- it belongs to
   * a human administrator, and answering it here would overrule them.
   */
  async handleJoinRequest(request: TelegramJoinRequest): Promise<void> {
    const settings = await this.settings.get();
    const chatId = settings.telegramTeamGroupChatId;

    if (!chatId || request.chatId !== chatId) {
      return;
    }

    let invite = request.inviteLink
      ? await this.invites.findOne({ where: { chatId, inviteLink: request.inviteLink } })
      : null;

    if (!invite) {
      // Not through a link of ours. Still let in somebody we invited who found another way
      // to ask -- the public group link, a link from an administrator -- as long as it is
      // the very account we sent their link to.
      const user = await this.users.findOne({ where: { telegramChatId: request.userId } });
      invite = user
        ? await this.invites.findOne({
            where: { userId: user.id, chatId, status: TeamInviteStatus.SENT },
          })
        : null;

      if (!invite || !this.isLive(invite)) {
        return;
      }
    }

    const user = await this.users.findOne({ where: { id: invite.userId } });
    const isTheirs =
      user?.status === UserStatus.ACTIVE &&
      user.telegramChatId === request.userId &&
      (invite.status === TeamInviteStatus.JOINED ||
        (invite.status === TeamInviteStatus.SENT && this.isLive(invite)));

    if (!isTheirs) {
      await this.telegram.declineJoinRequest(chatId, request.userId);
      this.logger.warn(
        `Declined a team group request from Telegram user ${request.userId} through a link sent to user ${invite.userId}`,
      );

      return;
    }

    if (!(await this.telegram.approveJoinRequest(chatId, request.userId))) {
      // Left pending in Telegram, where an administrator can approve it by hand.
      this.logger.warn(`Could not approve the team group request for user ${invite.userId}`);

      return;
    }

    const arrival = await this.recordJoined(invite.userId, chatId, request.userId);

    if (arrival) {
      await this.welcome(invite.userId, chatId, request.userId, arrival);
    }
  }

  /** Keeps the record in step when somebody joins or leaves the team group by any route. */
  async handleMemberChange(change: TelegramMemberChange): Promise<void> {
    const settings = await this.settings.get();
    const chatId = settings.telegramTeamGroupChatId;

    if (!chatId || change.chatId !== chatId) {
      return;
    }

    const user = await this.users.findOne({ where: { telegramChatId: change.userId } });

    if (!user) {
      return;
    }

    if (change.isMember) {
      // Telegram reports an approved request here as well; whichever arrives first records
      // the arrival and welcomes them, and the other finds it already done.
      const arrival = await this.recordJoined(user.id, chatId, change.userId);

      if (arrival) {
        await this.welcome(user.id, chatId, change.userId, arrival);
      }

      return;
    }

    const latest = await this.latest(user.id, chatId);

    if (latest?.status === TeamInviteStatus.JOINED) {
      await this.invites.update({ id: latest.id }, { status: TeamInviteStatus.LEFT });
    }
  }

  /** {@link sweep}, on a schedule of its own, never letting a failure escape the scheduler. */
  @Cron(CronExpression.EVERY_10_MINUTES)
  async sweepOnSchedule(): Promise<void> {
    try {
      await this.sweep();
    } catch (error) {
      this.logger.warn(
        `Team group sweep failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * Tidies invites nobody will use.
   *
   * Expired links are marked so. Live links belonging to somebody who has since been
   * disabled, removed or disconnected are withdrawn at Telegram as well, so a link sitting in
   * an old chat cannot let them back in.
   */
  async sweep(): Promise<void> {
    await this.invites.update(
      { status: TeamInviteStatus.SENT, expiresAt: LessThan(new Date()) },
      { status: TeamInviteStatus.EXPIRED },
    );

    const live = await this.invites.find({
      where: { status: TeamInviteStatus.SENT },
      relations: { user: true },
      withDeleted: true,
    });

    for (const invite of live) {
      const user = invite.user;
      const stillWanted =
        user && !user.deletedAt && user.status === UserStatus.ACTIVE && user.telegramChatId;

      if (!stillWanted) {
        await this.revoke(invite);
      }
    }
  }

  /** Withdraws somebody's live links. Called when they disconnect Telegram. */
  async revokePending(userId: string): Promise<void> {
    const live = await this.invites.find({ where: { userId, status: TeamInviteStatus.SENT } });

    for (const invite of live) {
      await this.revoke(invite);
    }
  }

  /**
   * The team group changed, or was removed: links into any other chat are withdrawn.
   *
   * Withdrawn in the record only. The bot may no longer be an administrator of the old
   * group, and Telegram refusing to revoke there changes nothing -- the old group is not the
   * one anybody is being invited to any more.
   */
  async groupChanged(chatId: string | null): Promise<void> {
    await this.invites.update(
      chatId
        ? { status: TeamInviteStatus.SENT, chatId: Not(chatId) }
        : { status: TeamInviteStatus.SENT },
      { status: TeamInviteStatus.REVOKED },
    );
  }

  /** Whether the bot can actually invite people into the team group, asked of Telegram. */
  async health(): Promise<TeamGroupHealth> {
    const settings = await this.settings.get();
    const chatId = settings.telegramTeamGroupChatId;
    const title = settings.telegramTeamGroupTitle;
    const botConfigured = await this.telegram.isConfigured();
    const result: TeamGroupHealth = {
      botConfigured,
      groupTitle: title,
      botIsMember: false,
      botIsAdmin: false,
      canInviteUsers: false,
      ready: false,
      problem: null,
    };

    if (!botConfigured) {
      return { ...result, problem: 'Add a Telegram bot first.' };
    }

    if (!chatId) {
      return { ...result, problem: 'Choose the team group first.' };
    }

    const botId = await this.telegram.botUserId();
    const bot = botId ? await this.telegram.chatMember(chatId, botId) : null;

    if (!bot?.isMember) {
      return {
        ...result,
        problem: `The bot is not in ${title ?? 'the group'}, or Telegram could not be reached. Add the bot to the group, then check again.`,
      };
    }

    const botIsAdmin = bot.status === 'administrator' || bot.status === 'creator';

    if (!botIsAdmin || !bot.canInviteUsers) {
      return {
        ...result,
        botIsMember: true,
        botIsAdmin,
        canInviteUsers: bot.canInviteUsers,
        problem: botIsAdmin
          ? 'The bot is an administrator but may not invite users. Turn on “Invite users via link” for it in the group’s administrator settings.'
          : 'Make the bot an administrator of the group, with “Invite users via link” turned on.',
      };
    }

    return { ...result, botIsMember: true, botIsAdmin, canInviteUsers: true, ready: true };
  }

  /**
   * Invites every active, connected employee who is not in the group and has no live link.
   *
   * For the moment the bot is first made an administrator: everybody who connected before
   * then never got a link. Refused outright while the bot cannot invite, rather than failing
   * once per employee.
   */
  async inviteEveryone(actorUserId: string): Promise<TeamGroupBulkInviteResult> {
    const health = await this.health();

    if (!health.ready) {
      throw new BadRequestException({
        code: TeamGroupErrorCode.NOT_READY,
        message: health.problem ?? 'The team group is not ready.',
      });
    }

    const candidates = await this.users.find({
      where: { status: UserStatus.ACTIVE, telegramChatId: Not(IsNull()) },
      order: { firstName: 'ASC' },
    });
    const result: TeamGroupBulkInviteResult = { invited: 0, alreadyMembers: 0, failed: 0 };

    for (const user of candidates) {
      const before = await this.status(user.id, false);

      if (before.state === 'JOINED') {
        result.alreadyMembers += 1;
        continue;
      }

      if (before.state === 'LINK_SENT') {
        continue;
      }

      try {
        const after = await this.invite(user.id, actorUserId);

        if (after.state === 'JOINED') {
          result.alreadyMembers += 1;
        } else {
          result.invited += 1;
        }
      } catch (error) {
        result.failed += 1;
        this.logger.warn(
          `Could not invite user ${user.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }

      await sleep(BULK_GAP_MS);
    }

    return result;
  }

  /** Who of these people is in the team group, for a list that shows it beside each name. */
  async joinedAmong(userIds: string[]): Promise<Set<string>> {
    const chatId = (await this.settings.get()).telegramTeamGroupChatId;

    if (!chatId || userIds.length === 0) {
      return new Set();
    }

    const rows = await this.invites.find({
      where: { chatId, userId: In(userIds), status: TeamInviteStatus.JOINED },
      select: { userId: true },
    });

    return new Set(rows.map((row) => row.userId));
  }

  /**
   * Records that somebody is in the group.
   *
   * Their live link becomes the joined row when there is one -- that is the link that got
   * them in -- and is revoked at Telegram, its job done. Somebody found there already gets a
   * row of their own with no link. Saying it twice changes nothing.
   *
   * Returns how they arrived -- for the first time, or back after leaving -- or null when
   * they were already recorded as in, so each arrival is welcomed exactly once.
   */
  private async recordJoined(
    userId: string,
    chatId: string,
    telegramUserId: string,
  ): Promise<Arrival | null> {
    const latest = await this.latest(userId, chatId);

    if (latest?.status === TeamInviteStatus.JOINED) {
      return null;
    }

    const arrival: Arrival = latest?.status === TeamInviteStatus.LEFT ? 'RETURNED' : 'FIRST';

    const live = await this.invites.findOne({
      where: { userId, chatId, status: TeamInviteStatus.SENT },
    });

    if (live) {
      await this.invites.update(
        { id: live.id },
        {
          status: TeamInviteStatus.JOINED,
          joinedAt: new Date(),
          requesterTelegramId: telegramUserId,
        },
      );

      if (live.inviteLink) {
        await this.telegram.revokeInviteLink(chatId, live.inviteLink);
      }

      return arrival;
    }

    await this.invites.save(
      this.invites.create({
        userId,
        chatId,
        inviteLink: null,
        status: TeamInviteStatus.JOINED,
        expiresAt: null,
        joinedAt: new Date(),
        requesterTelegramId: telegramUserId,
        createdById: null,
      }),
    );

    return arrival;
  }

  /**
   * Greets somebody the moment they are in: a note in their own chat, and a hello in the
   * group so the team can say hello back.
   *
   * A new joiner -- onboarding still under way -- is introduced to the team properly, with
   * what they do and who they work with. Anybody else who joins (an established employee
   * catching up, somebody coming back) gets a lighter hello, because "please welcome our
   * newest teammate" about somebody who has sat there for three years reads as a mistake.
   *
   * Never throws: a greeting that fails to send must not undo a join that worked.
   */
  private async welcome(
    userId: string,
    chatId: string,
    telegramUserId: string,
    arrival: Arrival,
  ): Promise<void> {
    try {
      const [settings, user, onboarding] = await Promise.all([
        this.settings.get(),
        this.users.findOne({
          where: { id: userId },
          relations: { designation: true, department: true, manager: true },
        }),
        this.onboardings.findOne({ where: { userId } }),
      ]);

      if (!user) {
        return;
      }

      const person: WelcomePerson = {
        telegramUserId,
        firstName: user.firstName,
        fullName: `${user.firstName} ${user.lastName}`.trim() || user.firstName,
        designation: user.designation?.name ?? null,
        department: user.department?.name ?? null,
        managerName:
          user.manager && user.manager.id !== user.id
            ? `${user.manager.firstName} ${user.manager.lastName}`.trim()
            : null,
      };
      const kind: WelcomeKind =
        arrival === 'RETURNED'
          ? 'RETURNED'
          : onboarding && !onboarding.completedAt
            ? 'NEW_JOINER'
            : 'MEMBER';
      const groupTitle = settings.telegramTeamGroupTitle ?? 'the team group';
      // A new joiner is welcomed in the words an administrator chose; the lighter hellos
      // for everybody else are not editable.
      const newJoiner = kind === 'NEW_JOINER';

      const direct = await this.telegram.send(
        telegramUserId,
        newJoiner
          ? renderWelcome(
              settings.telegramTeamGroupDirectWelcomeTemplate ?? DEFAULT_DIRECT_WELCOME,
              person,
              settings.organizationName,
              groupTitle,
            )
          : joinedText(person, settings.organizationName, groupTitle, kind),
      );
      const group = await this.telegram.send(
        chatId,
        newJoiner
          ? renderWelcome(
              settings.telegramTeamGroupWelcomeTemplate ?? DEFAULT_GROUP_WELCOME,
              person,
              settings.organizationName,
              groupTitle,
            )
          : groupWelcomeText(person, settings.organizationName, kind),
      );
      const failures = [direct, group].flatMap((result) => (result.ok ? [] : [result.reason]));

      if (failures.length > 0) {
        this.logger.warn(
          `Team group welcome for user ${userId} was not fully delivered: ${failures.join('; ')}`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `Could not welcome user ${userId} to the team group: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async revoke(invite: TelegramTeamInviteEntity): Promise<void> {
    await this.invites.update(
      { id: invite.id, status: TeamInviteStatus.SENT },
      { status: TeamInviteStatus.REVOKED },
    );

    if (invite.inviteLink) {
      await this.telegram.revokeInviteLink(invite.chatId, invite.inviteLink);
    }
  }

  private latest(userId: string, chatId: string): Promise<TelegramTeamInviteEntity | null> {
    return this.invites.findOne({
      where: { userId, chatId },
      order: { createdAt: 'DESC' },
    });
  }

  private isLive(invite: TelegramTeamInviteEntity): boolean {
    return (
      invite.status === TeamInviteStatus.SENT &&
      invite.expiresAt !== null &&
      invite.expiresAt.getTime() > Date.now()
    );
  }
}

/**
 * The message carrying somebody's link.
 *
 * Says what will happen when they tap it -- Telegram shows "Request to join", which reads
 * like something that waits on a person -- so nobody sits waiting for an approval the bot
 * gives in a second.
 */
export function inviteText(
  firstName: string,
  organizationName: string,
  groupTitle: string,
  link: string,
): string {
  return [
    `🎉 <b>Welcome to ${escapeHtml(organizationName)}, ${escapeHtml(firstName)}!</b>`,
    '',
    `We are so glad you are here. Your team is waiting for you in <b>${escapeHtml(groupTitle)}</b>, so come and say hello 👋`,
    '',
    `👉 ${escapeHtml(link)}`,
    '',
    'Tap the link and send the join request: I let you in straight away. The link is yours alone and works for 24 hours; send /join any time for a fresh one.',
  ].join('\n');
}

/** A mention that opens the person's profile, and notifies them, without needing a username. */
function mention(person: WelcomePerson): string {
  return `<a href="tg://user?id=${escapeHtml(person.telegramUserId)}">${escapeHtml(person.fullName)}</a>`;
}

/**
 * A welcome message as an administrator wrote it, filled in for one person, in Telegram's
 * HTML.
 *
 * Everything is escaped -- the template and every value -- so neither an administrator's
 * `<` nor an employee's name can break the message. `{name}` becomes a mention, so the new
 * joiner is notified and the team can tap through to them.
 */
export function renderWelcome(
  template: string,
  person: WelcomePerson,
  organizationName: string,
  groupTitle: string,
): string {
  const values: WelcomeValues = {
    name: person.fullName,
    firstName: person.firstName,
    company: organizationName,
    role: welcomeRole(person.designation, person.department),
    designation: person.designation,
    department: person.department,
    manager: person.managerName,
    group: groupTitle,
  };

  return welcomeLines(template, values)
    .map((line) => {
      // Neighbouring bold runs -- "*Hi {firstName}!*" is three -- become one <b>.
      const runs: { bold: boolean; html: string }[] = [];

      for (const segment of line) {
        const html =
          segment.kind === 'text'
            ? escapeHtml(segment.text)
            : segment.field === 'name'
              ? mention(person)
              : escapeHtml(values[segment.field] ?? '');
        const previous = runs.at(-1);

        if (previous?.bold === segment.bold) {
          previous.html += html;
        } else {
          runs.push({ bold: segment.bold, html });
        }
      }

      return runs.map((run) => (run.bold ? `<b>${run.html}</b>` : run.html)).join('');
    })
    .join('\n');
}

/** The note in the person's own chat once the bot has let them into the group. */
export function joinedText(
  person: WelcomePerson,
  organizationName: string,
  groupTitle: string,
  kind: WelcomeKind,
): string {
  const name = escapeHtml(person.firstName);
  const group = `<b>${escapeHtml(groupTitle)}</b>`;

  if (kind === 'RETURNED') {
    return [
      `👋 <b>Welcome back, ${name}!</b>`,
      '',
      `You are in ${group} again. Good to have you back with the team.`,
    ].join('\n');
  }

  if (kind === 'MEMBER') {
    return [
      `✅ <b>You are in, ${name}!</b>`,
      '',
      `You are now part of ${group}. Team news and conversations land there, so say hi when you get a moment.`,
    ].join('\n');
  }

  return renderWelcome(DEFAULT_DIRECT_WELCOME, person, organizationName, groupTitle);
}

/** The hello posted in the group itself, so the team can greet the person. */
export function groupWelcomeText(
  person: WelcomePerson,
  organizationName: string,
  kind: WelcomeKind,
): string {
  if (kind === 'RETURNED') {
    return `👋 ${mention(person)} is back in the group. Welcome back!`;
  }

  if (kind === 'MEMBER') {
    return `👋 ${mention(person)} just joined the group. Say hi!`;
  }

  return renderWelcome(DEFAULT_GROUP_WELCOME, person, organizationName, 'the team group');
}
