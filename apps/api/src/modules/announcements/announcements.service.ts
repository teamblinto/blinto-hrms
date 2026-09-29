import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import type {
  Announcement,
  AnnouncementStatus,
  LifecycleStatus,
  PaginatedResponse,
} from '@repo/types';
import { Repository, type SelectQueryBuilder } from 'typeorm';

import { businessDate } from '../../common/time/business-date';
import { type DaySpan, lifecycleCondition, lifecycleOf } from '../../common/time/lifecycle';
import { AnnouncementEntity, DepartmentEntity } from '../../database/entities';
import { AnnouncementCategory, AudienceScope } from '../../database/enums';
import { AuditAction, AuditService } from '../audit/audit.service';
import { NotificationEvent } from '../notifications/notification-events';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { toPersonSummary } from '../users/user.mapper';

/** How much of the body the list shows beneath the title. */
const SUMMARY_LENGTH = 160;

export interface AnnouncementInput {
  title: string;
  category: AnnouncementCategory;
  body: string;
  audienceScope: AudienceScope;
  departmentId: string | null;
  /** Null publishes nothing: the announcement is saved as a draft. */
  publishAt: Date | null;
  /** First day it is about; null means the release day. */
  effectiveFrom: string | null;
  /** Last day it is about; null means the same as the first. */
  effectiveUntil: string | null;
}

export interface AnnouncementReader {
  userId: string;
  /** Holds `announcement:manage`: sees drafts, scheduled items, and every audience. */
  manages: boolean;
  departmentId: string | null;
}

export interface ListAnnouncementsQuery {
  page: number;
  pageSize: number;
  /** Only these lifecycle states. Absent means every announcement, drafts included. */
  lifecycle?: readonly LifecycleStatus[];
}

/** Today in the organisation's timezone, and that timezone, for one request. */
interface Clock {
  today: string;
  timezone: string;
}

/*
 * The days an announcement is about, in SQL -- the twin of {@link announcementSpan}.
 *
 * The release day is read in the organisation's timezone, bound as `:tz`, so something
 * released at 00:30 in Dhaka belongs to that day and not to the previous UTC one. A draft
 * with no effective date has no release day, so both bounds are null and it matches no
 * lifecycle filter, which is right: it is not about any day yet.
 */
const RELEASE_DAY_SQL = 'CAST(announcement.publish_at AT TIME ZONE :tz AS date)';
const SPAN_SQL = {
  start: `COALESCE(announcement.effective_from, ${RELEASE_DAY_SQL})`,
  end: `COALESCE(announcement.effective_until, announcement.effective_from, ${RELEASE_DAY_SQL})`,
};

/**
 * Broadcast announcements.
 *
 * Two audiences read this data and they must not see the same thing. A manager needs the
 * whole board, drafts and future releases included, because that is what the screen is
 * for. Everyone else may only see what has actually been published to them -- showing an
 * employee a draft would leak an announcement the organisation has not made yet, and
 * showing them another department's would defeat the audience selector entirely.
 */
@Injectable()
export class AnnouncementsService {
  constructor(
    @InjectRepository(AnnouncementEntity)
    private readonly announcements: Repository<AnnouncementEntity>,
    @InjectRepository(DepartmentEntity)
    private readonly departments: Repository<DepartmentEntity>,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
    private readonly settings: OrganizationSettingsService,
  ) {}

