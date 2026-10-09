import { escapeHtml, TelegramService } from './telegram.service';

const STORED_TOKEN = '111:stored-token';
const ENVIRONMENT_TOKEN = '222:environment-token';

interface Harness {
  service: TelegramService;
  /** Every URL `fetch` was called with, to assert what was asked of Telegram. */
  calls: string[];
  /** Makes the next send answer with this payload and status. */
  reply: (status: number, body: unknown) => void;
  /** Makes the next send throw, as a network failure would. */
  fail: (message: string) => void;
}

function harnessFor(stored: string | null, environment?: string): Harness {
  const calls: string[] = [];
  let next: { status: number; body: unknown } | null = null;
  let thrown: string | null = null;

  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      calls.push(String(url));

      if (thrown) {
        const message = thrown;
        thrown = null;

        return Promise.reject(new Error(message));
      }

      const answer = next ?? { status: 200, body: { ok: true, result: { message_id: 7 } } };
      next = null;

      return Promise.resolve(
        new Response(JSON.stringify(answer.body), {
          status: answer.status,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }),
  );

  const service = new TelegramService(
    { get: () => Promise.resolve({ telegramBotToken: stored }) } as never,
    { get: () => environment } as never,
  );

  return {
    service,
    calls,
    reply: (status, body) => {
      next = { status, body };
    },
    fail: (message) => {
      thrown = message;
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('escaping a value for Telegram', () => {
  it('escapes every character its HTML parser reads as markup', () => {
    expect(escapeHtml(`Ali & Sons <Ltd> "quoted" 'single'`)).toBe(
      'Ali &amp; Sons &lt;Ltd&gt; &quot;quoted&quot; &#39;single&#39;',
    );
  });

  it('escapes the ampersand first, so an escape is not escaped again', () => {
    // The other order turns `<` into `&lt;` and then into `&amp;lt;`, which reaches the
    // reader as literal "&lt;" rather than as a less-than sign.
    expect(escapeHtml('<')).toBe('&lt;');
    expect(escapeHtml('&lt;')).toBe('&amp;lt;');
  });

  it('leaves ordinary text alone', () => {
    expect(escapeHtml('Rafsan Zahid — 9:02 am')).toBe('Rafsan Zahid — 9:02 am');
  });
});

describe('which token is used', () => {
  it('prefers the one an administrator saved over the environment', async () => {
    // Otherwise adding a bot from the settings screen would need shell access to the host.
    const { service, calls } = harnessFor(STORED_TOKEN, ENVIRONMENT_TOKEN);

    await service.send('-100', 'hello');

    expect(calls[0]).toContain(`/bot${STORED_TOKEN}/`);
    await expect(service.tokenSource()).resolves.toBe('settings');
  });

  it('falls back to the environment when the stored one has been removed', async () => {
    // An empty stored value is a token somebody deleted, not a token: `??` would treat the
    // empty string as a real answer and leave the bot silently unconfigured.
    const { service, calls } = harnessFor('   ', ENVIRONMENT_TOKEN);

    await service.send('-100', 'hello');

    expect(calls[0]).toContain(`/bot${ENVIRONMENT_TOKEN}/`);
    await expect(service.tokenSource()).resolves.toBe('environment');
  });

  it('reports no bot at all when neither source has one', async () => {
    const { service } = harnessFor(null, undefined);

    await expect(service.isConfigured()).resolves.toBe(false);
    await expect(service.tokenSource()).resolves.toBeNull();
  });

  it('caches the token, and forgets it when the row changes', async () => {
    // A token read per message would be a query per message; a token cached forever would
    // keep using one an administrator had just replaced.
    let stored: string | null = STORED_TOKEN;
    const service = new TelegramService(
      { get: () => Promise.resolve({ telegramBotToken: stored }) } as never,
      { get: () => undefined } as never,
    );
    const calls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        calls.push(String(url));

        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 }),
        );
      }),
    );

    await service.send('-100', 'one');
    stored = '333:replaced';
    await service.send('-100', 'two');

    expect(calls[1]).toContain(`/bot${STORED_TOKEN}/`);

    service.forget();
    await service.send('-100', 'three');

    expect(calls[2]).toContain('/bot333:replaced/');
  });
});

