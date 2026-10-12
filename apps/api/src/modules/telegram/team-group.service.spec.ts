import { BadRequestException } from '@nestjs/common';
import { FindOperator } from 'typeorm';

import type { TelegramTeamInviteEntity, UserEntity } from '../../database/entities';
import { TeamInviteStatus, UserStatus } from '../../database/enums';
import { AuditAction } from '../audit/audit.service';
import {
  groupWelcomeText,
  inviteText,
  joinedText,
  TeamGroupService,
  type WelcomePerson,
} from './team-group.service';

const GROUP = '-1001111111111';
const JOHN_TG = '5550001';
const STRANGER_TG = '5559999';
const LINK = 'https://t.me/+abcdefJohn';

type Row = Record<string, unknown>;

/** Whether one stored value satisfies one `where` value, operators included. */
function satisfies(actual: unknown, expected: unknown): boolean {
  if (expected instanceof FindOperator) {
    const value: unknown = expected.value;

    switch (expected.type) {
      case 'isNull':
        return actual === null || actual === undefined;
      case 'lessThan':
        return actual instanceof Date && value instanceof Date && actual < value;
      case 'in':
        return Array.isArray(value) && value.includes(actual);
      case 'not':
        // `value` unwraps a nested operator to its own value; `child` is the operator itself.
        return !satisfies(actual, expected.child ?? value);
      default:
        throw new Error(`Operator ${expected.type} is not faked`);
    }
  }

  return actual === expected;
}

function matches(row: Row, where: Row | undefined): boolean {
  return Object.entries(where ?? {}).every(([key, value]) => satisfies(row[key], value));
}

