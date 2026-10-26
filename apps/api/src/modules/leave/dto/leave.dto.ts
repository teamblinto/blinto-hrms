import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import type { LeaveOutcome } from '@repo/types';
import { LEAVE_OUTCOME_VALUES } from '@repo/types';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

import {
  HALF_DAY_PERIOD_VALUES,
  HalfDayPeriod,
  LEAVE_DURATION_TYPE_VALUES,
  LeaveDurationType,
  LeaveRequestStatus,
  LeaveUrgency,
} from '../../../database/enums';

export class CreateLeaveRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  leaveTypeId!: string;

  @ApiProperty({ format: 'date', example: '2026-07-01' })
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  startDate!: string;

  @ApiProperty({ format: 'date', example: '2026-07-07' })
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  endDate!: string;

  @ApiProperty({ example: 'Personal travel.', maxLength: 1000 })
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  reason!: string;

  @ApiPropertyOptional({ enum: [LeaveUrgency.REGULAR, LeaveUrgency.EMERGENCY] })
  @IsOptional()
  @IsEnum(LeaveUrgency)
  urgency?: LeaveUrgency;

  @ApiPropertyOptional({
    default: true,
    description: 'False saves a draft, which holds no leave balance.',
  })
  @IsOptional()
  @IsBoolean()
  submit?: boolean;
  @ApiPropertyOptional({
    enum: LEAVE_DURATION_TYPE_VALUES,
    default: LeaveDurationType.FULL_DAY,
    description:
      'HALF_DAY is one date at 0.5 of a day, for a type that allows half days (Casual and Annual Leave). It needs halfDayPeriod, and endDate must equal startDate.',
  })
  @IsOptional()
  @IsIn(LEAVE_DURATION_TYPE_VALUES)
  durationType?: LeaveDurationType;

  @ApiPropertyOptional({ enum: HALF_DAY_PERIOD_VALUES, nullable: true })
  @ValidateIf(
    (dto: { durationType?: LeaveDurationType; halfDayPeriod?: HalfDayPeriod | null }) =>
      dto.durationType === LeaveDurationType.HALF_DAY ||
      (dto.halfDayPeriod !== undefined && dto.halfDayPeriod !== null),
  )
  @IsIn(HALF_DAY_PERIOD_VALUES, { message: 'Choose the first half or the second half of the day.' })
  halfDayPeriod?: HalfDayPeriod | null;
}

/**
 * Editing a request that has not been decided yet.
 *
 * `submit` is absent on purpose: a draft is sent with `POST /requests/:id/submit`, so an
 * edit cannot change a request's status as a side effect of saving it.
 */