describe('sending a message', () => {
  it('returns the message id Telegram gave it', async () => {
    const { service } = harnessFor(STORED_TOKEN);

    await expect(service.send('-100', 'hello')).resolves.toEqual({ ok: true, messageId: '7' });
  });

  it('asks for HTML and suppresses the link preview', async () => {
    // HTML because every value is escaped once by `escapeHtml`, rather than against a
    // markdown dialect where an underscore in a name silently starts italics.
    const { service } = harnessFor(STORED_TOKEN);

    await service.send('-100', '<b>Rafsan</b> arrived');

    const sent = vi.mocked(fetch).mock.calls[0]?.[1]?.body;

    expect(typeof sent).toBe('string');

    const body = JSON.parse(typeof sent === 'string' ? sent : '{}') as Record<string, unknown>;

    expect(body.parse_mode).toBe('HTML');
    expect(body.chat_id).toBe('-100');
    expect(body.link_preview_options).toEqual({ is_disabled: true });
  });

  it('calls a blocked bot or a dead chat permanent, so the caller stops retrying', async () => {
    /*
     * The distinction the whole retry policy rests on. A permanent failure means the stored
     * chat id is dead and the caller clears it; treating it as transient would fail
     * identically every day until somebody happened to read the logs.
     */
    const blocked = harnessFor(STORED_TOKEN);
    blocked.reply(403, { ok: false, error_code: 403, description: 'Forbidden: bot was blocked' });
    await expect(blocked.service.send('-100', 'hi')).resolves.toMatchObject({
      ok: false,
      permanent: true,
    });

    const gone = harnessFor(STORED_TOKEN);
    gone.reply(400, { ok: false, error_code: 400, description: 'Bad Request: chat not found' });
    await expect(gone.service.send('-100', 'hi')).resolves.toMatchObject({ permanent: true });

    const deactivated = harnessFor(STORED_TOKEN);
    deactivated.reply(400, { ok: false, description: 'Forbidden: user is deactivated' });
    await expect(deactivated.service.send('-100', 'hi')).resolves.toMatchObject({
      permanent: true,
    });
  });

  it('calls everything else transient, because it may work tomorrow', async () => {
    const rateLimited = harnessFor(STORED_TOKEN);
    rateLimited.reply(429, { ok: false, error_code: 429, description: 'Too Many Requests' });
    await expect(rateLimited.service.send('-100', 'hi')).resolves.toMatchObject({
      ok: false,
      permanent: false,
    });

    // A network failure says nothing about the chat at all.
    const offline = harnessFor(STORED_TOKEN);
    offline.fail('getaddrinfo ENOTFOUND api.telegram.org');
    await expect(offline.service.send('-100', 'hi')).resolves.toMatchObject({
      ok: false,
      permanent: false,
      reason: expect.stringContaining('ENOTFOUND') as unknown as string,
    });
  });

  it('refuses without a bot rather than throwing, and does not call out', async () => {
    const { service, calls } = harnessFor(null, undefined);

    await expect(service.send('-100', 'hi')).resolves.toMatchObject({
      ok: false,
      permanent: false,
    });
    expect(calls).toHaveLength(0);
  });

  it('never puts the bot token in the reason a caller may log', async () => {
    /*
     * The token can message every employee who has connected a chat. It belongs in the URL
     * and nowhere else -- a failure reason is written to the logs and, for the leave group,
     * stored on the row.
     */
    const { service } = harnessFor(STORED_TOKEN);
    const harness = harnessFor(STORED_TOKEN);

    harness.reply(400, { ok: false, description: 'Bad Request: message text is empty' });

    const result = await harness.service.send('-100', '');

    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain(STORED_TOKEN);
    expect(await service.isConfigured()).toBe(true);
  });
});

/** The JSON body of the n-th call to Telegram. */
function bodyOf(index: number): Record<string, unknown> {
  const sent = vi.mocked(fetch).mock.calls[index]?.[1]?.body;

  return JSON.parse(typeof sent === 'string' ? sent : '{}') as Record<string, unknown>;
}