/** Just enough of a TypeORM repository, in memory, for the service's queries. */
function fakeRepository<T extends Row>(rows: T[], relate?: (row: T) => T) {
  let sequence = rows.length;
  const view = (row: T): T => (relate ? relate(row) : { ...row });
  const sorted = (order?: Row): T[] =>
    order?.createdAt === 'DESC'
      ? [...rows].sort((a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime())
      : rows;

  const repository = {
    rows,
    findOne: vi.fn(({ order, where }: { where?: Row; order?: Row }) =>
      Promise.resolve(
        (() => {
          const found = sorted(order).find((row) => matches(row, where));
          return found ? view(found) : null;
        })(),
      ),
    ),
    find: vi.fn(({ where }: { where?: Row } = {}) =>
      Promise.resolve(rows.filter((row) => matches(row, where)).map(view)),
    ),
    create: vi.fn((values: Row) => ({ ...values }) as T),
    save: vi.fn((entity: T) => {
      sequence += 1;
      const saved = {
        id: `row-${String(sequence)}`,
        // A millisecond apart, so "the latest" is never a tie.
        createdAt: new Date(Date.now() + sequence),
        ...entity,
      } as T;
      rows.push(saved);
      return Promise.resolve(saved);
    }),
    update: vi.fn((where: Row, changes: Row) => {
      let affected = 0;

      for (const row of rows) {
        if (matches(row, where)) {
          Object.assign(row, changes);
          affected += 1;
        }
      }

      return Promise.resolve({ affected });
    }),
    manager: {
      transaction: vi.fn((work: (manager: unknown) => Promise<unknown>) =>
        work({ getRepository: () => repository }),
      ),
    },
  };

  return repository;
}

function user(overrides: Partial<UserEntity> = {}): Row {
  return {
    id: 'john',
    firstName: 'John',
    lastName: 'Doe',
    status: UserStatus.ACTIVE,
    telegramChatId: JOHN_TG,
    deletedAt: null,
    ...overrides,
  };
}

function invite(overrides: Partial<TelegramTeamInviteEntity> = {}): Row {
  return {
    id: 'invite-1',
    userId: 'john',
    chatId: GROUP,
    inviteLink: LINK,
    status: TeamInviteStatus.SENT,
    expiresAt: new Date(Date.now() + 3_600_000),
    joinedAt: null,
    requesterTelegramId: null,
    createdById: null,
    createdAt: new Date(Date.now() - 600_000),
    ...overrides,
  };
}

interface Setup {
  users?: readonly Row[];
  invites?: readonly Row[];
  groupChatId?: string | null;
  botConfigured?: boolean;
  /** What Telegram says about John in the group. */
  johnInGroup?: boolean;
  /** Whether Telegram creates links, and why not. */
  linkRefusal?: string;
  /** What Telegram says the bot is in the group. */
  bot?: { status: string; isMember: boolean; canInviteUsers: boolean } | null;
  /** Welcome messages an administrator wrote; the defaults when absent. */
  groupWelcome?: string | null;
  directWelcome?: string | null;
  /** John's onboarding, when he has one. */
  onboarding?: Row | null;
}

function setup(options: Setup = {}) {
  const users = fakeRepository([...(options.users ?? [user()])]);
  const invites = fakeRepository([...(options.invites ?? [])], (row) => ({
    ...row,
    user: users.rows.find((candidate) => candidate.id === row.userId),
  }));
  const telegram = {
    isConfigured: vi.fn(() => Promise.resolve(options.botConfigured ?? true)),
    chatMember: vi.fn((_chat: string, telegramUser: string) =>
      Promise.resolve(
        telegramUser === 'bot-id'
          ? options.bot === undefined
            ? { status: 'administrator', isMember: true, canInviteUsers: true }
            : options.bot
          : { status: 'left', isMember: options.johnInGroup ?? false, canInviteUsers: false },
      ),
    ),
    createInviteLink: vi.fn((_chat: string, _name: string, expiresAt: Date) =>
      Promise.resolve(
        options.linkRefusal
          ? { ok: false, reason: options.linkRefusal }
          : { ok: true, inviteLink: 'https://t.me/+fresh', expiresAt },
      ),
    ),
    revokeInviteLink: vi.fn(() => Promise.resolve(true)),
    approveJoinRequest: vi.fn(() => Promise.resolve(true)),
    declineJoinRequest: vi.fn(() => Promise.resolve(true)),
    send: vi.fn(() => Promise.resolve({ ok: true, messageId: '1' })),
    botUserId: vi.fn(() => Promise.resolve('bot-id')),
  };
  const settings = {
    get: vi.fn(() =>
      Promise.resolve({
        organizationName: 'Blinto',
        telegramTeamGroupChatId: options.groupChatId === undefined ? GROUP : options.groupChatId,
        telegramTeamGroupTitle: 'Blinto Team',
        telegramTeamGroupWelcomeTemplate: options.groupWelcome ?? null,
        telegramTeamGroupDirectWelcomeTemplate: options.directWelcome ?? null,
      }),
    ),
  };
  const audit = { record: vi.fn(() => Promise.resolve()) };
  const onboardings = fakeRepository(options.onboarding ? [options.onboarding] : []);

  const service = new TeamGroupService(
    invites as never,
    users as never,
    onboardings as never,
    telegram as never,
    settings as never,
    audit as never,
  );

  return { audit, invites, service, telegram, users };
}

describe('answering a join request', () => {
  it('approves the employee the link was sent to, and records that they joined', async () => {
    const { invites, service, telegram } = setup({ invites: [invite()] });

    await service.handleJoinRequest({ chatId: GROUP, userId: JOHN_TG, inviteLink: LINK });

    expect(telegram.approveJoinRequest).toHaveBeenCalledWith(GROUP, JOHN_TG);
    expect(telegram.declineJoinRequest).not.toHaveBeenCalled();
    expect(invites.rows[0]).toMatchObject({
      status: TeamInviteStatus.JOINED,
      requesterTelegramId: JOHN_TG,
    });
    // Its job done, the link is withdrawn so it cannot let anybody else in.
    expect(telegram.revokeInviteLink).toHaveBeenCalledWith(GROUP, LINK);
  });

  it('declines anybody else who uses that link, and the link stays live for its owner', async () => {
    const { invites, service, telegram } = setup({ invites: [invite()] });

    await service.handleJoinRequest({ chatId: GROUP, userId: STRANGER_TG, inviteLink: LINK });

    expect(telegram.declineJoinRequest).toHaveBeenCalledWith(GROUP, STRANGER_TG);
    expect(telegram.approveJoinRequest).not.toHaveBeenCalled();
    expect(invites.rows[0]?.status).toBe(TeamInviteStatus.SENT);
  });

  it('declines the right account once the employee is no longer active', async () => {
    const { service, telegram } = setup({
      invites: [invite()],
      users: [user({ status: UserStatus.SUSPENDED })],
    });

    await service.handleJoinRequest({ chatId: GROUP, userId: JOHN_TG, inviteLink: LINK });

    expect(telegram.declineJoinRequest).toHaveBeenCalled();
    expect(telegram.approveJoinRequest).not.toHaveBeenCalled();
  });

  it('declines an expired link even from the right account', async () => {
    const { service, telegram } = setup({
      invites: [invite({ expiresAt: new Date(Date.now() - 1000) })],
    });

    await service.handleJoinRequest({ chatId: GROUP, userId: JOHN_TG, inviteLink: LINK });

    expect(telegram.approveJoinRequest).not.toHaveBeenCalled();
  });

  it('leaves alone a request through a link the bot did not send', async () => {
    const { service, telegram } = setup({ invites: [invite()], users: [] });

    await service.handleJoinRequest({
      chatId: GROUP,
      userId: STRANGER_TG,
      inviteLink: 'https://t.me/+someAdminsLink',
    });

    // Not ours to answer: an administrator made that link, and decides its requests.
    expect(telegram.approveJoinRequest).not.toHaveBeenCalled();
    expect(telegram.declineJoinRequest).not.toHaveBeenCalled();
  });

  it('lets in an invited employee who asked through another route', async () => {
    const { service, telegram } = setup({ invites: [invite()] });

    await service.handleJoinRequest({ chatId: GROUP, userId: JOHN_TG, inviteLink: null });

    expect(telegram.approveJoinRequest).toHaveBeenCalledWith(GROUP, JOHN_TG);
  });

  it('ignores requests to any other chat', async () => {
    const { service, telegram } = setup({ invites: [invite()] });

    await service.handleJoinRequest({ chatId: '-100222', userId: JOHN_TG, inviteLink: LINK });

    expect(telegram.approveJoinRequest).not.toHaveBeenCalled();
    expect(telegram.declineJoinRequest).not.toHaveBeenCalled();
  });

  it('is harmless when the same request arrives twice', async () => {
    const { invites, service } = setup({ invites: [invite()] });
    const request = { chatId: GROUP, userId: JOHN_TG, inviteLink: LINK };

    await service.handleJoinRequest(request);
    await service.handleJoinRequest(request);

    expect(invites.rows).toHaveLength(1);
    expect(invites.rows[0]?.status).toBe(TeamInviteStatus.JOINED);
  });

  it('leaves the record alone when Telegram refuses the approval', async () => {
    const { invites, service, telegram } = setup({ invites: [invite()] });
    telegram.approveJoinRequest.mockResolvedValueOnce(false);

    await service.handleJoinRequest({ chatId: GROUP, userId: JOHN_TG, inviteLink: LINK });

    expect(invites.rows[0]?.status).toBe(TeamInviteStatus.SENT);
  });
});

describe('membership changes in the group', () => {
  it('records somebody who joined by any route', async () => {
    const { invites, service } = setup();

    await service.handleMemberChange({ chatId: GROUP, userId: JOHN_TG, isMember: true });

    expect(invites.rows).toEqual([
      expect.objectContaining({ status: TeamInviteStatus.JOINED, inviteLink: null }),
    ]);
  });

  it('marks somebody who left, and keeps the row', async () => {
    const { invites, service } = setup({
      invites: [invite({ status: TeamInviteStatus.JOINED, joinedAt: new Date() })],
    });

    await service.handleMemberChange({ chatId: GROUP, userId: JOHN_TG, isMember: false });

    expect(invites.rows[0]?.status).toBe(TeamInviteStatus.LEFT);
  });

  it('ignores people it does not know', async () => {
    const { invites, service } = setup();

    await service.handleMemberChange({ chatId: GROUP, userId: STRANGER_TG, isMember: true });

    expect(invites.rows).toHaveLength(0);
  });
});

describe('sending an invite', () => {
  it('creates a personal join-request link, sends it, and audits without the link', async () => {
    const { audit, invites, service, telegram } = setup();

    const status = await service.invite('john', 'hr-1');

    expect(telegram.createInviteLink).toHaveBeenCalledWith(GROUP, 'John Doe', expect.any(Date));
    expect(telegram.send).toHaveBeenCalledWith(
      JOHN_TG,
      expect.stringContaining('https://t.me/+fresh'),
    );
    expect(invites.rows).toEqual([
      expect.objectContaining({ status: TeamInviteStatus.SENT, createdById: 'hr-1' }),
    ]);
    expect(status.state).toBe('LINK_SENT');
    // HR asked, so HR is not shown the link: it is John's to use.
    expect(status.inviteLink).toBeNull();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: AuditAction.TELEGRAM_TEAM_INVITE_SENT }),
    );
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain('t.me');
  });

  it('shows the link to the employee who asked for their own', async () => {
    const { service } = setup();

    const status = await service.invite('john', 'john');

    expect(status.inviteLink).toBe('https://t.me/+fresh');
  });

  it('records somebody already in the group instead of sending a link', async () => {
    const { invites, service, telegram } = setup({ johnInGroup: true });

    const status = await service.invite('john', 'hr-1');

    expect(status.state).toBe('JOINED');
    expect(telegram.createInviteLink).not.toHaveBeenCalled();
    expect(invites.rows[0]?.status).toBe(TeamInviteStatus.JOINED);
  });

  it('replaces an older live link, revoking it, so only one ever works', async () => {
    const { invites, service, telegram } = setup({ invites: [invite()] });

    await service.invite('john', 'hr-1');

    expect(invites.rows.map((row) => row.status)).toEqual([
      TeamInviteStatus.REVOKED,
      TeamInviteStatus.SENT,
    ]);
    expect(telegram.revokeInviteLink).toHaveBeenCalledWith(GROUP, LINK);
  });

  it('reuses a link sent in the last minute rather than minting another', async () => {
    const { service, telegram } = setup({ invites: [invite({ createdAt: new Date() })] });

    const status = await service.invite('john', 'john');

    expect(telegram.createInviteLink).not.toHaveBeenCalled();
    expect(status.inviteLink).toBe(LINK);
  });

  it('says what to fix when the bot may not invite, and stores nothing', async () => {
    const { invites, service, telegram } = setup({
      linkRefusal: 'Bad Request: not enough rights to manage chat invite links',
    });

    await expect(service.invite('john', 'hr-1')).rejects.toThrow(/administrator there/);
    expect(invites.rows).toHaveLength(0);
    expect(telegram.send).not.toHaveBeenCalled();
  });

  it.each([
    ['no team group is set', { groupChatId: null }, /No team group/],
    ['no bot is configured', { botConfigured: false }, /not set up/],
    ['they have not connected', { users: [user({ telegramChatId: null })] }, /not connected/],
    ['they are disabled', { users: [user({ status: UserStatus.SUSPENDED })] }, /active/],
  ] as const)('refuses when %s', async (_case, options, message) => {
    const { service } = setup(options);

    await expect(service.invite('john', 'hr-1')).rejects.toThrow(BadRequestException);
    await expect(service.invite('john', 'hr-1')).rejects.toThrow(message);
  });

  it('keeps the link when the message cannot be delivered, since the profile shows it', async () => {
    const { invites, service, telegram } = setup();
    telegram.send.mockResolvedValueOnce({ ok: false, reason: 'blocked', permanent: true } as never);

    await service.invite('john', 'john');

    expect(invites.rows[0]?.status).toBe(TeamInviteStatus.SENT);
  });
});

