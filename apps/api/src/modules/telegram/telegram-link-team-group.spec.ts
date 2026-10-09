import { BadRequestException } from '@nestjs/common';

import { Role, TelegramLinkPurpose } from '../../database/enums';
import { TelegramLinkService } from './telegram-link.service';

const GROUP_CHAT = { id: '-1001234', type: 'supergroup', title: 'Blinto Team', username: null };
const PRIVATE_CHAT = { id: '555', type: 'private', title: null, username: 'john' };

function setup(options: { tokenPurpose?: string; user?: object | null } = {}) {
  const token = {
    id: 'token-1',
    userId: 'admin-1',
    token: 'abc',
    purpose: options.tokenPurpose ?? TelegramLinkPurpose.TEAM_GROUP,
    usedAt: null,
    expiresAt: new Date(Date.now() + 60_000),
  };
  const tokens = {
    findOne: vi.fn(() => Promise.resolve(token)),
    update: vi.fn(() => Promise.resolve({ affected: 1 })),
  };
  const john = { id: 'john', firstName: 'John', telegramChatId: '555' };
  const users = {
    findOne: vi.fn(({ where }: { where: { id?: string; telegramChatId?: string } }) => {
      if (where.id === 'admin-1') {
        return Promise.resolve({ id: 'admin-1', role: Role.ADMIN, permissionOverrides: [] });
      }

      if (options.user !== undefined) {
        return Promise.resolve(options.user);
      }

      return Promise.resolve(where.telegramChatId === '555' || where.id === 'john' ? john : null);
    }),
    update: vi.fn(() => Promise.resolve({ affected: 1 })),
  };
  const sent: string[] = [];
  const telegram = {
    send: vi.fn((_chat: string, text: string) => {
      sent.push(text);
      return Promise.resolve({ ok: true, messageId: '1' });
    }),
    isConfigured: vi.fn(() => Promise.resolve(true)),
    chat: vi.fn(() =>
      Promise.resolve({ id: '-1001234', type: 'supergroup', title: 'Blinto Team' }),
    ),
  };
  const settings = {
    get: vi.fn(() =>
      Promise.resolve({
        telegramGroupChatId: null,
        telegramLeaveGroupChatId: null,
        telegramAnnouncementGroupChatId: null,
      }),
    ),
    update: vi.fn(() => Promise.resolve({})),
  };
  const order: string[] = [];
  telegram.send.mockImplementation((_chat: string, text: string) => {
    sent.push(text);
    order.push('reply');
    return Promise.resolve({ ok: true, messageId: '1' });
  });
  const teamGroup = {
    groupChanged: vi.fn(() => Promise.resolve()),
    offerAfterConnect: vi.fn(() => {
      order.push('offer');
      return Promise.resolve();
    }),
    revokePending: vi.fn(() => Promise.resolve()),
    invite: vi.fn(() =>
      Promise.resolve({ state: 'LINK_SENT', inviteLink: 'https://t.me/+x' } as never),
    ),
  };
  const config = { getOrThrow: () => 'https://hrms.example', get: () => 'test' };

  const service = new TelegramLinkService(
    tokens as never,
    users as never,
    telegram as never,
    settings as never,
    teamGroup as never,
    config as never,
  );
  const handle = (chat: typeof PRIVATE_CHAT | typeof GROUP_CHAT, text: string) =>
    (service as unknown as { handle: (c: unknown, t: string) => Promise<void> }).handle(chat, text);

  return { handle, order, sent, service, settings, teamGroup, telegram, users };
}

describe('binding the team group', () => {
  it('binds the chat as the team group only, and withdraws links into any other', async () => {
    const { service, settings, teamGroup } = setup();

    const reply = await service.redeem('abc', GROUP_CHAT);

    expect(settings.update).toHaveBeenCalledWith({
      telegramTeamGroupChatId: GROUP_CHAT.id,
      telegramTeamGroupTitle: 'Blinto Team',
    });
    // None of the feeds is touched: the team group is not one.
    expect(settings.update).toHaveBeenCalledTimes(1);
    expect(teamGroup.groupChanged).toHaveBeenCalledWith(GROUP_CHAT.id);
    expect(reply).toMatch(/administrator here/);
  });

  it('is refused in a private chat, like every group token', async () => {
    const { service, settings } = setup();

    await expect(service.redeem('abc', PRIVATE_CHAT)).resolves.toMatch(/for connecting a group/);
    expect(settings.update).not.toHaveBeenCalled();
  });

  it('connects by chat id only to a group people can join', async () => {
    const { service, telegram } = setup();
    telegram.chat.mockResolvedValueOnce({ id: '-100777', type: 'channel', title: 'News' });

    await expect(service.connectTeamGroup('-100777')).rejects.toThrow(BadRequestException);
  });

  it('disconnecting withdraws every live link', async () => {
    const { service, teamGroup } = setup();

    await service.disconnectTeamGroup();

    expect(teamGroup.groupChanged).toHaveBeenCalledWith(null);
  });
});

describe('in the private chat', () => {
  it('offers the team group after confirming a connect, in that order', async () => {
    const { handle, order, teamGroup } = setup({ tokenPurpose: TelegramLinkPurpose.EMPLOYEE });

    await handle(PRIVATE_CHAT, '/start abc');

    expect(teamGroup.offerAfterConnect).toHaveBeenCalledWith('555');
    expect(order).toEqual(['reply', 'offer']);
  });

  it('does not offer it for a bare /start', async () => {
    const { handle, teamGroup } = setup();

    await handle(PRIVATE_CHAT, '/start');

    expect(teamGroup.offerAfterConnect).not.toHaveBeenCalled();
  });

  it('/join sends the link again when one was just sent', async () => {
    const { handle, sent, teamGroup } = setup();

    await handle(PRIVATE_CHAT, '/join');

    expect(teamGroup.invite).toHaveBeenCalledWith('john', 'john');
    expect(sent.at(-1)).toContain('https://t.me/+x');
  });

  it('/join asks somebody unknown to connect first', async () => {
    const { handle, sent, teamGroup } = setup({ user: null });

    await handle(PRIVATE_CHAT, '/join');

    expect(teamGroup.invite).not.toHaveBeenCalled();
    expect(sent.at(-1)).toMatch(/Connect your account first/);
  });

  it('/join says why when there is nothing to send', async () => {
    const { handle, sent, teamGroup } = setup();
    teamGroup.invite.mockRejectedValueOnce(
      new BadRequestException({ message: 'No team group is set up yet.' }),
    );

    await handle(PRIVATE_CHAT, '/join');

    expect(sent.at(-1)).toBe('No team group is set up yet.');
  });

  it('/join is ignored in a group, where the bot stays quiet', async () => {
    const { handle, teamGroup } = setup();

    await handle(GROUP_CHAT, '/join');

    expect(teamGroup.invite).not.toHaveBeenCalled();
  });

  it('disconnecting withdraws their live team group link', async () => {
    const { service, teamGroup } = setup();

    await service.disconnect('john');

    expect(teamGroup.revokePending).toHaveBeenCalledWith('john');
  });
});
