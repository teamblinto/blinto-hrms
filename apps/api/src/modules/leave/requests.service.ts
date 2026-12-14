import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  type Actor,
  canApplyLeave,
  canAskReview,
  canViewLeaveRequest,
  canWithdrawLeave,
  canViewPersonRecords,
  formRequest,
  noApproval,
  reqDays,
  yearOf,
} from '@repo/domain';
import type { LeaveRequestItem, SubmitLeaveResponse } from '@repo/types';
import { DataSource, type EntityManager, IsNull } from 'typeorm';

import { lockPerson } from '../../common/locks';
import { FORBIDDEN, NOT_FOUND } from '../../common/actor';
import { LeaveRequestEntity, type UserEntity } from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { subjectOf } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { DraftsService } from './drafts.service';
import type { LeaveDraftDto } from './dto/leave.dto';
import { normalizeForm } from './form';
import { invalid, LEAVE_STARTED, LEAVE_STATE_CHANGED, REQUIRED, transition } from './leave-tx';
import { sendTo } from './preview.service';
import { RolloverService } from './rollover.service';
import { ViewsService } from './views.service';
import { isActiveUser, WorldService } from './world.service';

/** A non-draft request the actor may view, with its requester; else 404 (§3.4). */
export async function viewable(
  manager: EntityManager,
  actor: Actor,
  id: string,
): Promise<{ e: LeaveRequestEntity; requester: UserEntity }> {
  const e = await manager
    .getRepository(LeaveRequestEntity)
    .findOne({ where: { id }, relations: { user: { department: true } } });
  const requester = e?.user;

  if (
    !e ||
    !requester ||
    e.status === 'DRAFT' ||
    !canViewLeaveRequest(actor, e, subjectOf(requester))
  ) {
    throw new NotFoundException(NOT_FOUND);
  }
  return { e, requester };
}

