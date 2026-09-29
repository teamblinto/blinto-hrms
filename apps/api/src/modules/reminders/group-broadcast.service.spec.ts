import { AnnouncementCategory, AudienceScope } from '../../database/enums';
import type { SendResult } from '../telegram/telegram.service';
import { GroupBroadcastService } from './group-broadcast.service';

/** 12:00 in Dhaka: inside the working day, so the anniversary window is open. */
const NOW = new Date('2026-09-29T06:00:00Z');
const TODAY = '2026-09-29';

function announcementRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ann-1',
    title: 'Office closed',
    body: 'The office is closed today.',
    category: AnnouncementCategory.GENERAL,
    audienceScope: AudienceScope.ALL,
    publishAt: new Date(NOW.getTime() - 60_000),
    effectiveFrom: null,
    effectiveUntil: null,
    archivedAt: null,
    telegramPostedAt: null,
    ...overrides,
  };
}

function eventRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'evt-1',
    title: 'Town hall',
    description: null,
    startDate: '2026-10-02',
    endDate: '2026-10-02',
    startTime: null,
    endTime: null,
    location: null,
    visibilityScope: AudienceScope.ALL,
    cancelledAt: null,
    telegramPostedAt: null,
    createdAt: new Date(NOW.getTime() - 60_000),
    ...overrides,
  };
}

interface Setup {
  chatId?: string | null;
  configured?: boolean;
  send?: SendResult;
  announcement?: Record<string, unknown> | null;
  event?: Record<string, unknown> | null;
  /** Rows the claim update reports as changed: 1 wins the claim, 0 means somebody else did. */
  claimAffected?: number;
  colleagues?: Record<string, unknown>[];
  digestExists?: boolean;
}

function setup(options: Setup = {}) {
  const send = vi.fn(() => Promise.resolve(options.send ?? { ok: true, messageId: '42' }));
  const announcementUpdate = vi.fn((criteria: Record<string, unknown>, _changes?: unknown) =>
    Promise.resolve({
      affected: 'telegramPostedAt' in criteria ? (options.claimAffected ?? 1) : 1,
    }),
  );
  const eventUpdate = vi.fn((criteria: Record<string, unknown>, _changes?: unknown) =>
    Promise.resolve({
      affected: 'telegramPostedAt' in criteria ? (options.claimAffected ?? 1) : 1,
    }),
  );
  const disconnect = vi.fn(() => Promise.resolve());
  const digestInsert = vi.fn(() => Promise.resolve({ identifiers: [{ id: 'digest-1' }] }));
  const digestDelete = vi.fn(() => Promise.resolve());
  const digestUpdate = vi.fn(() => Promise.resolve());

  const service = new GroupBroadcastService(
    {
      findOne: () =>
        Promise.resolve(
          options.announcement === undefined ? announcementRow() : options.announcement,
        ),
      update: announcementUpdate,
      find: () => Promise.resolve([]),
    } as never,
    {
      findOne: () => Promise.resolve(options.event === undefined ? eventRow() : options.event),
      update: eventUpdate,
      find: () => Promise.resolve([]),
    } as never,
    { find: () => Promise.resolve(options.colleagues ?? []) } as never,
    {
      existsBy: () => Promise.resolve(options.digestExists ?? false),
      createQueryBuilder: () => ({
        insert: () => ({ values: () => ({ orIgnore: () => ({ execute: digestInsert }) }) }),
      }),
      update: digestUpdate,
      delete: digestDelete,
    } as never,
    {
      get: () =>
        Promise.resolve({
          telegramAnnouncementGroupChatId:
            options.chatId === undefined ? '-100200300' : options.chatId,
          timezone: 'Asia/Dhaka',
          organizationName: 'Blinto',
        }),
    } as never,
    { isConfigured: () => Promise.resolve(options.configured ?? true), send } as never,
    { disconnectAnnouncementGroup: disconnect } as never,
    {
      resolvePolicyVersion: () => Promise.resolve({ workStartTime: '09:00:00' }),
    } as never,
    { get: () => 'development' } as never,
  );

  return {
    service,
    send,
    announcementUpdate,
    eventUpdate,
    disconnect,
    digestInsert,
    digestDelete,
    digestUpdate,
  };
}

