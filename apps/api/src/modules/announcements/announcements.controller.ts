import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiForbiddenResponse, ApiNoContentResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Announcement, PaginatedResponse } from '@repo/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { AnnouncementCategory, AudienceScope } from '../../database/enums';
import { hasPermission, Permission } from '../rbac/permission';
import {
  type AnnouncementInput,
  type AnnouncementReader,
  AnnouncementsService,
} from './announcements.service';
import {
  AnnouncementFeedDto,
  CreateAnnouncementDto,
  ListAnnouncementsDto,
  UpdateAnnouncementDto,
} from './dto/announcement.dto';

/**
 * Broadcast announcements.
 *
 * Reading needs no capability, because every employee is entitled to the announcements
 * addressed to them -- but *which* ones those are depends on the reader's department and
 * on whether an item has actually been released, so the filtering happens in the service
 * rather than in a guard. Writing requires `announcement:manage`.
 */
@ApiTags('announcements')
@Controller({ path: 'announcements', version: '1' })
export class AnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  @Get()
  @ApiOperation({
    summary: 'Announcements visible to the caller',
    description:
      'HR and administrators see every announcement including drafts and scheduled releases. Everyone else sees only released announcements addressed to them or to the whole organisation.',
  })
  list(
    @Query() query: ListAnnouncementsDto,
    @CurrentUser() user: RequestUser,
  ): Promise<PaginatedResponse<Announcement>> {
    return this.announcements.list(
      { page: query.page, pageSize: query.pageSize, lifecycle: query.lifecycle },
      readerOf(user),
    );
  }

  @Get('feed')
  @ApiOperation({
    summary: 'Released announcements that are current or upcoming, for a dashboard panel',
    description:
      'Past announcements are left out; they remain in the full list, filterable with `lifecycle=PAST`.',
  })
  feed(
    @Query() query: AnnouncementFeedDto,
    @CurrentUser() user: RequestUser,
  ): Promise<Announcement[]> {
    return this.announcements.feed(query.limit, readerOf(user));
  }

  @Get(':id')
  @ApiOperation({ summary: 'One announcement' })
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: RequestUser,
  ): Promise<Announcement> {
    return this.announcements.findOne(id, readerOf(user));
  }

  @Post()
  @Permissions(Permission.ANNOUNCEMENT_MANAGE)
  @ApiOperation({
    summary: 'Compose an announcement (HR and Admin)',
    description:
      'Omit `publishAt` and `publishNow` to save a draft, set `publishNow` to broadcast immediately, or give a future `publishAt` to schedule it.',
  })
  @ApiForbiddenResponse({ description: 'Insufficient permissions.' })
  create(
    @Body() dto: CreateAnnouncementDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<Announcement> {
    return this.announcements.create(inputOf(dto), actorUserId);
  }

  @Patch(':id')
  @Permissions(Permission.ANNOUNCEMENT_MANAGE)
  @ApiOperation({ summary: 'Edit or reschedule an announcement (HR and Admin)' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAnnouncementDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<Announcement> {
    return this.announcements.update(id, partialInputOf(dto), actorUserId);
  }

  @Delete(':id')
  @Permissions(Permission.ANNOUNCEMENT_MANAGE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Withdraw an announcement (HR and Admin)',
    description:
      'Archived rather than deleted: staff have already read it, so the record of what was said and when is kept.',
  })
  @ApiNoContentResponse()
  archive(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') actorUserId: string,
  ): Promise<void> {
    return this.announcements.archive(id, actorUserId);
  }
}

function readerOf(user: RequestUser): AnnouncementReader {
  return {
    userId: user.id,
    manages: hasPermission(user, Permission.ANNOUNCEMENT_MANAGE),
    departmentId: user.departmentId,
  };
}

/**
 * Resolves the three ways a release time can be expressed into the one column that stores
 * it. `publishAt` wins over `publishNow` so that an explicit time is never overridden.
 */
function resolvePublishAt(dto: { publishAt?: string; publishNow?: boolean }): Date | null {
  if (dto.publishAt) {
    return new Date(dto.publishAt);
  }

  return dto.publishNow ? new Date() : null;
}

function inputOf(dto: CreateAnnouncementDto): AnnouncementInput {
  const audienceScope = dto.audienceScope ?? AudienceScope.ALL;

  return {
    title: dto.title,
    category: dto.category ?? AnnouncementCategory.GENERAL,
    body: dto.body,
    audienceScope,
    // The database refuses an organisation-wide row that carries a department, so the
    // field is cleared here rather than relying on the client to omit it.
    departmentId: audienceScope === AudienceScope.DEPARTMENT ? (dto.departmentId ?? null) : null,
    publishAt: resolvePublishAt(dto),
    effectiveFrom: dto.effectiveFrom ?? null,
    effectiveUntil: dto.effectiveUntil ?? null,
  };
}

function partialInputOf(dto: UpdateAnnouncementDto): Partial<AnnouncementInput> {
  const input: Partial<AnnouncementInput> = {};

  if (dto.title !== undefined) input.title = dto.title;
  if (dto.category !== undefined) input.category = dto.category;
  if (dto.body !== undefined) input.body = dto.body;
  if (dto.audienceScope !== undefined) input.audienceScope = dto.audienceScope;
  if (dto.departmentId !== undefined) input.departmentId = dto.departmentId;
  // Null is meaningful here -- it returns to "the release day" -- so only absence is skipped.
  if (dto.effectiveFrom !== undefined) input.effectiveFrom = dto.effectiveFrom;
  if (dto.effectiveUntil !== undefined) input.effectiveUntil = dto.effectiveUntil;
  if (dto.publishAt !== undefined || dto.publishNow !== undefined) {
    input.publishAt = resolvePublishAt(dto);
  }

  return input;
}
