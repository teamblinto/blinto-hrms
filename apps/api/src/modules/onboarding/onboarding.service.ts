import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type {
  Onboarding,
  OnboardingItem,
  OnboardingSummary,
  SaveOnboardingInput,
  TeamGroupStatus,
} from '@repo/types';
import { In, IsNull, type Repository } from 'typeorm';

import { OnboardingDocumentEntity, OnboardingEntity, UserEntity } from '../../database/entities';
import { UserStatus } from '../../database/enums';
import { AuditAction, AuditService } from '../audit/audit.service';
import { TeamGroupService } from '../telegram/team-group.service';
import { TelegramService } from '../telegram/telegram.service';

function fullName(
  user: Pick<UserEntity, 'firstName' | 'lastName'> | null | undefined,
): string | null {
  return user ? `${user.firstName} ${user.lastName}`.trim() : null;
}

/** Whether a line counts towards completion: done, or not applicable to this person. */
function settled(item: OnboardingItem): boolean {
  return item.state !== 'PENDING';
}

/**
 * The checklist itself, worked out from what is stored and what is live.
 *
 * Pure, and exported for the tests: given the record, the employee and where they stand with
 * Telegram, the lines and their states follow without any further reading.
 */
export function onboardingItems(input: {
  onboarding: Pick<OnboardingEntity, 'giftStatus' | 'giftUpdatedAt' | 'giftUpdatedBy'>;
  documents: Pick<OnboardingDocumentEntity, 'id' | 'name' | 'submittedAt' | 'submittedBy'>[];
  user: Pick<UserEntity, 'telegramChatId' | 'telegramLinkedAt'>;
  /** False when no bot is configured: nobody can connect, so neither Telegram line applies. */
  telegramAvailable: boolean;
  teamGroup: Pick<TeamGroupStatus, 'state' | 'joinedAt' | 'groupTitle'>;
}): OnboardingItem[] {
  const { documents, onboarding, teamGroup, telegramAvailable, user } = input;
  const items: OnboardingItem[] = documents.map((document) => ({
    key: `document:${document.id}`,
    kind: 'DOCUMENT',
    label: document.name,
    state: document.submittedAt ? 'DONE' : 'PENDING',
    completedAt: document.submittedAt?.toISOString() ?? null,
    completedByName: document.submittedAt ? fullName(document.submittedBy) : null,
  }));

  items.push({
    key: 'gift',
    kind: 'GIFT',
    label: 'Welcome gift',
    state:
      onboarding.giftStatus === 'HANDED_OVER'
        ? 'DONE'
        : onboarding.giftStatus === 'NOT_APPLICABLE'
          ? 'NOT_APPLICABLE'
          : 'PENDING',
    completedAt:
      onboarding.giftStatus === 'HANDED_OVER'
        ? (onboarding.giftUpdatedAt?.toISOString() ?? null)
        : null,
    completedByName:
      onboarding.giftStatus === 'HANDED_OVER' ? fullName(onboarding.giftUpdatedBy) : null,
  });

  items.push({
    key: 'telegram-connected',
    kind: 'TELEGRAM_CONNECTED',
    label: 'Connect Telegram',
    state: !telegramAvailable ? 'NOT_APPLICABLE' : user.telegramChatId ? 'DONE' : 'PENDING',
    completedAt:
      telegramAvailable && user.telegramChatId
        ? (user.telegramLinkedAt?.toISOString() ?? null)
        : null,
    completedByName: null,
  });

  items.push({
    key: 'telegram-group',
    kind: 'TELEGRAM_GROUP',
    label: teamGroup.groupTitle ? `Join ${teamGroup.groupTitle}` : 'Join the team group',
    state:
      !telegramAvailable || teamGroup.state === 'NOT_CONFIGURED'
        ? 'NOT_APPLICABLE'
        : teamGroup.state === 'JOINED'
          ? 'DONE'
          : 'PENDING',
    completedAt: teamGroup.state === 'JOINED' ? teamGroup.joinedAt : null,
    completedByName: null,
  });

  return items;
}

