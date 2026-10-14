import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type {
  AttendanceDay,
  AttendanceScore,
  LateReport,
  PunctualityReport,
  TodayAttendance,
  TodayOverview,
  WorkforceStatus,
} from '@repo/types';
import type { Response } from 'express';

import { csvFilename, EXPORT_ROW_LIMIT, setCsvHeaders, toCsv } from '../../common/csv';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { AttendanceSource } from '../../database/enums';
import { hasPermission, Permission } from '../rbac/permission';
import { UsersService } from '../users/users.service';
import { buildSummaryRows, SUMMARY_HEADERS } from './attendance-summary-csv';
import { AttendanceService } from './attendance.service';
import {
  AttendanceExportDto,
  AttendanceRangeDto,
  AdjustClockInDto,
  CorrectAttendanceDto,
  LateReportDto,
  PunctualityQueryDto,
  MarkAbsenceDto,
  ScoreQueryDto,
} from './dto/attendance.dto';

/**
 * Attendance for the signed-in user, plus the organisation-wide views.
 *
 * The `/me` routes need no identifier: taking the user from the token rather than the
 * path removes any chance of one employee clocking in as another.
 */
@ApiTags('attendance')
@Controller({ path: 'attendance', version: '1' })
export class AttendanceController {
  constructor(
    private readonly attendance: AttendanceService,
    private readonly users: UsersService,
  ) {}

  @Post('clock-in')
  @Permissions(Permission.ATTENDANCE_SELF)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Start a work session for today' })
  @ApiOkResponse({ description: "Today's status after clocking in." })
  clockIn(@CurrentUser() user: RequestUser): Promise<TodayAttendance> {
    return this.attendance.clockIn(user.id, {
      actorUserId: user.id,
      source: AttendanceSource.WEB,
    });
  }

