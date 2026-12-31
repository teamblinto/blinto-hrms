import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  LeaveDraft,
  LeaveOverview,
  LeavePreview,
  LeaveQueueResponse,
  LeaveRequestDetail,
  LeaveRequestItem,
  OkResponse,
  SubmitLeaveResponse,
  TeamCalendarEntry,
} from '@repo/types';
import type { Request } from 'express';

import { actorOf } from '../../common/actor';
import { DecisionsService } from './decisions.service';
import { DraftsService } from './drafts.service';
import {
  DecideLeaveDto,
  ExcuseLeaveDto,
  HistoryQueryDto,
  LeaveDraftDto,
  LeaveFormDto,
  RejectLeaveDto,
  TeamCalendarQueryDto,
} from './dto/leave.dto';
import { LeaveQueryService } from './leave-query.service';
import { PreviewService } from './preview.service';
import { RequestsService } from './requests.service';

const uuid = new ParseUUIDPipe();

@ApiTags('leave')
@Controller({ path: 'leave', version: '1' })
export class LeaveRequestsController {
  constructor(
    private readonly query: LeaveQueryService,
    private readonly requests: RequestsService,
    private readonly decisions: DecisionsService,
    private readonly drafts: DraftsService,
    private readonly previews: PreviewService,
  ) {}

  @Get('overview/:userId')
  @ApiOperation({ summary: "A person's balances, leave score and waiting count (`me` allowed)" })
  overview(@Req() req: Request, @Param('userId') userId: string): Promise<LeaveOverview> {
    const actor = actorOf(req);
    return this.query.overview(actor, userId === 'me' ? actor.id : userId);
  }

  @Get('requests')
  @ApiOperation({ summary: "One person's leave history, newest first" })
  history(@Req() req: Request, @Query() q: HistoryQueryDto): Promise<LeaveRequestItem[]> {
    const actor = actorOf(req);
    return this.requests.history(actor, q.userId ?? actor.id);
  }

  @Get('queue')
  @ApiOperation({ summary: 'Team leave requests / Leave management queue' })
  queue(@Req() req: Request): Promise<LeaveQueueResponse> {
    return this.query.queue(actorOf(req));
  }

  @Get('requests/:id')
  @ApiOperation({ summary: 'Leave request details' })
  detail(@Req() req: Request, @Param('id', uuid) id: string): Promise<LeaveRequestDetail> {
    return this.query.detail(actorOf(req), id);
  }

  @Get('draft')
  @ApiOperation({ summary: 'My saved draft, or null' })
  draft(@Req() req: Request): Promise<LeaveDraft | null> {
    return this.drafts.get(actorOf(req));
  }

  @Put('draft')
  @ApiOperation({ summary: 'Save my draft' })
  saveDraft(@Req() req: Request, @Body() dto: LeaveDraftDto): Promise<LeaveDraft> {
    return this.drafts.save(actorOf(req), dto);
  }

  @Delete('draft')
  @ApiOperation({ summary: 'Discard my draft' })
  discardDraft(@Req() req: Request): Promise<OkResponse> {
    return this.drafts.discard(actorOf(req));
  }

  @Post('preview')
  @HttpCode(200)
  @ApiOperation({ summary: 'Day count, policy calls and summary for the apply form (no writes)' })
  preview(@Req() req: Request, @Body() dto: LeaveFormDto): Promise<LeavePreview> {
    return this.previews.preview(actorOf(req), dto);
  }

  @Post('requests')
  @ApiOperation({ summary: 'Submit a leave request' })
  submit(@Req() req: Request, @Body() dto: LeaveDraftDto): Promise<SubmitLeaveResponse> {
    return this.requests.submit(actorOf(req), dto);
  }

  @Post('requests/:id/withdraw')
  @HttpCode(200)
  withdraw(@Req() req: Request, @Param('id', uuid) id: string): Promise<LeaveRequestItem> {
    return this.requests.withdraw(actorOf(req), id);
  }

  @Post('requests/:id/review')
  @HttpCode(200)
  askReview(@Req() req: Request, @Param('id', uuid) id: string): Promise<LeaveRequestItem> {
    return this.requests.askReview(actorOf(req), id);
  }

  @Post('requests/:id/keep')
  @HttpCode(200)
  keep(@Req() req: Request, @Param('id', uuid) id: string): Promise<LeaveRequestItem> {
    return this.decisions.keep(actorOf(req), id);
  }

  @Post('requests/:id/reopen')
  @HttpCode(200)
  reopen(@Req() req: Request, @Param('id', uuid) id: string): Promise<LeaveRequestItem> {
    return this.decisions.reopen(actorOf(req), id);
  }

  @Post('requests/:id/approve')
  @HttpCode(200)
  approve(
    @Req() req: Request,
    @Param('id', uuid) id: string,
    @Body() dto: DecideLeaveDto,
  ): Promise<LeaveRequestItem> {
    return this.decisions.approve(
      actorOf(req),
      id,
      dto.note ?? null,
      dto.handoverConfirmed === true,
    );
  }

  @Post('requests/:id/reject')
  @HttpCode(200)
  reject(
    @Req() req: Request,
    @Param('id', uuid) id: string,
    @Body() dto: RejectLeaveDto,
  ): Promise<LeaveRequestItem> {
    return this.decisions.reject(actorOf(req), id, dto.reason);
  }

  @Post('requests/:id/excuse')
  @HttpCode(200)
  excuse(
    @Req() req: Request,
    @Param('id', uuid) id: string,
    @Body() dto: ExcuseLeaveDto,
  ): Promise<LeaveRequestItem> {
    return this.decisions.excuse(actorOf(req), id, dto);
  }

  @Get('team-calendar')
  @ApiOperation({ summary: 'Team leave calendar entries for the 6-week grid of a month' })
  teamCalendar(
    @Req() req: Request,
    @Query() q: TeamCalendarQueryDto,
  ): Promise<TeamCalendarEntry[]> {
    return this.query.teamCalendar(actorOf(req), q.month, q.focus);
  }
}
