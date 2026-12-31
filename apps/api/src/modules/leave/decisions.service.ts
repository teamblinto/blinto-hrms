import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  above,
  type Actor,
  canDecideLeave,
  canManage,
  isPendingStatus,
  openChecks,
  policyBreaks,
  yearOf,
} from '@repo/domain';
import type { LeaveRequestItem } from '@repo/types';
import { DataSource, type EntityManager, IsNull } from 'typeorm';

import { lockPerson } from '../../common/locks';
import { FORBIDDEN, NOT_FOUND } from '../../common/actor';
import type { LeaveRequestEntity, UserEntity } from '../../database/entities';
import { AuditService, type AuditAction } from '../audit/audit.service';
import { subjectOf } from '../core/directory.service';
import { FilesService } from '../files/files.service';
import type { ExcuseLeaveDto } from './dto/leave.dto';
import { invalid, LEAVE_STATE_CHANGED, REQUIRED, transition } from './leave-tx';
import { RequestsService, viewable } from './requests.service';
import { RolloverService } from './rollover.service';
import { reqOf } from './views.service';
import { isActiveUser, type World, WorldService } from './world.service';

interface Ctx {
  manager: EntityManager;
  world: World;
  e: LeaveRequestEntity;
  requester: UserEntity;
}

const stale = (): ConflictException => new ConflictException(LEAVE_STATE_CHANGED);

