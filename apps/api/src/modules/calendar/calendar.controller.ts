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
import { ApiTags } from '@nestjs/swagger';
import type {
  OkResponse,
  CalendarEvent,
  CalendarMonth,
  Holiday,
  SaveHolidaysResponse,
  UpcomingItem,
} from '@repo/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { UserPrincipal } from '../../common/types/request-user';
import { CalendarService } from './calendar.service';
import { HolidaysQueryDto, MonthQueryDto } from './dto/calendar-query.dto';
import { HolidayDateParam, HolidayDto, SaveHolidaysDto } from './dto/holiday.dto';
import { SaveEventDto } from './dto/save-event.dto';
import { EventsService } from './events.service';
import { HolidaysAdminService } from './holidays-admin.service';

@ApiTags('calendar')
@Controller({ path: 'calendar', version: '1' })
export class CalendarController {
  constructor(
    private readonly calendar: CalendarService,
    private readonly events: EventsService,
    private readonly holidaysAdmin: HolidaysAdminService,
  ) {}

  @Get('month')
  month(@CurrentUser() user: UserPrincipal, @Query() query: MonthQueryDto): Promise<CalendarMonth> {
    return this.calendar.month(user, query.month);
  }

  @Get('upcoming')
  upcoming(@CurrentUser() user: UserPrincipal): Promise<UpcomingItem[]> {
    return this.calendar.upcoming(user);
  }

  @Get('holidays')
  holidays(@Query() query: HolidaysQueryDto): Promise<Holiday[]> {
    return this.calendar.holidaysBetween(query.from, query.to);
  }

  @Post('holidays')
  addHolidays(
    @CurrentUser() user: UserPrincipal,
    @Body() dto: SaveHolidaysDto,
  ): Promise<SaveHolidaysResponse> {
    return this.holidaysAdmin.add(user, dto.holidays);
  }

  @Patch('holidays/:date')
  updateHoliday(
    @CurrentUser() user: UserPrincipal,
    @Param() param: HolidayDateParam,
    @Body() dto: HolidayDto,
  ): Promise<Holiday> {
    return this.holidaysAdmin.update(user, param.date, dto);
  }

  @Delete('holidays/:date')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeHoliday(
    @CurrentUser() user: UserPrincipal,
    @Param() param: HolidayDateParam,
  ): Promise<void> {
    return this.holidaysAdmin.remove(user, param.date);
  }

  @Get('events/:id')
  event(
    @CurrentUser() user: UserPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CalendarEvent> {
    return this.events.get(user, id);
  }

  @Post('events')
  create(@CurrentUser() user: UserPrincipal, @Body() dto: SaveEventDto): Promise<CalendarEvent> {
    return this.events.create(user, dto);
  }

  @Patch('events/:id')
  update(
    @CurrentUser() user: UserPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveEventDto,
  ): Promise<CalendarEvent> {
    return this.events.update(user, id, dto);
  }

  @Delete('events/:id')
  async remove(
    @CurrentUser() user: UserPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<OkResponse> {
    await this.events.remove(user, id);
    return { ok: true };
  }
}
