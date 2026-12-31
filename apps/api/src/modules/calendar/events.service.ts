import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { type Actor, canManage, canManageEvents, clock, toMinutes } from '@repo/domain';
import type { CalendarEvent, IsoDate } from '@repo/types';
import { DataSource, IsNull, Repository, type SelectQueryBuilder } from 'typeorm';

import { FORBIDDEN, NOT_FOUND } from '../../common/actor';
import { CompanyEventEntity } from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { DirectoryService } from '../core/directory.service';
import type { SaveEventDto } from './dto/save-event.dto';

const END_BEFORE_START = 'End date must be on or after the start date.';

/** "All day", or "10:00 AM to 11:30 AM" from the stored `time` columns (§7.17). */
export function timeText(startTime: string | null, endTime: string | null): string {
  if (!startTime) return 'All day';
  const start = clock(toMinutes(startTime));
  return endTime ? `${start} to ${clock(toMinutes(endTime))}` : start;
}

export function toCalendarEvent(
  row: CompanyEventEntity,
  departmentName: string | null,
  canEdit: boolean,
): CalendarEvent {
  return {
    id: row.id,
    title: row.title,
    type: row.eventType,
    startDate: row.startDate,
    endDate: row.endDate,
    timeText: timeText(row.startTime, row.endTime),
    placeText: row.location ?? 'To be confirmed',
    audienceText:
      row.visibilityScope === 'LEADS'
        ? 'Department leads'
        : row.visibilityScope === 'DEPARTMENT' && departmentName
          ? departmentName
          : 'All departments',
    description: row.description,
    canEdit,
    startTime: row.startTime ? toMinutes(row.startTime) : null,
    endTime: row.endTime ? toMinutes(row.endTime) : null,
    place: row.location,
    audience: row.visibilityScope,
    departmentId: row.departmentId,
  };
}

/** Company events: who sees them, create, edit and delete (SPEC §7.17). */
@Injectable()
export class EventsService {
  constructor(
    @InjectRepository(CompanyEventEntity) private readonly events: Repository<CompanyEventEntity>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly directory: DirectoryService,
    private readonly audit: AuditService,
  ) {}

  /** Not deleted; events for leads or one department only for them and `canManage`. */
  private visible(actor: Actor): SelectQueryBuilder<CompanyEventEntity> {
    const query = this.events.createQueryBuilder('e').where('e.cancelled_at IS NULL');

    if (!canManage(actor)) {
      query.andWhere(
        `(e.visibility_scope = 'ALL'
          OR (e.visibility_scope = 'LEADS' AND CAST(:leads AS uuid) IS NOT NULL)
          OR e.department_id IN (CAST(:dept AS uuid), CAST(:leads AS uuid))
          OR e.department_id IN (SELECT department_id FROM user_departments WHERE user_id = :me))`,
        { dept: actor.departmentId, leads: actor.leadsDepartmentId, me: actor.id },
      );
    }

    return query;
  }

  private async toWire(actor: Actor, rows: CompanyEventEntity[]): Promise<CalendarEvent[]> {
    const departments = rows.some((row) => row.visibilityScope === 'DEPARTMENT')
      ? await this.directory.departmentsById()
      : new Map<string, { name: string }>();
    const canEdit = canManageEvents(actor);

    return rows.map((row) =>
      toCalendarEvent(
        row,
        row.departmentId ? (departments.get(row.departmentId)?.name ?? null) : null,
        canEdit,
      ),
    );
  }

  /** Visible events whose [start, end] overlaps [from, to], by start date then title. */
  async overlapping(actor: Actor, from: IsoDate, to: IsoDate): Promise<CalendarEvent[]> {
    const rows = await this.visible(actor)
      .andWhere('e.start_date <= :to AND e.end_date >= :from', { from, to })
      .orderBy('e.start_date', 'ASC')
      .addOrderBy('e.title', 'ASC')
      .getMany();

    return this.toWire(actor, rows);
  }

  async get(actor: Actor, id: string): Promise<CalendarEvent> {
    const row = await this.visible(actor).andWhere('e.id = :id', { id }).getOne();
    if (!row) throw new NotFoundException(NOT_FOUND);
    const [event] = await this.toWire(actor, [row]);
    return event!;
  }

