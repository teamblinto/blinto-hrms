import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { SaveOnboardingInput, TeamGroupStatus } from '@repo/types';
import { FindOperator } from 'typeorm';

import { OnboardingDocumentEntity, OnboardingEntity } from '../../database/entities';
import { UserStatus } from '../../database/enums';
import { AuditAction } from '../audit/audit.service';
import { onboardingItems, OnboardingService } from './onboarding.service';

type Row = Record<string, unknown>;

function satisfies(actual: unknown, expected: unknown): boolean {
  if (expected instanceof FindOperator) {
    switch (expected.type) {
      case 'isNull':
        return actual === null || actual === undefined;
      case 'in':
        return Array.isArray(expected.value) && expected.value.includes(actual);
      default:
        throw new Error(`Operator ${expected.type} is not faked`);
    }
  }

  return actual === expected;
}

function matches(row: Row, where: Row | undefined): boolean {
  return Object.entries(where ?? {}).every(([key, value]) => satisfies(row[key], value));
}

function fakeRepository(rows: Row[], prefix: string) {
  let sequence = 0;

  return {
    rows,
    findOne: vi.fn(({ where }: { where?: Row }) =>
      Promise.resolve(rows.find((row) => matches(row, where)) ?? null),
    ),
    find: vi.fn(({ order, where }: { where?: Row; order?: Row } = {}) => {
      const found = rows.filter((row) => matches(row, where));

      return Promise.resolve(
        order?.position
          ? [...found].sort((a, b) => (a.position as number) - (b.position as number))
          : found,
      );
    }),
    create: vi.fn((values: Row) => ({ ...values })),
    save: vi.fn((entity: Row) => {
      sequence += 1;
      const saved = { id: `${prefix}-${String(sequence)}`, createdAt: new Date(), ...entity };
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
    delete: vi.fn((where: Row) => {
      const before = rows.length;
      const kept = rows.filter((row) => !matches(row, where));
      rows.splice(0, rows.length, ...kept);
      return Promise.resolve({ affected: before - kept.length });
    }),
  };
}

const JOINED: TeamGroupStatus = {
  state: 'JOINED',
  groupTitle: 'Blinto Team',
  inviteLink: null,
  inviteExpiresAt: null,
  joinedAt: '2026-10-01T04:00:00.000Z',
};

interface Setup {
  onboardings?: Row[];
  documents?: Row[];
  userStatus?: string;
  telegramChatId?: string | null;
  telegramConfigured?: boolean;
  teamGroup?: TeamGroupStatus;
  userMissing?: boolean;
}

function setup(options: Setup = {}) {
  const onboardings = fakeRepository(options.onboardings ?? [], 'onb');
  const documents = fakeRepository(options.documents ?? [], 'doc');
  const user = {
    id: 'john',
    firstName: 'John',
    lastName: 'Doe',
    status: options.userStatus ?? UserStatus.ACTIVE,
    telegramChatId: options.telegramChatId === undefined ? '555' : options.telegramChatId,
    telegramLinkedAt: new Date('2026-10-01T03:00:00Z'),
  };
  const users = {
    findOne: vi.fn(() => Promise.resolve(options.userMissing ? null : user)),
  };
  const manager = {
    transaction: vi.fn((work: (manager: unknown) => Promise<unknown>) =>
      work({
        getRepository: (entity: unknown) =>
          entity === OnboardingEntity
            ? onboardings
            : entity === OnboardingDocumentEntity
              ? documents
              : null,
      }),
    ),
  };
  const audit = { record: vi.fn(() => Promise.resolve()) };
  const teamGroup = { status: vi.fn(() => Promise.resolve(options.teamGroup ?? JOINED)) };
  const telegram = {
    isConfigured: vi.fn(() => Promise.resolve(options.telegramConfigured ?? true)),
  };

  const service = new OnboardingService(
    Object.assign(onboardings, { manager }) as never,
    documents as never,
    users as never,
    teamGroup as never,
    telegram as never,
    audit as never,
  );

  return { audit, documents, onboardings, service };
}

function onboardingRow(overrides: Row = {}): Row {
  return {
    id: 'onb-existing',
    userId: 'john',
    documentsNotRequired: false,
    giftStatus: 'NOT_HANDED_OVER',
    giftUpdatedAt: null,
    giftUpdatedBy: null,
    completedAt: null,
    completedBy: null,
    createdBy: { firstName: 'Hana', lastName: 'Rahman' },
    createdAt: new Date('2026-10-01T00:00:00Z'),
    ...overrides,
  };
}

function save(overrides: Partial<SaveOnboardingInput> = {}): SaveOnboardingInput {
  return {
    documentsNotRequired: false,
    documents: [
      { name: 'National ID', submitted: false },
      { name: 'Signed contract', submitted: true },
    ],
    giftStatus: 'NOT_HANDED_OVER',
    ...overrides,
  };
}

describe('the checklist', () => {
  const base = {
    onboarding: {
      giftStatus: 'NOT_HANDED_OVER' as const,
      giftUpdatedAt: null,
      giftUpdatedBy: null,
    },
    documents: [],
    user: { telegramChatId: null, telegramLinkedAt: null },
    telegramAvailable: true,
    teamGroup: { state: 'NOT_CONNECTED' as const, joinedAt: null, groupTitle: 'Blinto Team' },
  };

  it('lists the documents, the gift and the two Telegram steps, in that order', () => {
    const items = onboardingItems({
      ...base,
      documents: [{ id: 'd1', name: 'NID', submittedAt: null, submittedBy: null }],
    });

    expect(items.map((item) => item.key)).toEqual([
      'document:d1',
      'gift',
      'telegram-connected',
      'telegram-group',
    ]);
    expect(items.find((item) => item.key === 'telegram-group')?.label).toBe('Join Blinto Team');
  });

  it.each([
    ['HANDED_OVER', 'DONE'],
    ['NOT_HANDED_OVER', 'PENDING'],
    ['NOT_APPLICABLE', 'NOT_APPLICABLE'],
  ] as const)('reads a gift that is %s as %s', (giftStatus, state) => {
    const items = onboardingItems({ ...base, onboarding: { ...base.onboarding, giftStatus } });

    expect(items.find((item) => item.kind === 'GIFT')?.state).toBe(state);
  });

  it('ticks the Telegram steps from the account and the group', () => {
    const items = onboardingItems({
      ...base,
      user: { telegramChatId: '555', telegramLinkedAt: new Date() },
      teamGroup: { state: 'JOINED', joinedAt: '2026-10-01T00:00:00Z', groupTitle: 'Team' },
    });

    expect(items.filter((item) => item.kind !== 'DOCUMENT' && item.kind !== 'GIFT')).toEqual([
      expect.objectContaining({ state: 'DONE' }),
      expect.objectContaining({ state: 'DONE', completedAt: '2026-10-01T00:00:00Z' }),
    ]);
  });

  it('treats the group as not applicable when none is set up', () => {
    const items = onboardingItems({
      ...base,
      teamGroup: { state: 'NOT_CONFIGURED', joinedAt: null, groupTitle: null },
    });

    expect(items.at(-1)?.state).toBe('NOT_APPLICABLE');
  });

  it('treats both Telegram steps as not applicable when no bot exists to connect to', () => {
    const items = onboardingItems({ ...base, telegramAvailable: false });

    expect(items.slice(-2).map((item) => item.state)).toEqual(['NOT_APPLICABLE', 'NOT_APPLICABLE']);
  });
});

describe('setting up onboarding', () => {
  it('creates the checklist, records who ticked what, and audits it in the transaction', async () => {
    const { audit, documents, onboardings, service } = setup({
      teamGroup: { ...JOINED, state: 'NOT_INVITED' },
    });

    const view = await service.save('john', save(), 'hr-1');

    expect(onboardings.rows).toEqual([
      expect.objectContaining({ userId: 'john', createdById: 'hr-1', giftUpdatedById: 'hr-1' }),
    ]);
    expect(documents.rows).toEqual([
      expect.objectContaining({ name: 'National ID', position: 0, submittedAt: null }),
      expect.objectContaining({ name: 'Signed contract', position: 1, submittedById: 'hr-1' }),
    ]);
    expect(view.status).toBe('IN_PROGRESS');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: AuditAction.ONBOARDING_STARTED, entityId: 'john' }),
      expect.anything(),
    );
  });

  it('refuses documents alongside "None"', async () => {
    const { service } = setup();

    await expect(
      service.save('john', save({ documentsNotRequired: true }), 'hr-1'),
    ).rejects.toThrow(BadRequestException);
  });

  it('refuses the same document twice, whatever its case and spacing', async () => {
    const { service } = setup();

    await expect(
      service.save(
        'john',
        save({
          documents: [
            { name: 'NID', submitted: false },
            { name: ' nid ', submitted: false },
          ],
        }),
        'hr-1',
      ),
    ).rejects.toThrow(/listed twice/);
  });

  it('refuses a document id that belongs to somebody else', async () => {
    const { service } = setup({ onboardings: [onboardingRow()] });

    await expect(
      service.save(
        'john',
        save({ documents: [{ id: 'not-ours', name: 'NID', submitted: false }] }),
        'hr-1',
      ),
    ).rejects.toThrow(/no longer exists/);
  });

  it('refuses a signup nobody has approved yet', async () => {
    const { service } = setup({ userStatus: UserStatus.PENDING });

    await expect(service.save('john', save(), 'hr-1')).rejects.toThrow(/Approve this signup/);
  });

  it('refuses somebody who does not exist', async () => {
    const { service } = setup({ userMissing: true });

    await expect(service.save('john', save(), 'hr-1')).rejects.toThrow(NotFoundException);
  });

  it('keeps, renames, ticks, unticks and removes documents to match the list', async () => {
    const ticked = new Date('2026-10-02T00:00:00Z');
    const { documents, service } = setup({
      onboardings: [onboardingRow()],
      documents: [
        { id: 'd1', onboardingId: 'onb-existing', name: 'NID', position: 0, submittedAt: null },
        {
          id: 'd2',
          onboardingId: 'onb-existing',
          name: 'Contract',
          position: 1,
          submittedAt: ticked,
          submittedById: 'hr-0',
        },
        { id: 'd3', onboardingId: 'onb-existing', name: 'Photo', position: 2, submittedAt: null },
      ],
    });

    await service.save(
      'john',
      save({
        documents: [
          { id: 'd2', name: 'Signed contract', submitted: false },
          { id: 'd1', name: 'NID', submitted: true },
        ],
      }),
      'hr-1',
    );

    expect(documents.rows.map((row) => row.id)).toEqual(['d1', 'd2']);
    expect(documents.rows.find((row) => row.id === 'd1')).toMatchObject({
      position: 1,
      submittedById: 'hr-1',
    });
    expect(documents.rows.find((row) => row.id === 'd2')).toMatchObject({
      name: 'Signed contract',
      position: 0,
      submittedAt: null,
      submittedById: null,
    });
  });

  it('records who changed the gift, only when it changes', async () => {
    const { onboardings, service } = setup({
      onboardings: [onboardingRow({ giftUpdatedById: 'hr-0' })],
    });

    await service.save('john', save({ giftStatus: 'NOT_HANDED_OVER' }), 'hr-1');
    expect(onboardings.rows[0]?.giftUpdatedById).toBe('hr-0');

    await service.save('john', save({ giftStatus: 'HANDED_OVER' }), 'hr-1');
    expect(onboardings.rows[0]?.giftUpdatedById).toBe('hr-1');
  });
});