  @Post('clock-out')
  @Permissions(Permission.ATTENDANCE_SELF)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'End the open work session' })
  @ApiBadRequestResponse({ description: 'Not currently clocked in.' })
  clockOut(@CurrentUser() user: RequestUser): Promise<TodayAttendance> {
    return this.attendance.clockOut(user.id, {
      actorUserId: user.id,
      source: AttendanceSource.WEB,
    });
  }

  @Get('me/today')
  @Permissions(Permission.ATTENDANCE_SELF)
  @ApiOperation({ summary: "Today's status card" })
  today(@CurrentUser('id') userId: string): Promise<TodayAttendance> {
    return this.attendance.today(userId);
  }

  @Get('me/recent')
  @Permissions(Permission.ATTENDANCE_SELF)
  @ApiOperation({ summary: 'The last five working days, absences included' })
  recent(@CurrentUser('id') userId: string): Promise<AttendanceDay[]> {
    return this.attendance.recentWorkingDays(userId);
  }

  @Get('me/history')
  @Permissions(Permission.ATTENDANCE_SELF)
  @ApiOperation({ summary: 'Own attendance over a date range' })
  history(
    @CurrentUser('id') userId: string,
    @Query() range: AttendanceRangeDto,
  ): Promise<AttendanceDay[]> {
    return this.attendance.history(userId, range.from, range.to);
  }

  @Get('export')
  @Permissions(Permission.ATTENDANCE_SELF)
  @ApiProduces('text/csv')
  @ApiOperation({
    summary: 'Attendance over a date range as CSV',
    description:
      'An employee exports their own. HR and administrators export the whole organisation by default, or one person by passing `userId`. Without the capability that parameter is ignored rather than refused, so it cannot be used to read a colleague.',
  })
  async exportCsv(
    @Query() range: AttendanceExportDto,
    @CurrentUser() actor: RequestUser,
    @Res({ passthrough: true }) response: Response,
  ): Promise<string> {
    const mayReadAny = hasPermission(actor, Permission.ATTENDANCE_READ_ANY);
    const headers = [
      'Employee ID',
      'Employee',
      'Date',
      'Status',
      'First Clock In',
      'Last Clock Out',
      'Hours Worked',
      'Needs Review',
      'Note',
    ];

    // Hours rather than seconds throughout: the column is read by a person, and a
    // spreadsheet sums decimal hours without anybody writing a conversion.
    const toRow = (
      day: AttendanceDay,
      employeeId: string | null,
      employeeName: string,
    ): (string | number | null)[] => [
      employeeId,
      employeeName,
      day.attendanceDate,
      day.attendanceStatus,
      day.firstClockInAt,
      day.lastClockOutAt,
      (day.totalWorkSeconds / 3600).toFixed(2),
      day.requiresReview ? 'Yes' : 'No',
      day.note,
    ];

    // Everyone, one person, or yourself -- decided here rather than in the query, so the
    // narrowing for an employee is impossible to skip.
    const rows =
      mayReadAny && !range.userId
        ? (await this.attendance.historyForAll(range.from, range.to, EXPORT_ROW_LIMIT)).map(
            (entry) => toRow(entry.day, entry.employeeId, entry.employeeName),
          )
        : await this.ownRows(mayReadAny && range.userId ? range.userId : actor.id, range, toRow);

    setCsvHeaders(response, csvFilename(`attendance-${range.from}-to-${range.to}`));

    return toCsv(headers, rows);
  }

  /**
   * The day-by-day summary sheet as CSV.
   *
   * The same scoping as the raw export beside it: an employee gets their own, and `userId` is
   * ignored rather than refused without the capability to read anybody's -- so the parameter
   * cannot be used to read a colleague. Omitting it as HR or an administrator gives everybody,
   * which is what the "All employees" option on the page sends.
   */
  @Get('summary-export')
  @Permissions(Permission.ATTENDANCE_SELF)
  @ApiProduces('text/csv')
  @ApiOperation({
    summary: 'Attendance summary over a date range as CSV',
    description:
      'One row per person per day across the range, including days with nothing recorded, with late / in time / on leave answered for each and the month’s attendance score against it. Totals for each person follow at the foot of the sheet. Times are the office’s own clock to the minute, which is what keeps a spreadsheet from showing a column of hashes.',
  })
  async summaryExport(
    @Query() range: AttendanceExportDto,
    @CurrentUser() actor: RequestUser,
    @Res({ passthrough: true }) response: Response,
  ): Promise<string> {
    const mayReadAny = hasPermission(actor, Permission.ATTENDANCE_READ_ANY);

    /*
     * Whose sheet: everybody, one person, or yourself.
     *
     * Decided here rather than in the query, so the narrowing for an employee without the
     * capability cannot be skipped by any shape of request.
     */
    const userIds = mayReadAny
      ? range.userId
        ? [range.userId]
        : (await this.users.findWorkforce()).map((person) => person.id)
      : [actor.id];

    const sheets = await this.attendance.summarySheet(range.from, range.to, userIds);

    setCsvHeaders(response, csvFilename(`attendance-summary-${range.from}-to-${range.to}`));

    return toCsv([...SUMMARY_HEADERS], buildSummaryRows(sheets));
  }

  /** One person's rows, with their name repeated on each so both files share a shape. */
  private async ownRows(
    userId: string,
    range: AttendanceExportDto,
    toRow: (
      day: AttendanceDay,
      employeeId: string | null,
      employeeName: string,
    ) => (string | number | null)[],
  ): Promise<(string | number | null)[][]> {
    const [days, person] = await Promise.all([
      this.attendance.history(userId, range.from, range.to),
      this.users.getById(userId),
    ]);

    return days.map((day) =>
      toRow(day, person.employeeId, `${person.firstName} ${person.lastName}`.trim()),
    );
  }

  @Get('late-report')
  @Permissions(Permission.ATTENDANCE_LATE_REPORT)
  @ApiOperation({
    summary: 'Late arrivals for one month',
    description:
      'Any month there are records for, including months long past: attendance history is never deleted, so a report answers the same years later as it did at the time. Only employees with at least one late day are returned.',
  })
  lateReport(@Query() query: LateReportDto): Promise<LateReport> {
    return this.attendance.lateReport(query.month);
  }

  /**
   * Punctuality for a month, banded, for a system outside this one.
   *
   * Built for an API key rather than for a screen: `attendance:late-report` is one of the
   * capabilities a key may carry, and the response is four lists of counts with no
   * identifiers in them -- a name, how many days the office was open, how many of those the
   * person was late, how many they were not, and what proportion they were present for.
   * Nothing here says who reports to whom or what anybody earns, because the question being
   * asked does not need it and a standing credential should carry out only what it asked for.
   */
  @Get('punctuality')
  @Permissions(Permission.ATTENDANCE_LATE_REPORT)
  @ApiOperation({
    summary: 'Everybody’s punctuality for a month, in four bands',
    description:
      'A: never late. B: late once. C: late twice. D: late more than twice. Late means a first clock-in after the cut-off in the attendance policy that was in force on the day, so a month already past keeps reporting the rules as they were at the time. Working days are the month to date -- the office’s own weekdays, less holidays, from the employee’s joining date where they joined mid-month.',
  })
  punctuality(@Query() query: PunctualityQueryDto): Promise<PunctualityReport> {
    return this.attendance.punctuality(query.month);
  }

  @Get('workforce')
  @Permissions(Permission.ATTENDANCE_BOARD)
  @ApiOperation({ summary: 'Who is clocked in, on leave, or yet to start' })
  workforce(): Promise<WorkforceStatus> {
    return this.attendance.workforceStatus();
  }

  /**
   * The dashboard's four figures and the roster behind them.
   *
   * `attendance:read:any` rather than the narrower board capability: this names every
   * colleague's arrival time, who is missing, and who is on what leave -- a manager's view of
   * the workforce, not the "who is in right now" board every employee may read. Whoever holds
   * the history capability can already see all of it one person at a time.
   */
  /**
   * One person's attendance score for a month: your own, or somebody else's.
   *
   * Your own is open to every employee, on the capability that already covers reading your own
   * attendance -- a figure somebody is measured by that they cannot see is a figure they
   * cannot act on. Somebody else's needs `attendance:read:any`, the same rule the history
   * endpoint applies, and expressed here rather than as a decorator for the same reason: it
   * depends on the id that was asked for, which a guard cannot see.
   */
  @Get('score')
  @Permissions(Permission.ATTENDANCE_SELF)
  @ApiOperation({
    summary: 'An attendance score for a month; anyone may read their own',
    description:
      'Defaults to the caller and the current month. Reading a colleague’s needs the capability to read anyone’s attendance.',
  })
  async score(
    @Query() query: ScoreQueryDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AttendanceScore> {
    const userId = query.employee ?? actor.id;

    await this.assertMayRead(actor, userId, 'You may only view your own attendance score.');

    return this.attendance.scoreFor(userId, query.month);
  }

  /**
   * Everybody's, for HR and administrators.
   *
   * `attendance:read:any` rather than the self capability, for the obvious reason, and worst
   * first: this list is read to find the people who need a conversation.
   */
  @Get('scores')
  @Permissions(Permission.ATTENDANCE_READ_ANY)
  @ApiOperation({ summary: 'Every employee’s attendance score for a month (HR and Admin)' })
  scores(@Query() query: ScoreQueryDto): Promise<AttendanceScore[]> {
    return this.attendance.scoresFor(query.month);
  }

  @Get('today')
  @Permissions(Permission.ATTENDANCE_READ_ANY)
  @ApiOperation({ summary: 'Today across the workforce, with the people behind each figure' })
  @ApiOkResponse({ description: 'Counts, the roster, and what needs attention.' })
  todayOverview(): Promise<TodayOverview> {
    return this.attendance.todayOverview();
  }

  @Get('review-queue')
  @Permissions(Permission.ATTENDANCE_CORRECT)
  @ApiOperation({ summary: 'Days the system closed automatically and HR should confirm' })
  reviewQueue(): Promise<AttendanceDay[]> {
    return this.attendance.needingReview();
  }

  @Get('users/:userId')
  @ApiOperation({ summary: "Another user's attendance; anyone may read their own" })
  async historyFor(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query() range: AttendanceRangeDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AttendanceDay[]> {
    // Expressed here rather than as a decorator because the rule depends on the
    // requested id, which a guard cannot see without duplicating routing knowledge.
    await this.assertMayRead(actor, userId, 'You may only view your own attendance.');

    return this.attendance.history(userId, range.from, range.to);
  }

  /**
   * The manager's mark on a day: an unauthorised absence, in their judgement.
   *
   * A day with no clock-in costs nothing on its own -- a missing badge is as often a
   * forgotten one -- so this is what makes it count. The employee's named manager only, and
   * the service enforces that; the capability here just opens the route to managers.
   */
  @Put('users/:userId/absences/:date')
  @Permissions(Permission.LEAVE_APPROVE_REPORTS)
  @ApiOperation({
    summary: 'Mark a past day as an unauthorised absence (the employee’s manager)',
    description:
      'Costs the employee twenty points on their attendance score for that month. Marking a day again replaces the note. Withdraw it with DELETE.',
  })
  markAbsence(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Param('date') date: string,
    @Body() dto: MarkAbsenceDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AttendanceDay> {
    return this.attendance.markAbsence(userId, assertIsoDate(date), actor, dto.note);
  }

  @Put('users/:userId/days/:date/clock-in')
  @Permissions(Permission.ATTENDANCE_CORRECT)
  @ApiOperation({
    summary: 'Set when an employee clocked in on a day (HR, or whoever is granted it)',
    description:
      'Today or an earlier day. The day is judged again as on time, within grace, or late by the rules in force that day, and the first work session moves with it. No reason is needed; the audit log keeps the before and after.',
  })
  adjustClockIn(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Param('date') date: string,
    @Body() dto: AdjustClockInDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<AttendanceDay> {
    return this.attendance.adjustClockIn(userId, assertIsoDate(date), dto.time, actorUserId);
  }

  @Delete('users/:userId/absences/:date')
  @Permissions(Permission.LEAVE_APPROVE_REPORTS)
  @ApiOperation({ summary: 'Withdraw the mark; the day goes back to unconfirmed' })
  unmarkAbsence(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Param('date') date: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<AttendanceDay> {
    return this.attendance.unmarkAbsence(userId, assertIsoDate(date), actor);
  }

  /**
   * Own records are always readable; anybody else's needs the capability -- or being their
   * named manager, who has to see the days to judge them.
   */
  private async assertMayRead(actor: RequestUser, userId: string, refusal: string): Promise<void> {
    if (
      userId !== actor.id &&
      !hasPermission(actor, Permission.ATTENDANCE_READ_ANY) &&
      !(await this.attendance.manages(actor, userId))
    ) {
      throw new ForbiddenException(refusal);
    }
  }

  @Patch(':recordId')
  @Permissions(Permission.ATTENDANCE_CORRECT)
  @ApiOperation({ summary: 'Correct a day and clear its review flag (HR and Admin)' })
  correct(
    @Param('recordId', ParseUUIDPipe) recordId: string,
    @Body() dto: CorrectAttendanceDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<AttendanceDay> {
    return this.attendance.correct(
      recordId,
      {
        ...(dto.firstClockInAt ? { firstClockInAt: new Date(dto.firstClockInAt) } : {}),
        ...(dto.lastClockOutAt ? { lastClockOutAt: new Date(dto.lastClockOutAt) } : {}),
        ...(dto.note === undefined ? {} : { note: dto.note }),
      },
      actorUserId,
    );
  }
}

/** A route parameter that has to be a `YYYY-MM-DD` date, refused as a 400 rather than a 500. */
function assertIsoDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
    throw new BadRequestException({
      code: 'VALIDATION_FAILED',
      message: 'The date must look like 2026-09-18.',
    });
  }

  return value;
}