  async create(actor: Actor, dto: SaveEventDto): Promise<CalendarEvent> {
    this.assertCanSave(actor, dto);

    const saved = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(CompanyEventEntity);
      const row = await repository.save(
        repository.create({
          title: dto.title,
          eventType: dto.type,
          startDate: dto.startDate,
          endDate: dto.endDate,
          description: dto.description ?? null,
          ...detailsOf(dto),
          createdById: actor.id,
        }),
      );
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'EVENT_CREATED',
          entityType: 'company_event',
          entityId: row.id,
          newValues: fieldsOf(row),
        },
        manager,
      );
      return row;
    });

    return this.get(actor, saved.id);
  }

  async update(actor: Actor, id: string, dto: SaveEventDto): Promise<CalendarEvent> {
    this.assertCanSave(actor, dto);

    await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(CompanyEventEntity);
      const row = await repository.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!row || row.cancelledAt) throw new NotFoundException(NOT_FOUND);

      const before = fieldsOf(row);
      Object.assign(row, {
        title: dto.title,
        eventType: dto.type,
        startDate: dto.startDate,
        endDate: dto.endDate,
        description: dto.description ?? null,
        ...detailsOf(dto),
      });
      const after = fieldsOf(row);
      const changed = Object.keys(after).filter(
        (k) => before[k as keyof typeof before] !== after[k as keyof typeof after],
      );
      if (changed.length === 0) return;

      await repository.save(row);
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'EVENT_UPDATED',
          entityType: 'company_event',
          entityId: row.id,
          oldValues: Object.fromEntries(changed.map((k) => [k, before[k as keyof typeof before]])),
          newValues: Object.fromEntries(changed.map((k) => [k, after[k as keyof typeof after]])),
        },
        manager,
      );
    });

    return this.get(actor, id);
  }

  /** The event leaves everyone's calendar; the row stays for the records. */
  async remove(actor: Actor, id: string): Promise<void> {
    if (!canManageEvents(actor)) throw new ForbiddenException(FORBIDDEN);
    await this.dataSource.transaction(async (manager) => {
      const done = await manager
        .getRepository(CompanyEventEntity)
        .update({ id, cancelledAt: IsNull() }, { cancelledAt: new Date() });
      if (!done.affected) throw new NotFoundException(NOT_FOUND);
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'EVENT_DELETED',
          entityType: 'company_event',
          entityId: id,
        },
        manager,
      );
    });
  }

  private assertCanSave(actor: Actor, dto: SaveEventDto): void {
    if (!canManageEvents(actor)) throw new ForbiddenException(FORBIDDEN);
    if (dto.endDate < dto.startDate) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: END_BEFORE_START,
        details: { endDate: [END_BEFORE_START] },
      });
    }
    const details: Record<string, string> = {};
    const { startTime = null, endTime = null } = dto;
    if (startTime !== null && endTime === null) details.endTime = 'Enter when it ends.';
    if (startTime === null && endTime !== null) details.startTime = 'Enter when it starts.';
    if (startTime !== null && endTime !== null && endTime <= startTime)
      details.endTime = 'End time must be after the start time.';
    if (dto.audience === 'DEPARTMENT' && !dto.departmentId)
      details.departmentId = 'Choose a department.';
    const [message] = Object.values(details);
    if (message)
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message,
        details: Object.fromEntries(Object.entries(details).map(([k, v]) => [k, [v]])),
      });
  }
}

const time = (m: number | null | undefined): string | null =>
  m === null || m === undefined
    ? null
    : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;

const detailsOf = (dto: SaveEventDto) => ({
  startTime: time(dto.startTime),
  endTime: time(dto.endTime),
  location: dto.place ?? null,
  visibilityScope: dto.audience,
  departmentId: dto.audience === 'DEPARTMENT' ? dto.departmentId : null,
});

const fieldsOf = (row: CompanyEventEntity) => ({
  title: row.title,
  type: row.eventType,
  startDate: row.startDate,
  endDate: row.endDate,
  description: row.description,
  startTime: row.startTime,
  endTime: row.endTime,
  location: row.location,
  visibilityScope: row.visibilityScope,
  departmentId: row.departmentId,
});