describe('after somebody connects Telegram', () => {
  it('sends them a link by itself', async () => {
    const { service, telegram } = setup();

    await service.offerAfterConnect(JOHN_TG);

    expect(telegram.createInviteLink).toHaveBeenCalled();
  });

  it('does nothing, and never throws, while the bot cannot invite', async () => {
    const { service } = setup({ linkRefusal: 'not enough rights' });

    await expect(service.offerAfterConnect(JOHN_TG)).resolves.toBeUndefined();
  });

  it('does not send a second link while one is waiting', async () => {
    const { service, telegram } = setup({ invites: [invite()] });

    await service.offerAfterConnect(JOHN_TG);

    expect(telegram.createInviteLink).not.toHaveBeenCalled();
  });

  it('does nothing when there is no team group', async () => {
    const { service, telegram } = setup({ groupChatId: null });

    await service.offerAfterConnect(JOHN_TG);

    expect(telegram.createInviteLink).not.toHaveBeenCalled();
  });
});

describe('where somebody stands', () => {
  it.each([
    ['NOT_CONFIGURED', { groupChatId: null }],
    ['NOT_CONNECTED', { users: [user({ telegramChatId: null })] }],
    ['NOT_INVITED', {}],
    ['LINK_SENT', { invites: [invite()] }],
    ['JOINED', { invites: [invite({ status: TeamInviteStatus.JOINED, joinedAt: new Date() })] }],
    ['LEFT', { invites: [invite({ status: TeamInviteStatus.LEFT })] }],
    ['NOT_INVITED', { invites: [invite({ expiresAt: new Date(Date.now() - 1000) })] }],
  ] as const)('reads %s', async (state, options) => {
    const { service } = setup(options);

    expect((await service.status('john', true)).state).toBe(state);
  });

  it('still reads joined for somebody who later disconnected their reminders', async () => {
    const { service } = setup({
      invites: [invite({ status: TeamInviteStatus.JOINED, joinedAt: new Date() })],
      users: [user({ telegramChatId: null })],
    });

    expect((await service.status('john', false)).state).toBe('JOINED');
  });
});