/**
 * Onboarding a new employee: the checklist HR sets up, and the employee works through.
 *
 * HR enters the documents owed and the gift; the two Telegram lines tick themselves from the
 * employee's account and the team group. Completion is stamped the first time every line is
 * done or not applicable, and from then on onboarding stays complete -- HR may also close it
 * early, or reopen it while something is still outstanding.
 */
@Injectable()
export class OnboardingService {
  private readonly logger = new Logger(OnboardingService.name);

  constructor(
    @InjectRepository(OnboardingEntity)
    private readonly onboardings: Repository<OnboardingEntity>,
    @InjectRepository(OnboardingDocumentEntity)
    private readonly documents: Repository<OnboardingDocumentEntity>,
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    private readonly teamGroup: TeamGroupService,
    private readonly telegram: TelegramService,
    private readonly audit: AuditService,
  ) {}

  /** Somebody's onboarding, or null for anybody who never had one. */
  async forUser(userId: string): Promise<Onboarding | null> {
    const row = await this.load(userId);

    return row ? this.present(row) : null;
  }

  /**
   * Everybody still being onboarded, for the workforce screen.
   *
   * Former employees are left out: an onboarding nobody will finish is not a task.
   */
  async inProgress(): Promise<OnboardingSummary[]> {
    const rows = await this.onboardings.find({
      where: { completedAt: IsNull() },
      relations: { user: true },
      order: { createdAt: 'ASC' },
    });
    const summaries: OnboardingSummary[] = [];

    for (const row of rows) {
      if (!row.user) {
        continue;
      }

      const view = await this.forUser(row.userId);

      // `present` may just have completed it, as the last line ticked itself.
      if (view?.status !== 'IN_PROGRESS') {
        continue;
      }

      summaries.push({
        userId: row.userId,
        fullName: fullName(row.user) ?? '',
        employeeCode: row.user.employeeCode ?? null,
        avatarUrl: row.user.avatarUrl ?? null,
        doneCount: view.doneCount,
        totalCount: view.totalCount,
        startedAt: view.startedAt,
      });
    }

    return summaries;
  }

  /**
   * Starts or edits somebody's onboarding.
   *
   * The whole checklist each time. Documents with an id are kept and updated, documents
   * without one are added, and any not in the list are removed. Ticking a document records
   * who and when; unticking clears both. All of it, and its audit entry, in one transaction.
   */
  async save(userId: string, input: SaveOnboardingInput, actorUserId: string): Promise<Onboarding> {
    const user = await this.users.findOne({ where: { id: userId } });

    if (!user) {
      throw new NotFoundException('That employee does not exist.');
    }

    if (user.status === UserStatus.PENDING) {
      throw new BadRequestException(
        'Approve this signup first. Onboarding starts once somebody is an employee.',
      );
    }

    this.assertDocumentsMakeSense(input);

    const started = await this.onboardings.manager.transaction(async (manager) => {
      const onboardings = manager.getRepository(OnboardingEntity);
      const documents = manager.getRepository(OnboardingDocumentEntity);
      const now = new Date();

      let row = await onboardings.findOne({
        where: { userId },
        lock: { mode: 'pessimistic_write' },
      });
      const isNew = !row;

      if (!row) {
        row = await onboardings.save(
          onboardings.create({
            userId,
            documentsNotRequired: input.documentsNotRequired,
            giftStatus: input.giftStatus,
            giftUpdatedAt: now,
            giftUpdatedById: actorUserId,
            completedAt: null,
            completedById: null,
            createdById: actorUserId,
          }),
        );
      } else {
        const giftChanged = row.giftStatus !== input.giftStatus;

        await onboardings.update(
          { id: row.id },
          {
            documentsNotRequired: input.documentsNotRequired,
            giftStatus: input.giftStatus,
            ...(giftChanged ? { giftUpdatedAt: now, giftUpdatedById: actorUserId } : {}),
          },
        );
      }

      const changes = await this.reconcileDocuments(documents, row.id, input, actorUserId, now);

      await this.audit.record(
        {
          actorUserId,
          action: isNew ? AuditAction.ONBOARDING_STARTED : AuditAction.ONBOARDING_UPDATED,
          entityType: 'user',
          entityId: userId,
          newValues: {
            documentsNotRequired: input.documentsNotRequired,
            documents: input.documents.map((document) => ({
              name: document.name,
              submitted: document.submitted,
            })),
            giftStatus: input.giftStatus,
            ...changes,
          },
        },
        manager,
      );

      return isNew;
    });

    this.logger.log(`Onboarding ${started ? 'started' : 'updated'} for user ${userId}`);

    return this.required(userId);
  }

