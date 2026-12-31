import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  AttendanceDay,
  CorrectionHistoryRow,
  CorrectionRow,
  CorrectionSummary,
} from '@repo/types';

import { actorOf } from '../../common/actor';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { UserPrincipal } from '../../common/types/request-user';
import { CorrectionsService } from './corrections.service';
import {
  ApproveCorrectionDto,
  CreateAttendanceExceptionDto,
  CreateCorrectionDto,
  RejectCorrectionDto,
} from './dto/attendance.dto';
import { ExceptionsService } from './exceptions.service';
import { ReportsService } from './reports.service';

@ApiTags('attendance')
@Controller({ path: 'attendance', version: '1' })
export class CorrectionsController {
  constructor(
    private readonly corrections: CorrectionsService,
    private readonly exceptions: ExceptionsService,
    private readonly reports: ReportsService,
  ) {}

  @Get('corrections/history')
  @ApiOperation({ summary: 'Decided corrections and exceptions (HR, Admin, Owner)' })
  history(@CurrentUser() user: UserPrincipal): Promise<CorrectionHistoryRow[]> {
    return this.reports.correctionHistory(actorOf(user));
  }

  @Get('corrections')
  @ApiOperation({ summary: 'Pending correction requests (HR, Admin, Owner)' })
  pending(@CurrentUser() user: UserPrincipal): Promise<CorrectionRow[]> {
    return this.corrections.pending(actorOf(user));
  }

  @Post('corrections')
  @ApiOperation({ summary: 'Request a time correction or an exception for an own day' })
  create(
    @Body() dto: CreateCorrectionDto,
    @CurrentUser() user: UserPrincipal,
  ): Promise<CorrectionSummary> {
    return this.corrections.create(actorOf(user), dto);
  }

  @Post('corrections/:id/approve')
  @ApiOperation({ summary: 'Approve a correction (optionally as an exception)' })
  approve(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ApproveCorrectionDto,
    @CurrentUser() user: UserPrincipal,
  ): Promise<CorrectionRow> {
    return this.corrections.approve(actorOf(user), id, dto);
  }

  @Post('corrections/:id/reject')
  @ApiOperation({ summary: 'Reject a correction' })
  reject(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: RejectCorrectionDto,
    @CurrentUser() user: UserPrincipal,
  ): Promise<CorrectionRow> {
    return this.corrections.reject(actorOf(user), id, dto);
  }

  @Post('exceptions')
  @ApiOperation({ summary: 'Mark a late or missed day as an exception' })
  markException(
    @Body() dto: CreateAttendanceExceptionDto,
    @CurrentUser() user: UserPrincipal,
  ): Promise<AttendanceDay> {
    return this.exceptions.mark(actorOf(user), dto);
  }
}