describe('tidying up', () => {
  it('expires old links and withdraws the live links of people no longer wanted', async () => {
    const { invites, service, telegram } = setup({
      users: [user(), user({ id: 'gone', telegramChatId: '777', status: UserStatus.SUSPENDED })],
      invites: [
        invite({ id: 'old', expiresAt: new Date(Date.now() - 1000) }),
        invite({ id: 'suspended', userId: 'gone', inviteLink: 'https://t.me/+gone' }),
      ],
    });

    await service.sweep();

    expect(invites.rows.find((row) => row.id === 'old')?.status).toBe(TeamInviteStatus.EXPIRED);
    expect(invites.rows.find((row) => row.id === 'suspended')?.status).toBe(
      TeamInviteStatus.REVOKED,
    );
    expect(telegram.revokeInviteLink).toHaveBeenCalledWith(GROUP, 'https://t.me/+gone');
  });

  it('withdraws links into a team group that has been replaced', async () => {
    const { invites, service } = setup({ invites: [invite({ chatId: '-100old' })] });

    await service.groupChanged(GROUP);

    expect(invites.rows[0]?.status).toBe(TeamInviteStatus.REVOKED);
  });
});

describe('whether the bot is ready', () => {
  it('is ready as an administrator who may invite users', async () => {
    const { service } = setup();

    expect(await service.health()).toMatchObject({ ready: true, problem: null });
  });

  it.each([
    ['not in the group', null, /not in/],
    [
      'a plain member',
      { status: 'member', isMember: true, canInviteUsers: false },
      /administrator/,
    ],
    [
      'an administrator without the invite right',
      { status: 'administrator', isMember: true, canInviteUsers: false },
      /Invite users via link/,
    ],
  ] as const)('says what to fix when it is %s', async (_case, bot, problem) => {
    const { service } = setup({ bot });
    const health = await service.health();

    expect(health.ready).toBe(false);
    expect(health.problem).toMatch(problem);
  });

  it('refuses to invite everybody while it is not ready', async () => {
    const { service } = setup({ bot: null });

    await expect(service.inviteEveryone('admin')).rejects.toThrow(BadRequestException);
  });

  it('invites everybody outside the group, and counts who was already in', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const { service } = setup({
      users: [
        user(),
        user({ id: 'amy', firstName: 'Amy', telegramChatId: '888' }),
        user({ id: 'nochat', telegramChatId: null }),
      ],
      invites: [
        invite({
          id: 'amy-joined',
          userId: 'amy',
          status: TeamInviteStatus.JOINED,
          joinedAt: new Date(),
        }),
      ],
    });

    const pending = service.inviteEveryone('admin');
    await vi.runAllTimersAsync();

    await expect(pending).resolves.toEqual({ invited: 1, alreadyMembers: 1, failed: 0 });
    vi.useRealTimers();
  });
});