  /** HR closes onboarding by hand, with something still outstanding. */
  async complete(userId: string, actorUserId: string): Promise<Onboarding> {
    const row = await this.loadOrThrow(userId);

    if (!row.completedAt) {
      await this.onboardings.update(
        { id: row.id, completedAt: IsNull() },
        { completedAt: new Date(), completedById: actorUserId },
      );
      await this.audit.record({
        actorUserId,
        action: AuditAction.ONBOARDING_COMPLETED,
        entityType: 'user',
        entityId: userId,
        newValues: { manual: true },
      });
    }

    return this.required(userId);
  }

  /**
   * Opens a completed onboarding again.
   *
   * Refused while every line is already done, because it would complete again on the next
   * read and the button would appear to do nothing.
   */
  async reopen(userId: string, actorUserId: string): Promise<Onboarding> {
    const row = await this.loadOrThrow(userId);

    if (!row.completedAt) {
      return this.required(userId);
    }

    const { items } = await this.itemsFor(row);

    if (items.every(settled)) {
      throw new ConflictException({
        code: 'ONBOARDING_NOTHING_PENDING',
        message:
          'Everything on the checklist is done, so it would complete again straight away. Add a document or change the gift first.',
      });
    }

    await this.onboardings.update({ id: row.id }, { completedAt: null, completedById: null });
    await this.audit.record({
      actorUserId,
      action: AuditAction.ONBOARDING_REOPENED,
      entityType: 'user',
      entityId: userId,
    });

    return this.required(userId);
  }

  private async required(userId: string): Promise<Onboarding> {
    const view = await this.forUser(userId);

    if (!view) {
      throw new NotFoundException('This employee has no onboarding.');
    }

    return view;
  }

  private load(userId: string): Promise<OnboardingEntity | null> {
    return this.onboardings.findOne({
      where: { userId },
      relations: { createdBy: true, completedBy: true, giftUpdatedBy: true },
    });
  }

  private async loadOrThrow(userId: string): Promise<OnboardingEntity> {
    const row = await this.load(userId);

    if (!row) {
      throw new NotFoundException('This employee has no onboarding. Set it up first.');
    }

    return row;
  }

  private async itemsFor(row: OnboardingEntity): Promise<{
    items: OnboardingItem[];
    documents: OnboardingDocumentEntity[];
  }> {
    // With removed accounts, so HR can still read a former employee's record.
    const user = await this.users.findOne({ where: { id: row.userId }, withDeleted: true });
    const documents = await this.documents.find({
      where: { onboardingId: row.id },
      relations: { submittedBy: true },
      order: { position: 'ASC', createdAt: 'ASC' },
    });
    const telegramAvailable = await this.telegram.isConfigured();
    const teamGroup = await this.teamGroup.status(row.userId, false);

    return {
      documents,
      items: onboardingItems({
        onboarding: row,
        documents,
        user: user ?? { telegramChatId: null, telegramLinkedAt: null },
        telegramAvailable,
        teamGroup,
      }),
    };
  }

