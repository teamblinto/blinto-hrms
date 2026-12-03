import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { type Actor, canApplyLeave, reqDays } from '@repo/domain';
import type { FilePurpose, LeaveDraft, OkResponse } from '@repo/types';
import { DataSource, type EntityManager } from 'typeorm';

import { lockPerson } from '../../common/locks';
import { FORBIDDEN } from '../../common/actor';
import { LeaveRequestEntity, UserEntity } from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { FilesService, toFileRef } from '../files/files.service';
import { HolidaysService } from '../core/holidays.service';
import type { LeaveDraftDto } from './dto/leave.dto';
import { normalizeForm } from './form';
import { invalid } from './leave-tx';

/**
 * A draft keeps whatever was typed (app.js:75), but leave_requests needs a type and dates
 * (§1.14). shortcut: blank fields are stored as placeholders and listed (JSON) in final_note,
 * which a DRAFT never uses; upgrade to nullable draft columns if drafts grow.
 */
const DRAFT_FIELDS = ['type', 'from', 'to'] as const;
const today = (): string => new Date().toISOString().slice(0, 10);

/** One draft per person (SPEC §7.11 "Draft"). */
@Injectable()
export class DraftsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly files: FilesService,
    private readonly holidays: HolidaysService,
    private readonly audit: AuditService,
  ) {}

  async get(actor: Actor): Promise<LeaveDraft | null> {
    const draft = await this.find(this.dataSource.manager, actor.id);

    return draft ? this.toDraft(draft) : null;
  }

  async save(actor: Actor, input: LeaveDraftDto): Promise<LeaveDraft> {
    if (!canApplyLeave(actor)) throw new ForbiddenException(FORBIDDEN);

    const released: string[] = [];
    const saved = await this.dataSource.transaction(async (manager) => {
      await lockPerson(manager, actor.id);
      const user = await manager.getRepository(UserEntity).findOneByOrFail({ id: actor.id });
      const d = normalizeForm(user, input);
      if (d.from && d.to && d.to < d.from) {
        throw invalid({ to: 'End date must be on or after the start date.' });
      }
      const blank = DRAFT_FIELDS.filter((k) => !d[k]);
      const from = d.from ?? d.to ?? today();
      const to = d.to ?? from;
      const existing = await this.find(manager, actor.id);
      const attachmentFileId = await this.link(
        manager,
        actor,
        existing?.attachmentFileId,
        d.attachmentFileId,
        'LEAVE_ATTACHMENT',
        released,
      );
      const certificateFileId = await this.link(
        manager,
        actor,
        existing?.certificateFileId,
        d.certificateFileId,
        'MEDICAL_CERTIFICATE',
        released,
      );
      const values: Partial<LeaveRequestEntity> = {
        userId: actor.id,
        leaveType: d.type ?? 'UNPAID',
        leaveYear: Number(from.slice(0, 4)),
        startDate: from,
        endDate: to,
        half: d.type ? d.half : null,
        requestedDays: blank.length
          ? 0
          : reqDays({ from, to, half: d.half }, await this.holidays.lookup(from, to)),
        finalNote: blank.length ? JSON.stringify(blank) : null,
        urgency: d.urgency,
        reason: d.reason,
        handover: d.handover || null,
        attachmentFileId,
        certificateFileId,
        status: 'DRAFT',
        appliedOn: null,
      };
      const repo = manager.getRepository(LeaveRequestEntity);
      const row = existing
        ? await repo.save(repo.merge(existing, values))
        : await repo.save(repo.create(values));

      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'LEAVE_DRAFT_SAVED',
          entityType: 'leave_request',
          entityId: row.id,
          newValues: { type: d.type, from: d.from, to: d.to },
        },
        manager,
      );
      return row;
    });
    await this.release(released);

    return this.toDraft(saved);
  }

  async discard(actor: Actor): Promise<OkResponse> {
    const released: string[] = [];
    await this.dataSource.transaction(async (manager) => {
      await lockPerson(manager, actor.id);
      const draft = await this.find(manager, actor.id);
      if (!draft) return;
      await manager.getRepository(LeaveRequestEntity).delete({ id: draft.id, status: 'DRAFT' });
      released.push(
        ...[draft.attachmentFileId, draft.certificateFileId].filter((x): x is string => !!x),
      );
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'LEAVE_DRAFT_DISCARDED',
          entityType: 'leave_request',
          entityId: draft.id,
        },
        manager,
      );
    });
    await this.release(released);

    return { ok: true };
  }

  find(manager: EntityManager, userId: string): Promise<LeaveRequestEntity | null> {
    return manager
      .getRepository(LeaveRequestEntity)
      .findOne({ where: { userId, status: 'DRAFT' } });
  }

  /**
   * Keeps an already-linked file, links a new upload, and queues a replaced one for release.
   * Shared with submission so a draft's files carry over to the request.
   */
  async link(
    manager: EntityManager,
    actor: Actor,
    current: string | null | undefined,
    next: string | null,
    purpose: FilePurpose,
    released: string[],
  ): Promise<string | null> {
    if (next && next !== current)
      await this.files.attach(manager, next, { uploadedById: actor.id, purpose });
    if (current && current !== next) released.push(current);
    return next;
  }

  /** Deletes files no record uses any more; called after the transaction commits. */
  async release(ids: string[]): Promise<void> {
    await Promise.all(ids.map((id) => this.files.remove(id)));
  }

  private async toDraft(e: LeaveRequestEntity): Promise<LeaveDraft> {
    const [attachment, certificate] = await Promise.all([
      this.files.findLive(e.attachmentFileId),
      this.files.findLive(e.certificateFileId),
    ]);

    const blank = new Set(e.finalNote ? (JSON.parse(e.finalNote) as string[]) : []);

    return {
      id: e.id,
      type: blank.has('type') ? null : e.leaveType,
      half: blank.has('type') ? null : e.half,
      from: blank.has('from') ? null : e.startDate,
      to: blank.has('to') ? null : e.endDate,
      urgency: e.urgency,
      reason: e.reason,
      handover: e.handover ?? '',
      attachmentFileId: e.attachmentFileId,
      certificateFileId: e.certificateFileId,
      attachment: attachment ? toFileRef(attachment) : null,
      certificate: certificate ? toFileRef(certificate) : null,
    };
  }
}