/** The texts the bot sent, in order, to one chat. */
function sentTo(telegram: { send: ReturnType<typeof vi.fn> }, chat: string): string[] {
  return telegram.send.mock.calls.filter(([to]) => to === chat).map(([, text]) => String(text));
}

describe('welcoming somebody into the group', () => {
  const newJoiner = { id: 'onb-1', userId: 'john', completedAt: null };

  it('introduces a new joiner to the group and congratulates them in private', async () => {
    const { service, telegram } = setup({ invites: [invite()], onboarding: newJoiner });

    await service.handleJoinRequest({ chatId: GROUP, userId: JOHN_TG, inviteLink: LINK });

    const [direct] = sentTo(telegram, JOHN_TG);
    const [group] = sentTo(telegram, GROUP);
    expect(direct).toContain('You are in, John!');
    expect(group).toContain('Please welcome our newest teammate');
    // A mention, so John is notified and the team can tap through to him.
    expect(group).toContain(`<a href="tg://user?id=${JOHN_TG}">John Doe</a>`);
  });

  it('welcomes a new joiner in the words an administrator wrote', async () => {
    const { service, telegram } = setup({
      invites: [invite()],
      onboarding: newJoiner,
      groupWelcome: 'Hey team, meet *{name}* from {company}!\n👔 Reports to {manager}',
      directWelcome: 'Hi {firstName}, welcome to {group}.',
    });

    await service.handleJoinRequest({ chatId: GROUP, userId: JOHN_TG, inviteLink: LINK });

    // John has no manager on record, so that line is left out rather than left blank.
    expect(sentTo(telegram, GROUP)).toEqual([
      `Hey team, meet <b><a href="tg://user?id=${JOHN_TG}">John Doe</a></b> from Blinto!`,
    ]);
    expect(sentTo(telegram, JOHN_TG)).toEqual(['Hi John, welcome to Blinto Team.']);
  });

  it('keeps the lighter hellos for anybody who is not new, whatever was written', async () => {
    const { service, telegram } = setup({
      invites: [invite()],
      groupWelcome: 'Custom new-joiner welcome for {name}',
    });

    await service.handleJoinRequest({ chatId: GROUP, userId: JOHN_TG, inviteLink: LINK });

    expect(sentTo(telegram, GROUP)[0]).toContain('just joined the group');
  });

  it('greets each arrival once, though Telegram reports it twice', async () => {
    const { service, telegram } = setup({ invites: [invite()], onboarding: newJoiner });

    await service.handleJoinRequest({ chatId: GROUP, userId: JOHN_TG, inviteLink: LINK });
    await service.handleMemberChange({ chatId: GROUP, userId: JOHN_TG, isMember: true });

    expect(sentTo(telegram, GROUP)).toHaveLength(1);
    expect(sentTo(telegram, JOHN_TG)).toHaveLength(1);
  });

  it('says a lighter hello for an employee who is not new', async () => {
    const { service, telegram } = setup({ invites: [invite()] });

    await service.handleJoinRequest({ chatId: GROUP, userId: JOHN_TG, inviteLink: LINK });

    expect(sentTo(telegram, GROUP)[0]).toContain('just joined the group');
    expect(sentTo(telegram, GROUP)[0]).not.toContain('newest teammate');
  });

  it('treats somebody whose onboarding is finished as an established employee', async () => {
    const { service, telegram } = setup({
      invites: [invite()],
      onboarding: { ...newJoiner, completedAt: new Date() },
    });

    await service.handleJoinRequest({ chatId: GROUP, userId: JOHN_TG, inviteLink: LINK });

    expect(sentTo(telegram, GROUP)[0]).toContain('just joined the group');
  });

  it('welcomes back somebody who left and returned', async () => {
    const { service, telegram } = setup({
      invites: [invite({ status: TeamInviteStatus.LEFT, inviteLink: null, expiresAt: null })],
      onboarding: newJoiner,
    });

    await service.handleMemberChange({ chatId: GROUP, userId: JOHN_TG, isMember: true });

    expect(sentTo(telegram, JOHN_TG)[0]).toContain('Welcome back, John!');
    expect(sentTo(telegram, GROUP)[0]).toContain('is back in the group');
  });

  it('greets nobody when the person was found already in the group', async () => {
    const { service, telegram } = setup({ johnInGroup: true, onboarding: newJoiner });

    await service.invite('john', 'hr-1');

    expect(sentTo(telegram, GROUP)).toHaveLength(0);
  });

  it('greets nobody who was declined', async () => {
    const { service, telegram } = setup({ invites: [invite()], onboarding: newJoiner });

    await service.handleJoinRequest({ chatId: GROUP, userId: STRANGER_TG, inviteLink: LINK });

    expect(telegram.send).not.toHaveBeenCalled();
  });

  it('keeps the join when the greeting cannot be sent', async () => {
    const { invites, service, telegram } = setup({ invites: [invite()], onboarding: newJoiner });
    telegram.send.mockRejectedValue(new Error('network down'));

    await expect(
      service.handleJoinRequest({ chatId: GROUP, userId: JOHN_TG, inviteLink: LINK }),
    ).resolves.toBeUndefined();

    expect(invites.rows[0]?.status).toBe(TeamInviteStatus.JOINED);
  });
});