describe('posting an announcement to the group', () => {
  it('claims it, then sends it to the configured group', async () => {
    const { announcementUpdate, send, service } = setup();

    await expect(service.postAnnouncement('ann-1', NOW)).resolves.toBe(true);

    // The claim is conditional on the column still being empty, which is the whole guard.
    const [criteria, changes] = announcementUpdate.mock.calls[0] ?? [];
    expect(criteria?.id).toBe('ann-1');
    expect(criteria && 'telegramPostedAt' in criteria).toBe(true);
    expect(changes).toEqual({ telegramPostedAt: NOW });
    expect(send).toHaveBeenCalledWith('-100200300', expect.stringContaining('Office closed'));
  });

  it('sends nothing when another caller already claimed it', async () => {
    const { send, service } = setup({ claimAffected: 0 });

    await expect(service.postAnnouncement('ann-1', NOW)).resolves.toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('does nothing, and claims nothing, when no group is connected', async () => {
    const { announcementUpdate, send, service } = setup({ chatId: null });

    await expect(service.postAnnouncement('ann-1', NOW)).resolves.toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(announcementUpdate).not.toHaveBeenCalled();
  });

  it('does nothing when no bot is configured', async () => {
    const { send, service } = setup({ configured: false });

    await expect(service.postAnnouncement('ann-1', NOW)).resolves.toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps a departmental announcement out of the organisation-wide group', async () => {
    const { send, service } = setup({
      announcement: announcementRow({ audienceScope: AudienceScope.DEPARTMENT }),
    });

    await expect(service.postAnnouncement('ann-1', NOW)).resolves.toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('hands the claim back after a transient failure, for the next sweep to retry', async () => {
    const { announcementUpdate, disconnect, service } = setup({
      send: { ok: false, reason: 'ETIMEDOUT', permanent: false },
    });

    await expect(service.postAnnouncement('ann-1', NOW)).resolves.toBe(false);
    expect(announcementUpdate).toHaveBeenLastCalledWith(
      { id: 'ann-1' },
      { telegramPostedAt: null },
    );
    expect(disconnect).not.toHaveBeenCalled();
  });

  it('disconnects the group when Telegram says the bot can no longer post there', async () => {
    const { announcementUpdate, disconnect, service } = setup({
      send: { ok: false, reason: 'Forbidden: bot was kicked', permanent: true },
    });

    await expect(service.postAnnouncement('ann-1', NOW)).resolves.toBe(false);
    expect(disconnect).toHaveBeenCalledOnce();
    // The claim stays: there is nothing left to retry into.
    expect(announcementUpdate).toHaveBeenCalledTimes(1);
  });

  it('never lets a failure reach the code that published the announcement', async () => {
    const { service } = setup();
    vi.spyOn(service, 'postAnnouncement').mockRejectedValue(new Error('database gone'));

    await expect(
      service.onAnnouncementPublished({
        announcementId: 'ann-1',
        title: 'Office closed',
        summary: '',
        audienceScope: AudienceScope.ALL,
        departmentId: null,
        actorUserId: 'user-1',
      }),
    ).resolves.toBeUndefined();
  });
});

describe('posting a company event to the group', () => {
  it('posts a new organisation-wide event once', async () => {
    const { send, service } = setup();

    await expect(service.postEvent('evt-1', NOW)).resolves.toBe(true);
    expect(send).toHaveBeenCalledWith('-100200300', expect.stringContaining('Town hall'));
  });

  it('skips a past event', async () => {
    const { send, service } = setup({
      event: eventRow({ startDate: '2026-09-01', endDate: '2026-09-01' }),
    });

    await expect(service.postEvent('evt-1', NOW)).resolves.toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('never lets a failure reach the code that created the event', async () => {
    const { service } = setup();
    vi.spyOn(service, 'postEvent').mockRejectedValue(new Error('boom'));

    await expect(
      service.onEventCreated({
        eventId: 'evt-1',
        title: 'Town hall',
        startDate: '2026-10-02',
        visibilityScope: AudienceScope.ALL,
        departmentId: null,
        actorUserId: 'user-1',
      }),
    ).resolves.toBeUndefined();
  });
});

describe('work anniversaries', () => {
  const colleagues = [
    { id: 'u-1', firstName: 'Rafsan', lastName: 'Ahmed', joinedOn: '2023-09-29' },
    { id: 'u-2', firstName: 'Nadia', lastName: 'Karim', joinedOn: '2024-03-01' },
  ];

  it('posts today’s anniversaries once, and records that they went out', async () => {
    const { digestInsert, digestUpdate, send, service } = setup({ colleagues });

    await expect(service.postAnniversaries(NOW)).resolves.toBe(true);
    expect(digestInsert).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith(
      '-100200300',
      expect.stringContaining('<b>Rafsan Ahmed</b> on their 3rd work anniversary'),
    );
    expect(digestUpdate).toHaveBeenCalledWith(
      { id: 'digest-1' },
      expect.objectContaining({ externalMessageId: '42' }),
    );
  });

  it('does not post a second time on the same day', async () => {
    const { send, service } = setup({ colleagues, digestExists: true });

    await expect(service.postAnniversaries(NOW)).resolves.toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('claims nothing on a day with nobody to congratulate', async () => {
    const { digestInsert, service } = setup({ colleagues: [colleagues[1] ?? {}] });

    await expect(service.postAnniversaries(NOW)).resolves.toBe(false);
    expect(digestInsert).not.toHaveBeenCalled();
  });

  it('waits for the working day to start', async () => {
    const { send, service } = setup({ colleagues });
    // 02:00 in Dhaka.
    const night = new Date('2026-09-28T20:00:00Z');

    await expect(service.postAnniversaries(night)).resolves.toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('releases the day after a transient failure, so a later pass retries it', async () => {
    const { digestDelete, service } = setup({
      colleagues,
      send: { ok: false, reason: 'ECONNRESET', permanent: false },
    });

    await expect(service.postAnniversaries(NOW)).resolves.toBe(false);
    expect(digestDelete).toHaveBeenCalledWith({ id: 'digest-1' });
  });

  it('reads the date as the organisation’s', () => {
    // A guard for the fixture: NOW is the 29th in Dhaka, which the rest of this file assumes.
    expect(new Date(NOW).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })).toBe(TODAY);
  });
});
