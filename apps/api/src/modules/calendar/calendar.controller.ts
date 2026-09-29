import {
  BadRequestException,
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
  Res,
} from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { CalendarEntry, CompanyEvent, PaginatedResponse } from '@repo/types';
import type { Response } from 'express';

import { csvFilename, setCsvHeaders, toCsv } from '../../common/csv';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { AudienceScope } from '../../database/enums';
import { hasPermission, Permission } from '../rbac/permission';
import { CalendarService, type CalendarReader, type CompanyEventInput } from './calendar.service';
import {
  CalendarRangeDto,
  CreateCompanyEventDto,
  ListCompanyEventsDto,
  UpdateCompanyEventDto,
  UpcomingQueryDto,
} from './dto/calendar.dto';

/** Longest span a single request may ask for, so one query cannot scan years of data. */
const MAX_RANGE_DAYS = 400;

/**
 * The shared calendar.
 *
 * `GET /calendar` merges four sources into one list: approved leave, public holidays,
 * company events, and computed work anniversaries. Only company events are writable here
 * -- leave goes through the leave workflow because it maintains balances, and holidays
 * through `configuration` because leave counting and absence detection read them too.
 */
@ApiTags('calendar')
@Controller({ path: 'calendar', version: '1' })
export class CalendarController {
  constructor(private readonly calendar: CalendarService) {}

  @Get()
  @ApiOperation({
    summary: 'Everything on the calendar between two dates',
    description:
      "Merges approved leave, holidays, company events, and work anniversaries. Non-managers see colleagues' leave without the leave type, and only the events addressed to them.",
  })
  entries(
    @Query() query: CalendarRangeDto,
    @CurrentUser() user: RequestUser,
  ): Promise<CalendarEntry[]> {
    this.assertRange(query.from, query.to);

    return this.calendar.entries({ from: query.from, to: query.to }, readerOf(user));
  }

  @Get('export')
  @ApiProduces('text/csv')
  @ApiOperation({
    summary: 'The calendar between two dates as CSV',
    description:
      'Exactly what the grid shows, and filtered the same way: a non-manager exports a colleague’s leave without its type, and only the events addressed to them. An export cannot reveal more than the screen it came from.',
  })
  async exportCsv(
    @Query() query: CalendarRangeDto,
    @CurrentUser() user: RequestUser,
    @Res({ passthrough: true }) response: Response,
  ): Promise<string> {
    this.assertRange(query.from, query.to);

    const entries = await this.calendar.entries({ from: query.from, to: query.to }, readerOf(user));

    const csv = toCsv(
      [
        'Start Date',
        'End Date',
        'Kind',
        'Title',
        'Person',
        'Start Time',
        'End Time',
        'Location',
        'Audience',
        'Description',
      ],
      entries.map((entry) => [
        entry.startDate,
        entry.endDate,
        entry.kind,
        entry.title,
        entry.person?.fullName ?? null,
        entry.startTime,
        entry.endTime,
        entry.location,
        entry.audienceLabel,
        entry.description,
      ]),
    );

    setCsvHeaders(response, csvFilename(`calendar-${query.from}-to-${query.to}`));

    return csv;
  }

  @Get('upcoming')
  @ApiOperation({ summary: 'The next few entries from today, for the dashboard feed' })
  upcoming(
    @Query() query: UpcomingQueryDto,
    @CurrentUser() user: RequestUser,
  ): Promise<CalendarEntry[]> {
    return this.calendar.upcoming(query.limit, readerOf(user));
  }

  @Get('events')
  @ApiOperation({
    summary: 'Company events visible to the caller, filterable by lifecycle',
    description:
      'The history view reads every lifecycle; the dashboard asks for `lifecycle=CURRENT,UPCOMING`. Past events are kept, never deleted, so they stay listable with `lifecycle=PAST`.',
  })
  listEvents(
    @Query() query: ListCompanyEventsDto,
    @CurrentUser() user: RequestUser,
  ): Promise<PaginatedResponse<CompanyEvent>> {
    return this.calendar.listEvents(
      { page: query.page, pageSize: query.pageSize, lifecycle: query.lifecycle },
      readerOf(user),
    );
  }