describe('the welcome messages', () => {
  const person: WelcomePerson = {
    telegramUserId: '42',
    firstName: 'Ali <B>',
    fullName: 'Ali <B> & Co',
    designation: 'R&D Lead',
    department: 'Design',
    managerName: 'Hana <Rahman>',
  };

  it('introduces a new joiner with their role and manager, all escaped', () => {
    const text = groupWelcomeText(person, 'A & B', 'NEW_JOINER');

    expect(text).toContain('<a href="tg://user?id=42">Ali &lt;B&gt; &amp; Co</a>');
    expect(text).toContain('Joining A &amp; B as R&amp;D Lead in Design');
    expect(text).toContain('Working with Hana &lt;Rahman&gt;');
  });

  it('leaves out whatever is not known about them', () => {
    const text = groupWelcomeText(
      { ...person, designation: null, department: null, managerName: null },
      'Blinto',
      'NEW_JOINER',
    );

    // Lines naming something unknown are left out whole, never left with a gap.
    expect(text).not.toContain('Joining');
    expect(text).not.toContain('Working with');
    expect(text).toContain('say hello to');
  });

  it('escapes the private note too', () => {
    const text = joinedText(person, 'A & B', 'Team & Co', 'NEW_JOINER');

    expect(text).toContain('You are in, Ali &lt;B&gt;!');
    expect(text).toContain('<b>Team &amp; Co</b>');
    expect(text).toContain('A &amp; B team');
  });
});

describe('the invite message', () => {
  it('escapes names and titles, so an ampersand cannot break the message', () => {
    const text = inviteText('Ali <Sons>', 'A & B', 'Team & Co', 'https://t.me/+x');

    expect(text).toContain('Ali &lt;Sons&gt;');
    expect(text).toContain('A &amp; B');
    expect(text).toContain('<b>Team &amp; Co</b>');
    expect(text).toContain('https://t.me/+x');
  });
});