  /**
   * The record as both screens read it, completing it if the last line has just ticked.
   *
   * Stamped here, on the way out, because two of the lines tick themselves -- in Telegram,
   * where nothing calls this module -- and whoever looks next is the first to know. The
   * update is conditional on it still being open, so two readers at once stamp it once.
   */
  private async present(row: OnboardingEntity): Promise<Onboarding> {
    const { documents, items } = await this.itemsFor(row);
    const doneCount = items.filter(settled).length;
    let completedAt = row.completedAt;
    let completedByName = fullName(row.completedBy);

    if (!completedAt && items.every(settled)) {
      const stamp = new Date();
      const result = await this.onboardings.update(
        { id: row.id, completedAt: IsNull() },
        { completedAt: stamp, completedById: null },
      );

      if (result.affected) {
        completedAt = stamp;
        completedByName = null;
        await this.audit.record({
          actorUserId: null,
          action: AuditAction.ONBOARDING_COMPLETED,
          entityType: 'user',
          entityId: row.userId,
          newValues: { manual: false },
        });
      } else {
        // Somebody else completed it a moment ago; read what they wrote.
        const fresh = await this.load(row.userId);
        completedAt = fresh?.completedAt ?? stamp;
        completedByName = fullName(fresh?.completedBy);
      }
    }

    return {
      userId: row.userId,
      status: completedAt ? 'COMPLETED' : 'IN_PROGRESS',
      documentsNotRequired: row.documentsNotRequired,
      documents: documents.map((document) => ({
        id: document.id,
        name: document.name,
        submitted: document.submittedAt !== null,
        submittedAt: document.submittedAt?.toISOString() ?? null,
        submittedByName: fullName(document.submittedBy),
      })),
      giftStatus: row.giftStatus,
      items,
      doneCount,
      totalCount: items.length,
      startedAt: row.createdAt.toISOString(),
      startedByName: fullName(row.createdBy),
      completedAt: completedAt?.toISOString() ?? null,
      completedByName,
    };
  }

  /** Refuses a checklist that contradicts itself, with a sentence saying which way. */
  private assertDocumentsMakeSense(input: SaveOnboardingInput): void {
    if (input.documentsNotRequired && input.documents.length > 0) {
      throw new BadRequestException(
        'Documents are marked as not required, so the list must be empty. Remove them or untick "None".',
      );
    }

    const seen = new Set<string>();

    for (const document of input.documents) {
      const key = document.name.trim().toLocaleLowerCase();

      if (!key) {
        throw new BadRequestException('Every document needs a name.');
      }

      if (seen.has(key)) {
        throw new BadRequestException(`"${document.name.trim()}" is listed twice.`);
      }

      seen.add(key);
    }

    const ids = input.documents.flatMap((document) => (document.id ? [document.id] : []));

    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('The same document was sent twice.');
    }
  }

  /**
   * Makes the stored documents match the list sent, and says what changed for the audit.
   *
   * An id that does not belong to this onboarding is refused rather than ignored: it is
   * either a stale screen or somebody else's checklist, and quietly adding it as new would
   * hide both.
   */
  private async reconcileDocuments(
    documents: Repository<OnboardingDocumentEntity>,
    onboardingId: string,
    input: SaveOnboardingInput,
    actorUserId: string,
    now: Date,
  ): Promise<{ added: number; removed: number; ticked: number; unticked: number }> {
    const existing = await documents.find({ where: { onboardingId } });
    const byId = new Map(existing.map((document) => [document.id, document]));
    const kept = new Set<string>();
    const changes = { added: 0, removed: 0, ticked: 0, unticked: 0 };

    for (const [position, document] of input.documents.entries()) {
      const name = document.name.trim();

      if (document.id) {
        const current = byId.get(document.id);

        if (!current) {
          throw new BadRequestException(
            'One of the documents no longer exists. Reload the page and try again.',
          );
        }

        kept.add(current.id);
        const tick = document.submitted && !current.submittedAt;
        const untick = !document.submitted && current.submittedAt !== null;

        await documents.update(
          { id: current.id },
          {
            name,
            position,
            ...(tick ? { submittedAt: now, submittedById: actorUserId } : {}),
            ...(untick ? { submittedAt: null, submittedById: null } : {}),
          },
        );
        changes.ticked += tick ? 1 : 0;
        changes.unticked += untick ? 1 : 0;
        continue;
      }

      await documents.save(
        documents.create({
          onboardingId,
          name,
          position,
          submittedAt: document.submitted ? now : null,
          submittedById: document.submitted ? actorUserId : null,
        }),
      );
      changes.added += 1;
      changes.ticked += document.submitted ? 1 : 0;
    }

    const removed = existing.filter((document) => !kept.has(document.id)).map(({ id }) => id);

    if (removed.length > 0) {
      await documents.delete({ id: In(removed) });
      changes.removed = removed.length;
    }

    return changes;
  }
}