describe('reading updates', () => {
  it('asks for join requests and membership changes as well as messages', async () => {
    const { reply, service } = harnessFor(STORED_TOKEN);
    reply(200, { ok: true, result: [] });

    await service.updates(0);

    expect(bodyOf(0).allowed_updates).toEqual(['message', 'chat_join_request', 'chat_member']);
  });

  it('reads a join request, with the link it came through and no chat to answer in', async () => {
    const { reply, service } = harnessFor(STORED_TOKEN);
    reply(200, {
      ok: true,
      result: [
        {
          update_id: 5,
          chat_join_request: {
            chat: { id: -100123 },
            from: { id: 555 },
            invite_link: { invite_link: 'https://t.me/+abc' },
          },
        },
      ],
    });

    const [update] = await service.updates(0);

    expect(update).toMatchObject({
      updateId: 5,
      // Empty, so the message handler never mistakes it for something said to the bot.
      chatId: '',
      joinRequest: { chatId: '-100123', userId: '555', inviteLink: 'https://t.me/+abc' },
    });
  });

  it.each([
    ['member', undefined, true],
    ['administrator', undefined, true],
    ['restricted', true, true],
    ['restricted', false, false],
    ['left', undefined, false],
    ['kicked', undefined, false],
  ] as const)('reads a %s membership change correctly', async (status, isMember, expected) => {
    const { reply, service } = harnessFor(STORED_TOKEN);
    reply(200, {
      ok: true,
      result: [
        {
          update_id: 6,
          chat_member: {
            chat: { id: -100123 },
            new_chat_member: { status, is_member: isMember, user: { id: 555 } },
          },
        },
      ],
    });

    const [update] = await service.updates(0);

    expect(update?.memberChange).toEqual({ chatId: '-100123', userId: '555', isMember: expected });
  });
});

describe('invite links', () => {
  it('creates a join-request link named for the person, which expires', async () => {
    const { reply, service } = harnessFor(STORED_TOKEN);
    reply(200, { ok: true, result: { invite_link: 'https://t.me/+fresh' } });
    const expiresAt = new Date('2026-10-10T00:00:00Z');

    const result = await service.createInviteLink(
      '-100',
      'Somebody With A Very Long Name Indeed',
      expiresAt,
    );

    expect(result).toEqual({ ok: true, inviteLink: 'https://t.me/+fresh', expiresAt });
    expect(bodyOf(0)).toMatchObject({
      chat_id: '-100',
      creates_join_request: true,
      expire_date: Math.floor(expiresAt.getTime() / 1000),
    });
    // Telegram's limit on a link's name.
    expect(String(bodyOf(0).name)).toHaveLength(32);
  });

  it("returns Telegram's reason when it refuses, which is what tells an admin to fix it", async () => {
    const { reply, service } = harnessFor(STORED_TOKEN);
    reply(400, { ok: false, description: 'Bad Request: not enough rights' });

    await expect(service.createInviteLink('-100', 'John', new Date())).resolves.toEqual({
      ok: false,
      reason: 'Bad Request: not enough rights',
    });
  });

  it('never returns the token in a reason, even when the network fails', async () => {
    const { fail, service } = harnessFor(STORED_TOKEN);
    fail(`connect ECONNREFUSED https://api.telegram.org/bot${STORED_TOKEN}/createChatInviteLink`);

    const result = await service.createInviteLink('-100', 'John', new Date());

    expect(JSON.stringify(result)).not.toContain(STORED_TOKEN);
  });

  it('counts a request somebody already answered as approved', async () => {
    const { reply, service } = harnessFor(STORED_TOKEN);
    reply(400, { ok: false, description: 'Bad Request: HIDE_REQUESTER_MISSING' });

    await expect(service.approveJoinRequest('-100', '555')).resolves.toBe(true);
  });

  it('reports any other refusal to approve', async () => {
    const { reply, service } = harnessFor(STORED_TOKEN);
    reply(400, { ok: false, description: 'Bad Request: not enough rights' });

    await expect(service.approveJoinRequest('-100', '555')).resolves.toBe(false);
  });
});

describe('membership', () => {
  it('reads whether the bot may invite users', async () => {
    const { reply, service } = harnessFor(STORED_TOKEN);
    reply(200, { ok: true, result: { status: 'administrator', can_invite_users: true } });

    await expect(service.chatMember('-100', '1')).resolves.toEqual({
      status: 'administrator',
      isMember: true,
      canInviteUsers: true,
    });
  });

  it('answers null, never "not a member", when Telegram does not say', async () => {
    const { reply, service } = harnessFor(STORED_TOKEN);
    reply(400, { ok: false, description: 'Bad Request: chat not found' });

    await expect(service.chatMember('-100', '1')).resolves.toBeNull();
  });
});