  @Get('events/:id')
  @ApiOperation({ summary: 'One company event' })
  findEvent(@Param('id', ParseUUIDPipe) id: string): Promise<CompanyEvent> {
    return this.calendar.findEvent(id);
  }

  @Post('events')
  @Permissions(Permission.EVENT_MANAGE)
  @ApiOperation({
    summary: 'Create a company event (HR and Admin)',
    description:
      'For meetings, socials, and similar occasions. Leave is filed through `/leave`, and public holidays through `/configuration/holidays`.',
  })
  @ApiForbiddenResponse({ description: 'Insufficient permissions.' })
  createEvent(
    @Body() dto: CreateCompanyEventDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<CompanyEvent> {
    return this.calendar.createEvent(inputOf(dto), actorUserId);
  }

  @Patch('events/:id')
  @Permissions(Permission.EVENT_MANAGE)
  @ApiOperation({ summary: 'Edit a company event (HR and Admin)' })
  updateEvent(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCompanyEventDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<CompanyEvent> {
    return this.calendar.updateEvent(id, partialInputOf(dto), actorUserId);
  }

  @Delete('events/:id')
  @Permissions(Permission.EVENT_MANAGE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Cancel a company event (HR and Admin)' })
  @ApiNoContentResponse()
  cancelEvent(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') actorUserId: string,
  ): Promise<void> {
    return this.calendar.cancelEvent(id, actorUserId);
  }

  /** One range rule, applied to both the grid and the export it is built from. */
  private assertRange(from: string, to: string): void {
    if (to < from) {
      throw new BadRequestException('`to` cannot fall before `from`.');
    }

    if (daysBetween(from, to) > MAX_RANGE_DAYS) {
      throw new BadRequestException(
        `A range may not span more than ${String(MAX_RANGE_DAYS)} days.`,
      );
    }
  }
}

function readerOf(user: RequestUser): CalendarReader {
  return {
    userId: user.id,
    managesEvents: hasPermission(user, Permission.EVENT_MANAGE),
    readsAnyLeave: hasPermission(user, Permission.LEAVE_READ_ANY),
    departmentId: user.departmentId,
  };
}

function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);

  return Math.round((end - start) / 86_400_000);
}

function inputOf(dto: CreateCompanyEventDto): CompanyEventInput {
  const visibilityScope = dto.visibilityScope ?? AudienceScope.ALL;

  return {
    title: dto.title,
    description: dto.description ?? null,
    startDate: dto.startDate,
    // A single-day event is stored with both bounds equal, which is what keeps the month
    // overlap query free of `coalesce` and able to use its index.
    endDate: dto.endDate ?? dto.startDate,
    startTime: dto.startTime ?? null,
    endTime: dto.endTime ?? null,
    location: dto.location ?? null,
    visibilityScope,
    departmentId: visibilityScope === AudienceScope.DEPARTMENT ? (dto.departmentId ?? null) : null,
  };
}

function partialInputOf(dto: UpdateCompanyEventDto): Partial<CompanyEventInput> {
  const input: Partial<CompanyEventInput> = {};

  if (dto.title !== undefined) input.title = dto.title;
  if (dto.description !== undefined) input.description = dto.description;
  if (dto.startDate !== undefined) input.startDate = dto.startDate;
  if (dto.endDate !== undefined) input.endDate = dto.endDate;
  if (dto.startTime !== undefined) input.startTime = dto.startTime;
  if (dto.endTime !== undefined) input.endTime = dto.endTime;
  if (dto.location !== undefined) input.location = dto.location;
  if (dto.visibilityScope !== undefined) input.visibilityScope = dto.visibilityScope;
  if (dto.departmentId !== undefined) input.departmentId = dto.departmentId;

  return input;
}