export class UpdateLeaveRequestDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  leaveTypeId?: string;

  @ApiPropertyOptional({ format: 'date', example: '2026-07-01' })
  @IsOptional()
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  startDate?: string;

  @ApiPropertyOptional({ format: 'date', example: '2026-07-07' })
  @IsOptional()
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  endDate?: string;

  @ApiPropertyOptional({ example: 'Personal travel.', maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  reason?: string;

  @ApiPropertyOptional({ enum: [LeaveUrgency.REGULAR, LeaveUrgency.EMERGENCY] })
  @IsOptional()
  @IsEnum(LeaveUrgency)
  urgency?: LeaveUrgency;

  @ApiPropertyOptional({
    enum: LEAVE_DURATION_TYPE_VALUES,
    default: LeaveDurationType.FULL_DAY,
    description:
      'HALF_DAY is one date at 0.5 of a day, for a type that allows half days (Casual and Annual Leave). It needs halfDayPeriod, and endDate must equal startDate.',
  })
  @IsOptional()
  @IsIn(LEAVE_DURATION_TYPE_VALUES)
  durationType?: LeaveDurationType;

  @ApiPropertyOptional({ enum: HALF_DAY_PERIOD_VALUES, nullable: true })
  @ValidateIf(
    (dto: { durationType?: LeaveDurationType; halfDayPeriod?: HalfDayPeriod | null }) =>
      dto.durationType === LeaveDurationType.HALF_DAY ||
      (dto.halfDayPeriod !== undefined && dto.halfDayPeriod !== null),
  )
  @IsIn(HALF_DAY_PERIOD_VALUES, { message: 'Choose the first half or the second half of the day.' })
  halfDayPeriod?: HalfDayPeriod | null;
}

export class ReviewLeaveRequestDto {
  @ApiPropertyOptional({
    maxLength: 200,
    description: 'Optional when approving. Required when rejecting.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  comment?: string;
}

export class ListLeaveRequestsDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 20;

  @ApiPropertyOptional({ enum: Object.values(LeaveRequestStatus) })
  @IsOptional()
  @IsEnum(LeaveRequestStatus)
  status?: LeaveRequestStatus;

  /**
   * A finer answer than `status`, and the one the history's cards send.
   *
   * It separates the two pairs a status cannot: leave the policy approved on the spot from
   * leave a person in HR agreed to, and a request withdrawn while it waited from leave that
   * had been granted and was then called off. Given, it replaces `status` rather than
   * narrowing it, so the two can never contradict each other.
   */
  @ApiPropertyOptional({ enum: LEAVE_OUTCOME_VALUES })
  @IsOptional()
  @IsIn(LEAVE_OUTCOME_VALUES)
  outcome?: LeaveOutcome;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Restrict to one employee. Requires permission to read others.',
  })
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Restrict to one kind of leave.' })
  @IsOptional()
  @IsUUID()
  leaveTypeId?: string;

  /** Part of a first or last name, matched without regard to case. */
  @ApiPropertyOptional({ example: 'muk', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  /** Everybody you may see except yourself, and no drafts: the employee-leaves page. */
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === 'true' || value === true)
  @IsBoolean()
  others?: boolean;

  /**
   * The window a request must touch, by overlap rather than by start date.
   *
   * A leave running 28 August to 3 September belongs to September as much as to August, and
   * somebody asking what leave was taken in September means to see it. Filtering on the start
   * date alone would hide exactly the requests that span the boundary somebody is asking
   * about.
   *
   * Either end may be given on its own: a `from` with no `to` is everything since, which is
   * the common case of "this year so far".
   */
  @ApiPropertyOptional({ format: 'date', example: '2026-01-01' })
  @IsOptional()
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  from?: string;

  @ApiPropertyOptional({ format: 'date', example: '2026-12-31' })
  @IsOptional()
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  to?: string;

  /**
   * When the request was *filed*, which is a different question from when the leave is.
   *
   * `from` and `to` above are about the absence -- which days somebody is away. These two
   * are about the paperwork, and they are what the day sections on the employee-leaves page
   * are built from: "everything filed today" is a window on `appliedAt`, not on the leave.
   *
   * Full instants rather than dates, because the boundary is midnight in the reader's own
   * timezone and the server stores UTC. `filedFrom` is inclusive and `filedTo` exclusive, so
   * consecutive days can be asked for without a request landing in both or in neither.
   */
  @ApiPropertyOptional({ format: 'date-time', example: '2026-09-23T00:00:00.000Z' })
  @IsOptional()
  @IsDateString({ strict: false }, { message: 'must be an ISO date-time' })
  filedFrom?: string;

  @ApiPropertyOptional({ format: 'date-time', example: '2026-09-24T00:00:00.000Z' })
  @IsOptional()
  @IsDateString({ strict: false }, { message: 'must be an ISO date-time' })
  filedTo?: string;
}

export class LeaveYearDto {
  @ApiPropertyOptional({ example: 2026, description: 'Defaults to the current leave year.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  leaveYear?: number;
}

/**
 * Leave already taken before this system existed.
 *
 * A figure rather than a change: sending it twice sets the same number twice, so a
 * correction is simply the right value. The ceiling is a sanity bound rather than a policy
 * -- nobody has taken four hundred days in a leave year, and a slipped decimal point is the
 * realistic mistake this catches.
 */
export class SetOpeningUsedDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  leaveTypeId!: string;

  @ApiProperty({ example: 5, minimum: 0, maximum: 366 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(366)
  days!: number;

  @ApiPropertyOptional({
    example: 2026,
    description: 'Defaults to the current leave year, which is what adoption means in practice.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  leaveYear?: number;
}

export class RequestLeaveCancellationDto {
  /**
   * Why, in their words. Optional: giving days back rarely needs justifying, and a required
   * field here would be friction on the one action that costs the organisation nothing.
   *
   * Shown to whoever decides, which is the only reason to collect it at all.
   */
  @ApiPropertyOptional({ example: 'Trip cancelled, I will be at work after all.', maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

export class SetLeaveAllocationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  leaveTypeId!: string;

  /**
   * The allowance, or `null` to hand it back to the rule that would otherwise apply.
   *
   * `null` has to be sent explicitly -- an absent field is rejected -- because the two
   * possible mistakes are not equal. Sending nothing by accident and having it read as
   * "clear the override" would quietly return somebody to the default allowance, and no
   * screen would show that anything had changed.
   *
   * Zero is accepted and kept: an allowance of no days is a real answer, distinct from
   * having no allowance set.
   */
  @ApiProperty({ example: 20, minimum: 0, maximum: 366, nullable: true })
  @ValidateIf((dto: SetLeaveAllocationDto) => dto.days !== null)
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(366)
  days!: number | null;

  @ApiPropertyOptional({ example: 2026, description: 'Defaults to the current leave year.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  leaveYear?: number;
}

export class AdjustLeaveBalanceDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  leaveTypeId!: string;

  @ApiProperty({
    example: 2,
    description: 'Signed. Positive grants days, negative removes them.',
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(-365)
  @Max(365)
  days!: number;

  @ApiProperty({ example: 'Carry-over approved by management.', maxLength: 200 })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  description!: string;
}

/** The manager's answer to whether the work was handed over. */
export class SetHandoverDto {
  @ApiProperty({ description: 'True once the manager confirms the work was covered.' })
  @IsBoolean()
  done!: boolean;
}

/** Different dates the manager is suggesting for approved leave. */
export class ProposeLeaveChangeDto {
  @ApiProperty({ format: 'date', example: '2026-07-08' })
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  startDate!: string;

  @ApiProperty({ format: 'date', example: '2026-07-10' })
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  endDate!: string;

  /** Why the manager is asking. Shown to the employee, which is the only reason to collect it. */
  @ApiPropertyOptional({ example: 'The release is that week. Could you take the week after?' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
}

/** The employee's answer to a proposed change. */
export class RespondToProposalDto {
  @ApiProperty({ description: 'True moves the leave to the proposed dates; false keeps it.' })
  @IsBoolean()
  accepted!: boolean;
}

/** A manager calling off leave. A reason is required: somebody is losing days off. */
export class ProposeLeaveCancellationDto {
  /** Shown to the employee with the question. Required: they are being asked to give up days off. */
  @ApiProperty({ example: 'We need you for the audit that week.', maxLength: 200 })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  reason!: string;
}

export class LeaveScoreQueryDto {
  /** Whose score. Omitted means the caller's own, which needs no extra capability. */
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  employee?: string;

  /** Which month, as `YYYY-MM`. Omitted means the current one. */
  @ApiPropertyOptional({ example: '2026-09', pattern: '^[0-9]{4}-(0[1-9]|1[0-2])$' })
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month must look like 2026-09.' })
  month?: string;
}

/** Approving, optionally past the one-approved-per-team rule. */
export class ApproveLeaveRequestDto {
  @ApiPropertyOptional({
    default: false,
    description:
      'Explicitly authorise approval although another member of the team already holds approved leave on these dates.',
  })
  @IsOptional()
  @IsBoolean()
  overrideTeamCapacity?: boolean;

  @ApiPropertyOptional({ maxLength: 200, description: 'Required with overrideTeamCapacity.' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  overrideReason?: string;
}

/** A request evaluated before it is filed. */
export class LeavePreviewDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  leaveTypeId!: string;

  @ApiProperty({ format: 'date', example: '2026-10-25' })
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  startDate!: string;

  @ApiProperty({ format: 'date', example: '2026-10-25' })
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  endDate!: string;

  @ApiPropertyOptional({ enum: LEAVE_DURATION_TYPE_VALUES, default: LeaveDurationType.FULL_DAY })
  @IsOptional()
  @IsIn(LEAVE_DURATION_TYPE_VALUES)
  durationType: LeaveDurationType = LeaveDurationType.FULL_DAY;

  @ApiPropertyOptional({ enum: HALF_DAY_PERIOD_VALUES })
  @IsOptional()
  @IsIn(HALF_DAY_PERIOD_VALUES)
  halfDayPeriod?: HalfDayPeriod;
}

/** The window the team conflict view covers. */
export class TeamConflictsQueryDto {
  @ApiPropertyOptional({ format: 'date', description: 'Defaults to today.' })
  @IsOptional()
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  from?: string;

  @ApiPropertyOptional({ format: 'date', description: 'Defaults to ninety days after `from`.' })
  @IsOptional()
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  to?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  teamId?: string;
}

/** Keep one approved request and reject the team's other overlapping pending ones. */
export class ResolveTeamConflictDto {
  @ApiProperty({ format: 'uuid', description: 'The approved request to keep.' })
  @IsUUID()
  retainedRequestId!: string;

  @ApiProperty({
    type: [String],
    description: 'Exactly the pending requests the confirmation dialog listed.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  rejectRequestIds!: string[];

  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}