/** Submission and the requester's own actions (SPEC §7.11). */
@Injectable()
export class RequestsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly worlds: WorldService,
    private readonly views: ViewsService,
    private readonly drafts: DraftsService,
    private readonly rollover: RolloverService,
    private readonly audit: AuditService,
    private readonly settings: OrganizationSettingsService,
  ) {}

  async submit(actor: Actor, input: LeaveDraftDto): Promise<SubmitLeaveResponse> {
    if (!canApplyLeave(actor)) throw new ForbiddenException(FORBIDDEN);
    const released: string[] = [];

    const outcome = await this.dataSource.transaction(async (manager) => {
      await lockPerson(manager, actor.id);
      const world = await this.worlds.load(manager);
      const user = world.users.get(actor.id)!;
      const d = normalizeForm(user, input);
      const missing = Object.fromEntries(
        (['type', 'from', 'to', 'reason'] as const).filter((k) => !d[k]).map((k) => [k, REQUIRED]),
      );
      if (!d.type || !d.from || !d.to || !d.reason) throw invalid(missing);
      if (d.to < d.from) throw invalid({ to: 'End date must be on or after the start date.' });
      const days = reqDays({ from: d.from, to: d.to, half: d.half }, world.holidays);
      if (d.type !== 'MATERNITY' && !days) {
        throw invalid({ from: 'These dates are all weekends or public holidays.' });
      }

      const auto = noApproval(
        world,
        formRequest(world, { ...d, type: d.type, from: d.from, to: d.to, userId: actor.id }),
      );
      const route = sendTo(world, user);
      const draft = await this.drafts.find(manager, actor.id);
      const repo = manager.getRepository(LeaveRequestEntity);
      if (draft) await repo.delete({ id: draft.id, status: 'DRAFT' });
      const attachmentFileId = await this.drafts.link(
        manager,
        actor,
        draft?.attachmentFileId,
        d.attachmentFileId,
        'LEAVE_ATTACHMENT',
        released,
      );
      const certificateFileId = await this.drafts.link(
        manager,
        actor,
        draft?.certificateFileId,
        d.certificateFileId,
        'MEDICAL_CERTIFICATE',
        released,
      );
      const row = await repo.save(
        repo.create({
          userId: actor.id,
          leaveType: d.type,
          leaveYear: yearOf(d.from),
          startDate: d.from,
          endDate: d.to,
          half: d.half,
          requestedDays: days,
          urgency: d.urgency,
          reason: d.reason,
          handover: d.handover || null,
          attachmentFileId,
          certificateFileId,
          status: auto ? 'APPROVED' : route.status,
          appliedOn: world.today,
          autoApproved: auto,
          finalAt: auto ? new Date() : null,
          rulesVersionId: auto ? world.version.id : null,
        }),
      );
      const values = {
        type: d.type,
        from: d.from,
        to: d.to,
        half: d.half,
        days,
        status: row.status,
      };
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'LEAVE_SUBMITTED',
          entityType: 'leave_request',
          entityId: row.id,
          newValues: values,
        },
        manager,
      );
      if (auto) {
        await this.audit.record(
          {
            actorUserId: null,
            action: 'LEAVE_AUTO_APPROVED',
            entityType: 'leave_request',
            entityId: row.id,
            newValues: { status: 'APPROVED' },
          },
          manager,
        );
        if (row.leaveYear < yearOf(world.today))
          await this.rollover.recompute(manager, actor.id, row.leaveYear);
      }
      return { id: row.id, auto, sentTo: route.to };
    });
    await this.drafts.release(released);

    return {
      request: await this.itemFor(actor, outcome.id),
      autoApproved: outcome.auto,
      sentTo: outcome.sentTo,
    };
  }

  /**
   * Own pending or approved leave → WITHDRAWN, until its first day (leave.js:61-62, app.js:103).
   * Balances, scores and attendance read only live statuses, so they follow without a write.
   */
  withdraw(actor: Actor, id: string): Promise<LeaveRequestItem> {
    return this.own(actor, id, async (manager, e) => {
      const today = await this.settings.today();
      if (!canWithdrawLeave(actor, { userId: e.userId, status: e.status, from: today }, today))
        throw new ConflictException(LEAVE_STATE_CHANGED);
      if (e.startDate < today) throw new ConflictException(LEAVE_STARTED);
      await transition(
        manager,
        { id, status: e.status },
        { status: 'WITHDRAWN', withdrawnAt: new Date() },
      );
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'LEAVE_WITHDRAWN',
          entityType: 'leave_request',
          entityId: id,
          oldValues: { status: e.status },
          newValues: { status: 'WITHDRAWN' },
        },
        manager,
      );
    });
  }

  /** "Ask for review" on an own rejected request: once, and again after a reopen (leave.js:76). */
  askReview(actor: Actor, id: string): Promise<LeaveRequestItem> {
    return this.own(actor, id, async (manager, e) => {
      if (!canAskReview(actor, e)) throw new ConflictException(LEAVE_STATE_CHANGED);
      await transition(
        manager,
        { id, status: 'REJECTED', reviewState: e.reviewState ?? IsNull() },
        { reviewState: 'REQUESTED' },
      );
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'LEAVE_REVIEW_REQUESTED',
          entityType: 'leave_request',
          entityId: id,
          newValues: { reviewState: 'REQUESTED' },
        },
        manager,
      );
    });
  }

  /** One person's non-draft history, newest `from` first (`canViewPersonRecords`). */
  async history(actor: Actor, userId: string): Promise<LeaveRequestItem[]> {
    const world = await this.worlds.load();
    const user = world.users.get(userId);
    if (!user || !isActiveUser(user)) throw new NotFoundException(NOT_FOUND);
    if (!canViewPersonRecords(actor, subjectOf(user))) throw new ForbiddenException(FORBIDDEN);
    const list = [...world.entities.values()]
      .filter((e) => e.userId === userId)
      .sort((a, b) => b.startDate.localeCompare(a.startDate));

    return this.views.items(world, actor, list);
  }

  async itemFor(actor: Actor, id: string): Promise<LeaveRequestItem> {
    const world = await this.worlds.load();
    return this.views.item1(world, actor, world.entities.get(id)!);
  }

  private async own(
    actor: Actor,
    id: string,
    act: (manager: EntityManager, e: LeaveRequestEntity) => Promise<void>,
  ): Promise<LeaveRequestItem> {
    await this.dataSource.transaction(async (manager) => {
      // L11: lock before reading, so a decision committing meanwhile is seen (no spurious 409).
      // Only own requests pass, so the actor's lock is the requester's.
      await lockPerson(manager, actor.id);
      const { e } = await viewable(manager, actor, id);
      if (e.userId !== actor.id) throw new ForbiddenException(FORBIDDEN);
      await act(manager, e);
    });
    return this.itemFor(actor, id);
  }
}