describe('completing', () => {
  it('completes by itself once every line is done or not applicable', async () => {
    const { audit, onboardings, service } = setup({
      onboardings: [onboardingRow({ documentsNotRequired: true, giftStatus: 'NOT_APPLICABLE' })],
    });

    const view = await service.forUser('john');

    expect(view?.status).toBe('COMPLETED');
    expect(view?.completedByName).toBeNull();
    expect(onboardings.rows[0]?.completedAt).toBeInstanceOf(Date);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: AuditAction.ONBOARDING_COMPLETED, actorUserId: null }),
    );
  });

  it('stays in progress while anything is pending', async () => {
    const { service } = setup({
      onboardings: [onboardingRow({ documentsNotRequired: true })],
    });

    const view = await service.forUser('john');

    expect(view?.status).toBe('IN_PROGRESS');
    expect(view).toMatchObject({ doneCount: 2, totalCount: 3 });
  });

  it('stays complete once complete, even if a step later undoes itself', async () => {
    const { service } = setup({
      onboardings: [onboardingRow({ completedAt: new Date('2026-10-03T00:00:00Z') })],
      telegramChatId: null,
      teamGroup: { ...JOINED, state: 'LEFT' },
    });

    expect((await service.forUser('john'))?.status).toBe('COMPLETED');
  });

  it('lets HR close it early, naming them', async () => {
    const { onboardings, service } = setup({ onboardings: [onboardingRow()] });

    await service.complete('john', 'hr-1');

    expect(onboardings.rows[0]).toMatchObject({ completedById: 'hr-1' });
  });

  it('reopens while something is outstanding', async () => {
    const { onboardings, service } = setup({
      onboardings: [onboardingRow({ completedAt: new Date(), completedById: 'hr-1' })],
    });

    const view = await service.reopen('john', 'hr-1');

    expect(view.status).toBe('IN_PROGRESS');
    expect(onboardings.rows[0]?.completedAt).toBeNull();
  });

  it('refuses to reopen when it would complete again straight away', async () => {
    const { service } = setup({
      onboardings: [
        onboardingRow({
          completedAt: new Date(),
          documentsNotRequired: true,
          giftStatus: 'HANDED_OVER',
        }),
      ],
    });

    await expect(service.reopen('john', 'hr-1')).rejects.toThrow(ConflictException);
  });

  it('has nothing to show for somebody who was never onboarded', async () => {
    const { service } = setup();

    await expect(service.forUser('john')).resolves.toBeNull();
    await expect(service.complete('john', 'hr-1')).rejects.toThrow(NotFoundException);
  });
});
