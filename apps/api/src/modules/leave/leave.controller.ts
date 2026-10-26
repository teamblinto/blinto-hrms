import {
  BadRequestException,
  Body,
  Controller,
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
  ApiConflictResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type {
  LeaveBalance,
  LeaveConflictGroup,
  LeavePreview,
  LeaveRequest,
  LeaveRequestSummary,
  LeaveScore,
  LeaveType,
  LeaveUsageSummary,
  PaginatedResponse,
  ResolveTeamConflictResult,
} from '@repo/types';
import type { Response } from 'express';

import { csvFilename, EXPORT_ROW_LIMIT, setCsvHeaders, toCsv, todayIso } from '../../common/csv';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { hasPermission, Permission } from '../rbac/permission';
import {
  AdjustLeaveBalanceDto,
  ApproveLeaveRequestDto,
  CreateLeaveRequestDto,
  LeavePreviewDto,
  ResolveTeamConflictDto,
  TeamConflictsQueryDto,
  UpdateLeaveRequestDto,
  LeaveScoreQueryDto,
  LeaveYearDto,
  ListLeaveRequestsDto,
  ProposeLeaveCancellationDto,
  ProposeLeaveChangeDto,
  RequestLeaveCancellationDto,
  RespondToProposalDto,
  SetHandoverDto,
  SetLeaveAllocationDto,
  SetOpeningUsedDto,
  ReviewLeaveRequestDto,
} from './dto/leave.dto';
import { LeaveEntitlementService, type EntitlementRunSummary } from './leave-entitlement.service';
import { LeaveScoreService } from './leave-score.service';
import { LeaveService } from './leave.service';

/**
 * Leave balances, requests, and decisions.
 *
 * Reads are scoped by capability rather than by route: a caller without
 * `leave:read:any` is silently narrowed to their own records instead of being refused,
 * so the same endpoint serves an employee and an HR user without the client branching.
 */
@ApiTags('leave')
@Controller({ path: 'leave', version: '1' })
export class LeaveController {
  constructor(
    private readonly leave: LeaveService,
    private readonly entitlements: LeaveEntitlementService,
    private readonly leaveScores: LeaveScoreService,
  ) {}

  @Get('balances/me')
  @Permissions(Permission.LEAVE_SELF)
  @ApiOperation({ summary: 'Own leave balances for a leave year' })
  myBalances(
    @CurrentUser('id') userId: string,
    @Query() query: LeaveYearDto,
  ): Promise<LeaveBalance[]> {
    return this.leave.balancesFor(userId, query.leaveYear);
  }

  @Get('balances/:userId')
  @ApiOperation({ summary: "Another employee's balances; anyone may read their own" })
  balancesFor(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query() query: LeaveYearDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<LeaveBalance[]> {
    this.assertMayRead(actor, userId);

    return this.leave.balancesFor(userId, query.leaveYear);
  }

  @Get('types/available')
  @Permissions(Permission.LEAVE_SELF)
  @ApiOperation({
    summary: 'The leave types you may apply for',
    description:
      'Narrower than the configuration list, which is every type the organisation has. An employment type can restrict what it opens -- a probationer or an intern is given sick leave alone -- and offering a choice the server would refuse is worse than not offering it.',
  })
  availableTypes(@CurrentUser('id') userId: string): Promise<LeaveType[]> {
    return this.leave.availableLeaveTypes(userId);
  }

  @Get('requests')
  @Permissions(Permission.LEAVE_SELF)
  @ApiOperation({
    summary: 'List leave requests, narrowed to what you may see',
    description:
      'Everybody’s with `leave:read:any`. Otherwise the people you oversee and yourself -- a manager reads their reports’ leave here, HR reads the organisation’s -- and a `userId` outside that set returns an empty page rather than widening it. With `others=true`, your own requests are left out and so are drafts: the shape of the employee-leaves page.',
  })
  async list(
    @Query() query: ListLeaveRequestsDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<PaginatedResponse<LeaveRequest>> {
    const { items, total } = await this.leave.list({
      userId: query.userId,
      // Null for whoever may read everybody's; otherwise the set the service resolves, which
      // is what stops a crafted `userId` widening the result.
      visibleUserIds: (await this.leave.visibleUserIds(actor)) ?? undefined,
      othersThan: query.others ? actor.id : undefined,
      search: query.search,
      status: query.status,
      outcome: query.outcome,
      leaveTypeId: query.leaveTypeId,
      from: query.from,
      to: query.to,
      filedFrom: query.filedFrom,
      filedTo: query.filedTo,
      page: query.page,
      pageSize: query.pageSize,
    });

    return {
      items,
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  /*
   * Ahead of `requests/:id`, which would otherwise take "summary" for an identifier. Every
   * literal route in this controller sits above the parameterised ones for that reason.
   */
  @Get('requests/summary')
  @Permissions(Permission.LEAVE_SELF)
  @ApiOperation({
    summary: 'How the same filtered history breaks down by outcome',
    description:
      'The numbers on the cards above the history, counted across the whole result rather than the page being shown. Scoped exactly as the list is: the counts can never include a request the caller could not open.',
  })
  async summary(
    @Query() query: ListLeaveRequestsDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<LeaveRequestSummary> {
    return this.leave.summary({
      userId: query.userId,
      visibleUserIds: (await this.leave.visibleUserIds(actor)) ?? undefined,
      othersThan: query.others ? actor.id : undefined,
      search: query.search,
      leaveTypeId: query.leaveTypeId,
      from: query.from,
      to: query.to,
      page: 1,
      pageSize: 1,
    });
  }

  @Get('requests/export')
  @Permissions(Permission.LEAVE_SELF)
  @ApiProduces('text/csv')
  @ApiOperation({
    summary: 'Leave history as CSV, narrowed to your own without permission',
    description:
      'The same scoping as the list endpoint: an employee exports their own requests, HR and administrators export everyone. Unpaged, but capped -- an export is for a spreadsheet, not a backup.',
  })
  async exportCsv(
    @Query() query: ListLeaveRequestsDto,
    @CurrentUser() actor: RequestUser,
    @Res({ passthrough: true }) response: Response,
  ): Promise<string> {
    const { items } = await this.leave.list({
      userId: query.userId,
      visibleUserIds: (await this.leave.visibleUserIds(actor)) ?? undefined,
      othersThan: query.others ? actor.id : undefined,
      search: query.search,
      status: query.status,
      outcome: query.outcome,
      leaveTypeId: query.leaveTypeId,
      from: query.from,
      to: query.to,
      // The day sections export themselves through these: one card, one window of filings.
      filedFrom: query.filedFrom,
      filedTo: query.filedTo,
      page: 1,
      pageSize: EXPORT_ROW_LIMIT,
    });

    const csv = toCsv(
      [
        'Employee ID',
        'Employee',
        'Leave Type',
        'Start Date',
        'End Date',
        'Days',
        'Duration',
        'Deducted From',
        'Urgency',
        'Status',
        'Reason',
        'Applied At',
        'Reviewed By',
        'Reviewed At',
        'Review Comment',
      ],
      items.map((request) => [
        request.employee.employeeId,
        request.employee.fullName,
        request.leaveTypeName,
        request.startDate,
        request.endDate,
        request.requestedDays,
        request.durationType === 'HALF_DAY'
          ? `Half day (${request.halfDayPeriod === 'FIRST_HALF' ? 'first half' : 'second half'})`
          : 'Full day',
        request.chargedLeaveType.name,
        request.urgency,
        request.status,
        request.reason,
        request.appliedAt,
        request.reviewedBy?.fullName ?? null,
        request.reviewedAt,
        request.reviewComment,
      ]),
    );

    setCsvHeaders(response, csvFilename(`leave-requests-${todayIso()}`));

    return csv;
  }

  /**
   * One person's leave score for a month: your own, or somebody else's.
   *
   * The same two rules as the attendance score. Your own is open to every employee on the
   * capability that already covers your own leave; a colleague's needs `leave:read:any`, which
   * is the rule the history endpoint applies, and it is expressed here rather than as a
   * decorator because it depends on the id that was asked for.
   */
  @Get('score')
  @Permissions(Permission.LEAVE_SELF)
  @ApiOperation({
    summary: 'A leave score for a month; anyone may read their own',
    description:
      'Defaults to the caller and the current month. Reading a colleague’s needs the capability to read anyone’s leave.',
  })
  score(
    @Query() query: LeaveScoreQueryDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<LeaveScore> {
    const userId = query.employee ?? actor.id;
    this.assertMayRead(actor, userId);

    return this.leaveScores.scoreFor(userId, query.month);
  }

  @Get('scores')
  @Permissions(Permission.LEAVE_READ_ANY)
  @ApiOperation({ summary: 'Every employee’s leave score for a month (HR and Admin)' })
  scores(@Query() query: LeaveScoreQueryDto): Promise<LeaveScore[]> {
    return this.leaveScores.scoresFor(query.month);
  }

  @Get('requests/pending')
  @Permissions(Permission.LEAVE_APPROVE_REPORTS)
  @ApiOperation({
    summary: 'The approval queue, emergencies first',
    description:
      'Scoped to what the caller may decide: their own reports for a manager, the whole organisation for HR and administrators. A request the caller may not decide is left out, since offering a decision the server refuses is a task that cannot be completed.',
  })
  pending(@CurrentUser() actor: RequestUser): Promise<LeaveRequest[]> {
    return this.leave.pending(actor);
  }

  @Get('requests/overseen')
  @Permissions(Permission.LEAVE_APPROVE_REPORTS)
  @ApiOperation({
    summary: 'Approved leave you oversee, soonest first',
    description:
      'Your reports’ approved leave -- and, for HR and administrators, that of anybody with no manager named. This is where the handover is answered and where leave that approved itself can be moved or called off. Includes the last thirty days, since a handover is often confirmed afterwards.',
  })
  overseen(@CurrentUser() actor: RequestUser): Promise<LeaveRequest[]> {
    return this.leave.overseen(actor);
  }

  @Get('requests/preview')
  @Permissions(Permission.LEAVE_SELF)
  @ApiOperation({
    summary: 'Evaluate a request before filing it',
    description:
      'What the server would do with these dates, without filing anything: the working days, which balance would pay (for a half day, Casual Leave while it can and Annual Leave otherwise), what the monthly allowance leaves, the notice verdict and its score impact, any team-mates already away, and every reason it would be refused. Submission applies exactly these rules.',
  })
  preview(
    @Query() query: LeavePreviewDto,
    @CurrentUser('id') userId: string,
  ): Promise<LeavePreview> {
    return this.leave.preview(userId, query);
  }

  @Get('usage/me')
  @Permissions(Permission.LEAVE_SELF)
  @ApiOperation({
    summary: 'Your leave year, added up',
    description:
      'Full days and half days taken, days consumed from each balance, pending days kept separate, and one row per leave date. Rejected and cancelled requests are listed but never counted.',
  })
  myUsage(
    @CurrentUser('id') userId: string,
    @Query() query: LeaveYearDto,
  ): Promise<LeaveUsageSummary> {
    return this.leave.usage(userId, query.leaveYear);
  }

  @Get('usage/:userId')
  @ApiOperation({ summary: "Another employee's leave year, added up; anyone may read their own" })
  usageFor(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query() query: LeaveYearDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<LeaveUsageSummary> {
    this.assertMayRead(actor, userId);

    return this.leave.usage(userId, query.leaveYear);
  }

  @Get('team-conflicts')
  @Permissions(Permission.LEAVE_APPROVE)
  @ApiOperation({
    summary: 'Overlapping requests from the same team, grouped (HR and Admin)',
    description:
      'Two or more pending or approved requests from one team overlapping on a date, with consecutive dates holding the same requests merged into one range. Today and the next ninety days unless a window is given.',
  })
  teamConflicts(@Query() query: TeamConflictsQueryDto): Promise<LeaveConflictGroup[]> {
    return this.leave.teamConflicts({ from: query.from, to: query.to, teamId: query.teamId });
  }

  @Post('team-conflicts/resolve')
  @Permissions(Permission.LEAVE_APPROVE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'One member already on leave: reject the other conflicting requests (HR and Admin)',
    description:
      'Keeps the named approved request and rejects exactly the listed pending requests, atomically. Every one must be pending, from the same team, overlapping the kept leave and not wholly in the past; otherwise nothing is rejected. Approved requests are never rejected by this.',
  })
  @ApiConflictResponse({
    description: 'A listed request cannot be rejected as part of this conflict.',
  })
  resolveTeamConflict(
    @Body() dto: ResolveTeamConflictDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<ResolveTeamConflictResult> {
    return this.leave.resolveTeamConflict(actor, dto);
  }

  @Get('requests/:id/conflicts')
  @Permissions(Permission.LEAVE_APPROVE)
  @ApiOperation({ summary: 'The team conflict groups one request belongs to (HR and Admin)' })
  requestConflicts(@Param('id', ParseUUIDPipe) id: string): Promise<LeaveConflictGroup[]> {
    return this.leave.teamConflicts({ requestId: id, from: '2000-01-01', to: '2100-12-31' });
  }

  @Get('requests/:id')
  @ApiOperation({ summary: 'One request' })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<LeaveRequest> {
    const request = await this.leave.findOne(id);

    // A manager may read the leave they oversee, without the organisation-wide capability:
    // it is the request they are asked to answer the handover on.
    if (
      request.employee.id !== actor.id &&
      !hasPermission(actor, Permission.LEAVE_READ_ANY) &&
      !(await this.leave.oversees(actor, request.employee.id))
    ) {
      throw new ForbiddenException('You may only view your own leave.');
    }

    return request;
  }

  @Post('requests')
  @Permissions(Permission.LEAVE_SELF)
  @ApiOperation({
    summary: 'Create a leave request, as a draft or submitted',
    description:
      'A submitted request always waits for HR -- nothing is approved automatically. It is refused if it overlaps your own leave, exceeds a monthly allowance (Casual Leave: 2 days a month, pending included), or exceeds the balance that would pay. A team-mate already away is a warning, not a refusal.',
  })
  @ApiConflictResponse({ description: 'Overlap, monthly allowance, or balance.' })
  create(
    @Body() dto: CreateLeaveRequestDto,
    @CurrentUser('id') userId: string,
  ): Promise<LeaveRequest> {
    return this.leave.create({
      userId,
      leaveTypeId: dto.leaveTypeId,
      startDate: dto.startDate,
      endDate: dto.endDate,
      reason: dto.reason,
      urgency: dto.urgency,
      durationType: dto.durationType,
      halfDayPeriod: dto.halfDayPeriod ?? null,
      submit: dto.submit ?? true,
    });
  }

  @Patch('requests/:id')
  @Permissions(Permission.LEAVE_SELF)
  @ApiOperation({
    summary: 'Edit your own request while it is still a draft or pending',
    description:
      'Refused once HR has approved or rejected it. A pending request is holding days, so its reservation is rewritten at the new amount.',
  })
  @ApiConflictResponse({ description: 'Already decided, or the new dates overlap.' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLeaveRequestDto,
    @CurrentUser('id') userId: string,
  ): Promise<LeaveRequest> {
    return this.leave.update(id, dto, userId);
  }

  @Post('requests/:id/submit')
  @Permissions(Permission.LEAVE_SELF)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Submit a draft, reserving its days' })
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
  ): Promise<LeaveRequest> {
    return this.leave.submit(id, userId);
  }

  /*
   * `leave:approve`, which is HR and the administrators. The line manager is told about every
   * request their reports file and answers the handover on the ones that are granted, but the
   * decision is one desk's -- so the capability a manager holds by managing somebody
   * (`leave:approve:reports`) opens the handover and the suggested dates, and no decision.
   * Which of the requests in reach is *this* actor's to answer is the service's call
   * (`mayDecide`); the guard only says "somebody who decides leave at all".
   */
  @Post('requests/:id/approve')
  @Permissions(Permission.LEAVE_APPROVE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Approve a pending request (HR and administrators)',
    description:
      'Deducts the days exactly once, from the balance that pays -- for a half day, chosen again now against current balances. Refused while another team member holds approved leave on overlapping dates, unless overrideTeamCapacity is set with a reason.',
  })
  @ApiConflictResponse({
    description:
      'Already processed, wholly in the past, balance exhausted, or a team-mate already approved on these dates (TEAM_CAPACITY_REACHED) -- the last can be authorised with overrideTeamCapacity and a reason.',
  })
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveLeaveRequestDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<LeaveRequest> {
    return this.leave.approve(id, actor, dto);
  }

  @Post('requests/:id/reject')
  @Permissions(Permission.LEAVE_APPROVE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Reject a pending request (HR and administrators); a reason is required',
  })
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewLeaveRequestDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<LeaveRequest> {
    if (!dto.comment?.trim()) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'A reason is required when rejecting a request.',
        details: { comment: ['A reason is required when rejecting a request.'] },
      });
    }

    return this.leave.reject(id, actor, dto.comment);
  }

  @Post('requests/:id/cancel')
  @Permissions(Permission.LEAVE_SELF)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cancel your own request or leave before it starts',
    description:
      'A draft, a pending request or approved leave cancels immediately and whatever it held comes back, exactly once. Nobody has to agree to somebody giving days back. Refused once the leave has started or finished: those days are history.',
  })
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
  ): Promise<LeaveRequest> {
    return this.leave.cancel(id, userId);
  }

  /*
   * The manager's controls over approved leave.
   *
   * All three sit behind the report-scoped capability rather than the broad one, and the
   * service then narrows further to the employee's own manager: HR and the administrators
   * are told about leave that approved itself, but the actions on it belong to the one
   * person responsible for the work.
   */

  @Put('requests/:id/handover')
  @Permissions(Permission.LEAVE_APPROVE_REPORTS)
  @ApiOperation({
    summary: 'Disabled: handover tracking is switched off',
    description:
      'Always refused with LEAVE_HANDOVER_DISABLED. No handover is recorded and no points are deducted for a missing one.',
  })
  setHandover(
    @Param('id', ParseUUIDPipe) _id: string,
    @Body() _dto: SetHandoverDto,
  ): Promise<LeaveRequest> {
    return this.leave.setHandover();
  }

  @Post('requests/:id/propose-change')
  @Permissions(Permission.LEAVE_APPROVE_REPORTS)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Suggest different dates for approved leave (the employee’s manager)',
    description:
      'Nothing moves until the employee accepts. The leave stays approved on its original dates while the question is open.',
  })
  @ApiConflictResponse({ description: 'The suggested dates overlap other leave.' })
  proposeChange(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ProposeLeaveChangeDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<LeaveRequest> {
    return this.leave.proposeChange(id, actor, dto);
  }

  @Post('requests/:id/proposal/respond')
  @Permissions(Permission.LEAVE_SELF)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Accept or decline what your manager asked: other dates, or cancelling',
    description:
      'Accepting new dates moves the leave and recharges the balance at the new working-day count; accepting a cancellation calls the leave off and returns the days. Declining keeps it exactly as approved.',
  })
  @ApiConflictResponse({ description: 'No proposal is waiting for an answer.' })
  respondToProposal(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RespondToProposalDto,
    @CurrentUser('id') userId: string,
  ): Promise<LeaveRequest> {
    return this.leave.respondToProposal(id, userId, dto.accepted);
  }

  @Post('requests/:id/propose-cancel')
  @Permissions(Permission.LEAVE_APPROVE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Ask the employee to cancel approved leave (HR and administrators); a reason is required',
    description:
      'The leave stays approved until the employee agrees. Answered through the same endpoint as a suggested change of dates; agreeing cancels the leave and returns the days.',
  })
  proposeCancellation(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ProposeLeaveCancellationDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<LeaveRequest> {
    return this.leave.proposeCancellation(id, actor, dto.reason);
  }

  @Post('requests/:id/request-cancellation')
  @Permissions(Permission.LEAVE_SELF)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Ask to cancel your own approved leave',
    description:
      'Approved leave cannot be withdrawn directly -- the days have been granted, so releasing them is a decision. This records the ask and puts it in the approval queue; the balance does not move until HR rules on it. Allowed for leave that has already started or finished, which is the case the reviewer needs to see rather than the one to forbid.',
  })
  @ApiConflictResponse({ description: 'A cancellation is already waiting for a decision.' })
  requestCancellation(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequestLeaveCancellationDto,
    @CurrentUser('id') userId: string,
  ): Promise<LeaveRequest> {
    return this.leave.requestCancellation(id, userId, dto.reason);
  }

  @Post('requests/:id/cancellation/approve')
  @Permissions(Permission.LEAVE_APPROVE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Allow a cancellation: the leave is cancelled and its days come back (HR and Admin)',
  })
  approveCancellation(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewLeaveRequestDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<LeaveRequest> {
    return this.leave.approveCancellation(id, actor, dto.comment);
  }

  @Post('requests/:id/cancellation/reject')
  @Permissions(Permission.LEAVE_APPROVE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Refuse a cancellation; the leave stands and a reason is required (HR and Admin)',
  })
  rejectCancellation(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewLeaveRequestDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<LeaveRequest> {
    if (!dto.comment?.trim()) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'A reason is required when refusing a cancellation.',
        details: { comment: ['A reason is required when refusing a cancellation.'] },
      });
    }

    return this.leave.rejectCancellation(id, actor, dto.comment);
  }

  @Post('entitlements/recalculate')
  @Permissions(Permission.CONFIG_LEAVE_TYPES)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Recalculate annual leave entitlements now (HR and Admin)',
    description:
      'Recomputes every employee entitlement for the current leave year from the eligible working days and the configured cycle. The pass runs hourly and on start-up in any case, so this only shortens the wait after a change -- and it recomputes rather than accumulates, so pressing it twice changes nothing the second time.',
  })
  @ApiOkResponse({ description: 'What the pass changed.' })
  recalculateEntitlements(): Promise<EntitlementRunSummary> {
    return this.entitlements.run();
  }

  @Post('balances/:userId/adjust')
  @Permissions(Permission.LEAVE_MANAGE_BALANCE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Grant or correct an entitlement (HR and Admin)' })
  @ApiOkResponse({ description: 'The balances after the adjustment.' })
  adjust(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: AdjustLeaveBalanceDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<LeaveBalance[]> {
    return this.leave.adjustBalance(
      userId,
      dto.leaveTypeId,
      dto.days,
      dto.description,
      actorUserId,
    );
  }

  @Put('balances/:userId/opening')
  @Permissions(Permission.LEAVE_SET_OPENING_BALANCE)
  @ApiOperation({
    summary: 'Record leave taken before this system existed (Admin only)',
    description:
      "For an organisation adopting the software mid-year: the days somebody had already taken, which no leave request here describes. Counted as taken rather than deducted from the entitlement, so the employee's own card agrees with their memory of the year. Administrators only, and separate from an adjustment -- that grants or corrects an entitlement and is HR's work, while this states a fact about the past that nothing in the system can check.",
  })
  @ApiOkResponse({ description: 'The balances after the figure was recorded.' })
  setOpeningUsed(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: SetOpeningUsedDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<LeaveBalance[]> {
    return this.leave.setOpeningUsed(userId, dto.leaveTypeId, dto.days, actorUserId, dto.leaveYear);
  }

  @Put('balances/:userId/allocation')
  @Permissions(Permission.LEAVE_SET_ALLOCATION)
  @ApiOperation({
    summary: 'Set a leave allowance by hand (Admin only)',
    description:
      "Replaces what this employee is entitled to for the year, whatever the leave type grants or the accrual has credited -- for somebody on negotiated terms. Send `days: null` to hand the allowance back to the rule; zero is kept as a real allowance of no days. Administrators only, and distinct from both neighbours: an adjustment corrects an entitlement by a few days and is HR's, while an opening figure states what was already taken.",
  })
  @ApiOkResponse({ description: 'The balances after the allowance was set.' })
  setAllocation(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: SetLeaveAllocationDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<LeaveBalance[]> {
    return this.leave.setAllocation(userId, dto.leaveTypeId, dto.days, actorUserId, dto.leaveYear);
  }

  /** Own records are always readable; anyone else's needs the capability. */
  private assertMayRead(actor: RequestUser, ownerId: string): void {
    if (ownerId !== actor.id && !hasPermission(actor, Permission.LEAVE_READ_ANY)) {
      throw new ForbiddenException('You may only view your own leave.');
    }
  }
}
