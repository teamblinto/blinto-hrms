import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  AttendanceExport,
  AttendanceMonth,
  AttendanceWarning,
  ClockRow,
  LateOverview,
  LateRecord,
  MonthlyAttendance,
  RosterResponse,
  WhereaboutsRow,
} from '@repo/types';

import { actorOf } from '../../common/actor';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { UserPrincipal } from '../../common/types/request-user';
import {
  DecideWarningDto,
  ExportQueryDto,
  IssueWarningDto,
  MonthQueryDto,
  RespondWarningDto,
  RosterQueryDto,
} from './dto/attendance.dto';
import { LateService } from './late.service';
import { MonthService } from './month.service';
import { ReportsService } from './reports.service';
import { TeamService } from './team.service';

const uuid = new ParseUUIDPipe();

@ApiTags('attendance')
@Controller({ path: 'attendance', version: '1' })
export class AttendanceController {
  constructor(
    private readonly months: MonthService,
    private readonly team: TeamService,
    private readonly late: LateService,
    private readonly reports: ReportsService,
  ) {}

  @Get('users/:userId/month')
  @ApiOperation({ summary: "A person's attendance month (`me` allowed)" })
  month(
    @Param('userId') userId: string,
    @Query() query: MonthQueryDto,
    @CurrentUser() user: UserPrincipal,
  ): Promise<AttendanceMonth> {
    return this.months.month(actorOf(user), userId, query.month);
  }

  @Get('roster')
  @ApiOperation({ summary: 'Daily roster for Team attendance' })
  roster(
    @Query() query: RosterQueryDto,
    @CurrentUser() user: UserPrincipal,
  ): Promise<RosterResponse> {
    return this.team.roster(actorOf(user), query);
  }

  @Get('workforce')
  @ApiOperation({ summary: 'Workforce Status: whereabouts of colleagues, no times' })
  workforce(@CurrentUser() user: UserPrincipal): Promise<WhereaboutsRow[]> {
    return this.team.workforce(actorOf(user));
  }

  @Get('workforce/clock')
  @ApiOperation({ summary: 'Workforce clock in today (HR, Admin, Owner)' })
  workforceClock(@CurrentUser() user: UserPrincipal): Promise<ClockRow[]> {
    return this.team.workforceClock(actorOf(user));
  }

  @Get('monthly')
  @ApiOperation({ summary: 'Attendance counts of a month for everyone the caller can look up' })
  monthly(
    @Query() query: MonthQueryDto,
    @CurrentUser() user: UserPrincipal,
  ): Promise<MonthlyAttendance> {
    return this.reports.monthly(actorOf(user), query.month);
  }

  @Get('export')
  @ApiOperation({ summary: "Everyone's days of a month, for the CSV (HR, Admin, Owner)" })
  export(
    @Query() query: ExportQueryDto,
    @CurrentUser() user: UserPrincipal,
  ): Promise<AttendanceExport> {
    return this.reports.export(actorOf(user), query.month);
  }

  @Get('late')
  @ApiOperation({ summary: 'Late days and warnings of the team' })
  lateOverview(@CurrentUser() user: UserPrincipal): Promise<LateOverview> {
    return this.late.overview(actorOf(user));
  }

  @Get('late/:userId')
  @ApiOperation({ summary: "One person's late days and warnings this year" })
  lateRecord(
    @Param('userId', uuid) userId: string,
    @CurrentUser() user: UserPrincipal,
  ): Promise<LateRecord> {
    return this.late.record(actorOf(user), userId);
  }

  @Get('warnings/mine')
  @ApiOperation({ summary: "The caller's attendance warnings" })
  myWarnings(@CurrentUser() user: UserPrincipal): Promise<AttendanceWarning[]> {
    return this.late.mine(actorOf(user));
  }

  @Post('warnings')
  @ApiOperation({ summary: 'Issue an attendance warning (HR, Admin, Owner)' })
  issueWarning(
    @Body() dto: IssueWarningDto,
    @CurrentUser() user: UserPrincipal,
  ): Promise<LateRecord> {
    return this.late.issue(actorOf(user), dto.userId, dto.message);
  }

  @Post('warnings/:id/decision')
  @HttpCode(200)
  @ApiOperation({ summary: 'Confirm or withdraw a warning' })
  decideWarning(
    @Param('id', uuid) id: string,
    @Body() dto: DecideWarningDto,
    @CurrentUser() user: UserPrincipal,
  ): Promise<LateRecord> {
    return this.late.decide(actorOf(user), id, dto.confirm, dto.note ?? null);
  }

  @Post('warnings/:id/response')
  @HttpCode(200)
  @ApiOperation({ summary: 'Respond to your own warning' })
  respondWarning(
    @Param('id', uuid) id: string,
    @Body() dto: RespondWarningDto,
    @CurrentUser() user: UserPrincipal,
  ): Promise<AttendanceWarning[]> {
    return this.late.respond(actorOf(user), id, dto.text);
  }

  @Post('warnings/:id/read')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark the decision of your warning as read' })
  readWarning(
    @Param('id', uuid) id: string,
    @CurrentUser() user: UserPrincipal,
  ): Promise<AttendanceWarning[]> {
    return this.late.markRead(actorOf(user), id);
  }
}