  async list(
    query: ListAnnouncementsQuery,
    reader: AnnouncementReader,
  ): Promise<PaginatedResponse<Announcement>> {
    const builder = this.announcements
      .createQueryBuilder('announcement')
      .leftJoinAndSelect('announcement.department', 'department')
      .leftJoinAndSelect('announcement.createdBy', 'createdBy');

    if (reader.manages) {
      // Managers see everything except what has been withdrawn.
      builder.where('announcement.archived_at IS NULL');
    } else {
      builder
        .where('announcement.archived_at IS NULL')
        .andWhere('announcement.publish_at IS NOT NULL')
        .andWhere('announcement.publish_at <= now()')
        .andWhere(
          // Organisation-wide, or addressed to the department this reader belongs to.
          '(announcement.audience_scope = :all OR announcement.department_id = :departmentId)',
          { all: AudienceScope.ALL, departmentId: reader.departmentId },
        );
    }

    const clock = await this.clock();

    if (query.lifecycle?.length) {
      withClock(builder, clock).andWhere(lifecycleCondition(query.lifecycle, SPAN_SQL));
    }

    const [rows, total] = await builder
      // Newest first, with drafts (which have no release time) at the very top: they are
      // the ones a manager is most likely to be coming back to finish.
      .orderBy('announcement.publishAt', 'DESC', 'NULLS FIRST')
      .addOrderBy('announcement.createdAt', 'DESC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize)
      .getManyAndCount();

    return {
      items: rows.map((row) => toAnnouncement(row, clock)),
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  /**
   * The released announcements that are not over yet, for the dashboard.
   *
   * Current ones first, then upcoming ones soonest first. Filtered in the database rather
   * than trimmed by the screen, so an announcement about last week never reaches the panel
   * and a quiet week is not crowded out by a busy one's leftovers.
   */
  async feed(limit: number, reader: AnnouncementReader): Promise<Announcement[]> {
    const clock = await this.clock();
    const builder = this.announcements
      .createQueryBuilder('announcement')
      .leftJoinAndSelect('announcement.department', 'department')
      .leftJoinAndSelect('announcement.createdBy', 'createdBy')
      .where('announcement.archived_at IS NULL')
      .andWhere('announcement.publish_at IS NOT NULL')
      .andWhere('announcement.publish_at <= now()')
      .andWhere(
        '(announcement.audience_scope = :all OR announcement.department_id = :departmentId)',
        { all: AudienceScope.ALL, departmentId: reader.departmentId },
      )
      .andWhere(lifecycleCondition(['CURRENT', 'UPCOMING'], SPAN_SQL))
      .orderBy(SPAN_SQL.start, 'ASC')
      .addOrderBy('announcement.publish_at', 'DESC')
      // `limit` rather than `take`: both joins are many-to-one, so no row is repeated and a
      // plain LIMIT is exact -- and `take` cannot order by an expression.
      .limit(limit);

    const rows = await withClock(builder, clock).getMany();

    return rows.map((row) => toAnnouncement(row, clock));
  }

  async findOne(id: string, reader: AnnouncementReader): Promise<Announcement> {
    const row = await this.announcements.findOne({
      where: { id },
      relations: { department: true, createdBy: true },
    });

    if (!row || row.archivedAt) {
      throw new NotFoundException('Announcement not found.');
    }

    if (!reader.manages && !isVisibleTo(row, reader)) {
      // Deliberately the same answer as a missing row: telling someone an announcement
      // exists but is not for them is itself a disclosure.
      throw new NotFoundException('Announcement not found.');
    }

    return toAnnouncement(row, await this.clock());
  }

  async create(input: AnnouncementInput, actorUserId: string): Promise<Announcement> {
    await this.assertDepartmentExists(input.departmentId);
    assertEffectiveOrder(input, (await this.clock()).timezone);

    const saved = await this.announcements.save(
      this.announcements.create({ ...input, createdById: actorUserId }),
    );

    await this.audit.record({
      actorUserId,
      action: AuditAction.ANNOUNCEMENT_CREATED,
      entityType: 'announcement',
      entityId: saved.id,
      newValues: { title: saved.title, publishAt: saved.publishAt?.toISOString() ?? null },
    });

    await this.announce(saved, actorUserId);

    return this.reload(saved.id);
  }

  async update(
    id: string,
    input: Partial<AnnouncementInput>,
    actorUserId: string,
  ): Promise<Announcement> {
    const existing = await this.announcements.findOne({ where: { id } });

    if (!existing || existing.archivedAt) {
      throw new NotFoundException('Announcement not found.');
    }

    // Scope and department move together, so an edit that changes one has to supply the
    // other or the row would violate its own audience constraint.
    const audienceScope = input.audienceScope ?? existing.audienceScope;
    const departmentId =
      input.departmentId === undefined ? existing.departmentId : input.departmentId;

    if (audienceScope === AudienceScope.DEPARTMENT && !departmentId) {
      throw new ForbiddenException('A departmental announcement needs a department.');
    }

    assertEffectiveOrder(
      {
        publishAt: input.publishAt === undefined ? existing.publishAt : input.publishAt,
        effectiveFrom:
          input.effectiveFrom === undefined ? existing.effectiveFrom : input.effectiveFrom,
        effectiveUntil:
          input.effectiveUntil === undefined ? existing.effectiveUntil : input.effectiveUntil,
      },
      (await this.clock()).timezone,
    );

    await this.assertDepartmentExists(departmentId);
    await this.announcements.update(
      { id },
      {
        ...input,
        audienceScope,
        departmentId: audienceScope === AudienceScope.ALL ? null : departmentId,
      },
    );

    await this.audit.record({
      actorUserId,
      action: AuditAction.ANNOUNCEMENT_UPDATED,
      entityType: 'announcement',
      entityId: id,
      oldValues: { title: existing.title, publishAt: existing.publishAt?.toISOString() ?? null },
      newValues: { title: input.title ?? existing.title },
    });

    return this.reload(id);
  }

  /**
   * Withdraws an announcement.
   *
   * Archived rather than deleted: staff have already read it, so removing the row would
   * erase the record of what the organisation told them and when.
   */
  async archive(id: string, actorUserId: string): Promise<void> {
    const existing = await this.announcements.findOne({ where: { id } });

    if (!existing || existing.archivedAt) {
      throw new NotFoundException('Announcement not found.');
    }

    await this.announcements.update({ id }, { archivedAt: new Date() });
    await this.audit.record({
      actorUserId,
      action: AuditAction.ANNOUNCEMENT_ARCHIVED,
      entityType: 'announcement',
      entityId: id,
      oldValues: { title: existing.title },
    });
  }

  /**
   * Tells the audience, or tells managers it is queued.
   *
   * A draft announces nothing -- it exists only for its author. An immediate broadcast
   * goes to its audience now and is stamped `notifiedAt` so the release sweep does not
   * send it a second time. A scheduled one only confirms to managers that it is queued;
   * the audience hears about it on the day, when they can actually open it.
   */
  private async announce(row: AnnouncementEntity, actorUserId: string): Promise<void> {
    if (!row.publishAt) {
      return;
    }

    const payload = {
      announcementId: row.id,
      title: row.title,
      summary: row.body.slice(0, 160),
      audienceScope: row.audienceScope,
      departmentId: row.departmentId,
      actorUserId,
    };

    if (row.publishAt.getTime() > Date.now()) {
      this.events.emit(NotificationEvent.ANNOUNCEMENT_SCHEDULED, {
        ...payload,
        publishAt: row.publishAt.toISOString(),
      });

      return;
    }

    await this.announcements.update({ id: row.id }, { notifiedAt: new Date() });
    this.events.emit(NotificationEvent.ANNOUNCEMENT_PUBLISHED, payload);
  }

  private async reload(id: string): Promise<Announcement> {
    return toAnnouncement(
      await this.announcements.findOneOrFail({
        where: { id },
        relations: { department: true, createdBy: true },
      }),
      await this.clock(),
    );
  }

  private async clock(): Promise<Clock> {
    const timezone = await this.settings.timezone();

    return { today: businessDate(timezone), timezone };
  }

  private async assertDepartmentExists(departmentId: string | null): Promise<void> {
    if (!departmentId) {
      return;
    }

    if (!(await this.departments.existsBy({ id: departmentId, isActive: true }))) {
      throw new NotFoundException('Department not found.');
    }
  }
}

/**
 * Whether one reader may see one announcement.
 *
 * Exported so the rule can be tested directly. It answers two questions at once, and both
 * have to hold: a scheduled announcement is invisible until its release time, and a
 * departmental one is invisible to everybody outside that department. Getting either wrong
 * leaks a message to people it was not addressed to, which is not something to discover from
 * a screen.
 */
export function isVisibleTo(row: AnnouncementEntity, reader: AnnouncementReader): boolean {
  const published = row.publishAt !== null && row.publishAt.getTime() <= Date.now();
  const addressed =
    row.audienceScope === AudienceScope.ALL || row.departmentId === reader.departmentId;

  return published && addressed;
}

/**
 * Derives the status from the release time.
 *
 * There is no status column to disagree with: the same row reports "scheduled" before its
 * release time and "live" after it, without anything having to run in between.
 */
export function announcementStatus(row: AnnouncementEntity): AnnouncementStatus {
  if (row.archivedAt) {
    return 'ARCHIVED';
  }

  if (!row.publishAt) {
    return 'DRAFT';
  }

  return row.publishAt.getTime() > Date.now() ? 'SCHEDULED' : 'LIVE';
}

/**
 * The days an announcement is about, or null for a draft that has not been given any.
 *
 * The TypeScript twin of `SPAN_SQL`: an unstated start is the release day in the
 * organisation's timezone, and an unstated end is the start.
 */
export function announcementSpan(
  row: Pick<AnnouncementEntity, 'publishAt' | 'effectiveFrom' | 'effectiveUntil'>,
  timezone: string,
): DaySpan | null {
  const startDate =
    row.effectiveFrom ?? (row.publishAt ? businessDate(timezone, row.publishAt) : null);

  if (!startDate) {
    return null;
  }

  return { startDate, endDate: row.effectiveUntil ?? startDate };
}

/**
 * Refuses a last day before the first, including a first day only implied by the release.
 *
 * The database checks the pair when both are stated; this also covers "until Tuesday" on
 * something released on Wednesday, which only the timezone can decide.
 */
function assertEffectiveOrder(
  row: Pick<AnnouncementEntity, 'publishAt' | 'effectiveFrom' | 'effectiveUntil'>,
  timezone: string,
): void {
  const span = announcementSpan(row, timezone);

  if (span && span.endDate < span.startDate) {
    throw new BadRequestException({
      code: 'EFFECTIVE_RANGE_INVALID',
      message: 'The last day cannot fall before the first day the announcement is about.',
    });
  }
}

function withClock<T extends SelectQueryBuilder<AnnouncementEntity>>(builder: T, clock: Clock): T {
  return builder.setParameters({ today: clock.today, tz: clock.timezone });
}

function summarize(body: string): string {
  const flattened = body.replace(/\s+/g, ' ').trim();

  return flattened.length <= SUMMARY_LENGTH
    ? flattened
    : `${flattened.slice(0, SUMMARY_LENGTH).trimEnd()}…`;
}

function toAnnouncement(row: AnnouncementEntity, clock: Clock): Announcement {
  const span = announcementSpan(row, clock.timezone);

  return {
    id: row.id,
    title: row.title,
    category: row.category,
    body: row.body,
    summary: summarize(row.body),
    audienceScope: row.audienceScope,
    departmentId: row.departmentId,
    audienceLabel: row.department?.name ?? 'All Employees',
    status: announcementStatus(row),
    publishAt: row.publishAt?.toISOString() ?? null,
    effectiveFrom: row.effectiveFrom,
    effectiveUntil: row.effectiveUntil,
    lifecycle: span ? lifecycleOf(span, clock.today) : null,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdBy: row.createdBy ? toPersonSummary(row.createdBy) : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
