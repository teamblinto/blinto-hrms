import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type Actor, canManage } from '@repo/domain';
import type { CreateAnnouncementRequest, IsoDate } from '@repo/types';
import { Between, IsNull, Repository } from 'typeorm';

import { FORBIDDEN, NOT_FOUND } from '../../common/actor';
import { businessDate, instantAt } from '../../common/time/business-date';
import { AnnouncementEntity } from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { departmentIdsOf, DirectoryService } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';

const DAY_MS = 86_400_000;
const invalid = (field: string, message: string): BadRequestException =>
  new BadRequestException({ code: 'VALIDATION_FAILED', message, details: { [field]: [message] } });
const hhmm = (m: number): string =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Messages HR sends to everyone or one department. They show in the Inbox (inbox.js). */
@Injectable()
export class AnnouncementsService {
  constructor(
    @InjectRepository(AnnouncementEntity)
    private readonly announcements: Repository<AnnouncementEntity>,
    private readonly directory: DirectoryService,
    private readonly settings: OrganizationSettingsService,
    private readonly audit: AuditService,
  ) {}

  async create(actor: Actor, input: CreateAnnouncementRequest): Promise<void> {
    if (!canManage(actor)) throw new ForbiddenException(FORBIDDEN);
    if (input.departmentId && !(await this.directory.departmentsById()).has(input.departmentId))
      throw invalid('departmentId', 'Choose a department from the list.');
    let publishAt = new Date();
    if (input.publishOn !== null) {
      if (input.publishAt === null) throw invalid('publishAt', 'This field is required.');
      publishAt = instantAt(input.publishOn, hhmm(input.publishAt), await this.settings.timezone());
      if (publishAt.getTime() <= Date.now())
        throw invalid('publishOn', 'Choose a time that has not passed.');
    }
    const row = await this.announcements.save({
      title: input.title,
      body: input.text,
      category: input.category,
      departmentId: input.departmentId,
      publishAt,
      createdById: actor.id,
    });
    await this.audit.record({
      actorUserId: actor.id,
      action: 'ANNOUNCEMENT_POSTED',
      entityType: 'announcement',
      entityId: row.id,
      newValues: { title: row.title, departmentId: row.departmentId, publishAt },
    });
  }

  async remove(actor: Actor, id: string): Promise<void> {
    if (!canManage(actor)) throw new ForbiddenException(FORBIDDEN);
    const done = await this.announcements.update(
      { id, removedAt: IsNull() },
      { removedAt: new Date() },
    );
    if (!done.affected) throw new NotFoundException(NOT_FOUND);
    await this.audit.record({
      actorUserId: actor.id,
      action: 'ANNOUNCEMENT_DELETED',
      entityType: 'announcement',
      entityId: id,
    });
  }

  /** Published announcements for the caller, newest first. The sender sees every one. */
  async visibleTo(
    actor: Actor,
    sinceDays: number,
  ): Promise<{ id: string; title: string; text: string; on: IsoDate; canDelete: boolean }[]> {
    const tz = await this.settings.timezone();
    const rows = await this.announcements.find({
      where: {
        removedAt: IsNull(),
        publishAt: Between(new Date(Date.now() - sinceDays * DAY_MS), new Date()),
      },
      order: { publishAt: 'DESC' },
    });

    const me = (await this.directory.usersById([actor.id])).get(actor.id);
    const mine = new Set([...(me ? departmentIdsOf(me) : []), actor.leadsDepartmentId]);

    return rows
      .filter(
        (a) => a.departmentId === null || mine.has(a.departmentId) || a.createdById === actor.id,
      )
      .map((a) => ({
        id: a.id,
        title: a.title,
        text: a.body,
        on: businessDate(tz, a.publishAt),
        canDelete: canManage(actor),
      }));
  }
}