/** Approver actions: two-stage approval, reject, review outcome, excuse (SPEC §7.11-7.12). */
@Injectable()
export class DecisionsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly worlds: WorldService,
    private readonly requests: RequestsService,
    private readonly rollover: RolloverService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
  ) {}

  approve(
    actor: Actor,
    id: string,
    note: string | null,
    handoverConfirmed = false,
  ): Promise<LeaveRequestItem> {
    return this.act(actor, id, async ({ manager, world, e, requester }) => {
      this.mayDecide(actor, e, requester);
      if (e.status === 'PENDING_MANAGER' && !handoverConfirmed)
        throw invalid({ handoverConfirmed: 'Confirm the handover before you approve.' });
      if (openChecks(world, reqOf(world, e)).length && !note) throw invalid({ note: REQUIRED });
      const now = new Date();

      if (e.status === 'PENDING_MANAGER') {
        const managerNote = note ?? 'Approved by the line manager.';
        await transition(
          manager,
          { id, status: 'PENDING_MANAGER' },
          {
            status: 'PENDING_FINAL',
            managerId: actor.id,
            managerDecision: 'APPROVED',
            managerDecidedAt: now,
            managerNote,
            handoverConfirmedById: actor.id,
            handoverConfirmedAt: now,
          },
        );
        return this.log(manager, actor, 'LEAVE_MANAGER_APPROVED', e, {
          status: 'PENDING_FINAL',
          managerNote,
          handoverConfirmed: true,
        });
      }
      await transition(
        manager,
        { id, status: 'PENDING_FINAL' },
        {
          status: 'APPROVED',
          finalById: actor.id,
          finalAt: now,
          finalNote: note ?? null,
          rulesVersionId: world.version.id,
        },
      );
      await this.log(manager, actor, 'LEAVE_APPROVED', e, {
        status: 'APPROVED',
        finalNote: note ?? null,
      });
      if (e.leaveYear < yearOf(world.today))
        await this.rollover.recompute(manager, e.userId, e.leaveYear);
    });
  }

  reject(actor: Actor, id: string, reason: string): Promise<LeaveRequestItem> {
    return this.act(actor, id, async ({ manager, world, e, requester }) => {
      this.mayDecide(actor, e, requester);
      const now = new Date();

      if (e.status === 'PENDING_MANAGER') {
        await transition(
          manager,
          { id, status: 'PENDING_MANAGER' },
          {
            status: 'REJECTED',
            managerId: actor.id,
            managerDecision: 'REJECTED',
            managerDecidedAt: now,
            managerNote: reason,
            rulesVersionId: world.version.id,
          },
        );
        return this.log(manager, actor, 'LEAVE_MANAGER_REJECTED', e, {
          status: 'REJECTED',
          managerNote: reason,
        });
      }
      await transition(
        manager,
        { id, status: 'PENDING_FINAL' },
        {
          status: 'REJECTED',
          finalById: actor.id,
          finalAt: now,
          finalNote: reason,
          rulesVersionId: world.version.id,
        },
      );
      await this.log(manager, actor, 'LEAVE_REJECTED', e, {
        status: 'REJECTED',
        finalNote: reason,
      });
    });
  }

  /** "Keep rejected": closes a requested review. */
  keep(actor: Actor, id: string): Promise<LeaveRequestItem> {
    return this.act(actor, id, async ({ manager, e, requester }) => {
      this.reviewable(actor, e, requester);
      await transition(
        manager,
        { id, status: 'REJECTED', reviewState: 'REQUESTED' },
        { reviewState: 'KEPT' },
      );
      await this.log(manager, actor, 'LEAVE_REVIEW_KEPT', e, { reviewState: 'KEPT' });
    });
  }

  /** "Reopen request": back to the final decision; the earlier decision and note stay (app.js:95). */
  reopen(actor: Actor, id: string): Promise<LeaveRequestItem> {
    return this.act(actor, id, async ({ manager, e, requester }) => {
      this.reviewable(actor, e, requester);
      await transition(
        manager,
        { id, status: 'REJECTED', reviewState: 'REQUESTED' },
        {
          status: 'PENDING_FINAL',
          reviewState: 'REOPENED',
          rulesVersionId: null,
        },
      );
      await this.log(manager, actor, 'LEAVE_REOPENED', e, {
        status: 'PENDING_FINAL',
        reviewState: 'REOPENED',
      });
    });
  }

  /** "Mark as exception": the breaks no longer lower the leave score. */
  excuse(actor: Actor, id: string, dto: ExcuseLeaveDto): Promise<LeaveRequestItem> {
    return this.act(actor, id, async ({ manager, world, e, requester }) => {
      if (!canManage(actor) || !above(actor, subjectOf(requester)))
        throw new ForbiddenException(FORBIDDEN);
      if (e.excusedAt || e.status === 'WITHDRAWN' || !policyBreaks(world, reqOf(world, e)).length)
        throw stale();
      const evidence = dto.evidenceFileId
        ? await this.files.attach(manager, dto.evidenceFileId, {
            uploadedById: actor.id,
            purpose: 'LEAVE_EXCEPTION_EVIDENCE',
          })
        : null;
      if (evidence && evidence.subjectUserId !== e.userId) {
        throw invalid({
          evidenceFileId: 'The attached file is not available. Choose the file again.',
        });
      }
      await transition(
        manager,
        { id, excusedAt: IsNull() },
        {
          excusedById: actor.id,
          excusedAt: new Date(),
          excusedReason: dto.reason,
          excusedEvidenceFileId: evidence?.id ?? null,
        },
      );
      await this.log(manager, actor, 'LEAVE_EXCUSED', e, {
        reason: dto.reason,
        evidenceFileId: evidence?.id ?? null,
      });
    });
  }

  private mayDecide(actor: Actor, e: LeaveRequestEntity, requester: UserEntity): void {
    if (!isPendingStatus(e.status)) throw stale();
    if (!canDecideLeave(actor, e, subjectOf(requester))) throw new ForbiddenException(FORBIDDEN);
  }

  private reviewable(actor: Actor, e: LeaveRequestEntity, requester: UserEntity): void {
    if (!above(actor, subjectOf(requester))) throw new ForbiddenException(FORBIDDEN);
    if (e.status !== 'REJECTED' || e.reviewState !== 'REQUESTED') throw stale();
  }

  private async act(
    actor: Actor,
    id: string,
    fn: (ctx: Ctx) => Promise<void>,
  ): Promise<LeaveRequestItem> {
    await this.dataSource.transaction(async (manager) => {
      const { e: first, requester } = await viewable(manager, actor, id);
      // Former members' requests are left as they are (DECISIONS Round 3).
      if (!isActiveUser(requester)) throw new NotFoundException(NOT_FOUND);
      await lockPerson(manager, first.userId);
      const world = await this.worlds.load(manager);
      const e = world.entities.get(id)!;
      await fn({ manager, world, e, requester });
    });
    return this.requests.itemFor(actor, id);
  }

  private log(
    manager: EntityManager,
    actor: Actor,
    action: AuditAction,
    e: LeaveRequestEntity,
    newValues: Record<string, unknown>,
  ): Promise<void> {
    return this.audit.record(
      {
        actorUserId: actor.id,
        action,
        entityType: 'leave_request',
        entityId: e.id,
        oldValues: {
          status: e.status,
          reviewState: e.reviewState,
          finalNote: e.finalNote,
          managerNote: e.managerNote,
        },
        newValues,
      },
      manager,
    );
  }
}
