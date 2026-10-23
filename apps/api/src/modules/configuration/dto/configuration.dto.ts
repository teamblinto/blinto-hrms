import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { WELCOME_TEMPLATE_MAX } from '@repo/types';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsHexColor,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

import { LEAVE_AUTO_APPROVAL_VALUES, LeaveAutoApproval } from '../../../database/enums';

/** `HH:MM` or `HH:MM:SS`, which is what a PostgreSQL `time` column accepts. */
const CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

export class IncludeInactiveDto {
  @ApiPropertyOptional({ default: false, description: 'Include deactivated rows.' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === 'true' || value === true)
  @IsBoolean()
  includeInactive?: boolean;
}

export class CreateNamedDto {
  @ApiProperty({ example: 'Engineering', maxLength: 100 })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}

export class UpdateNamedDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ description: 'Set false to retire without deleting.' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

/** One band of a notice policy: leave up to this long needs this many days' warning. */
export class LeavePolicyTierDto {
  @ApiProperty({
    example: 3,
    description: 'The longest request, in working days, this band covers.',
  })
  @IsInt()
  @Min(1)
  @Max(365)
  upToDays!: number;

  @ApiProperty({ example: 10, description: 'Calendar days of notice this band requires.' })
  @IsInt()
  @Min(0)
  @Max(365)
  noticeDays!: number;
}

/**
 * The notice policy fields, shared by create and update.
 *
 * A mixin rather than two copies, so the two DTOs cannot drift: a validator added to one and
 * forgotten on the other is a policy that can be set on creation and not corrected later.
 */
const POLICY_FIELDS_DESCRIPTION = {
  autoApproval:
    'How requests are measured against the notice policy. Every request waits for HR whatever this says. ALWAYS is in policy however short the notice (sick leave). BY_NOTICE measures each request against policyTiers. NEVER is not assessed, which is the default.',
  monthlyLimitDays:
    'The most days of this type one employee may request per calendar month, pending and approved together. Null for no cap. Casual leave is 2.',
  halfDayFundingOrder:
    'Where this type sits in the order half days are paid from (1 pays first), or null when it does not allow half days. Casual leave is 1, Annual Leave 2.',
  policyTiers:
    'Length bands, shortest first, read only for BY_NOTICE. A request longer than every band always needs a decision.',
  requiresHandover:
    'Whether approved leave of this type carries the manager’s handover question. False for sick leave.',
} as const;

export class CreateLeaveTypeDto {
  @ApiProperty({ example: 'STUDY', maxLength: 40 })
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]*$/, { message: 'must be upper-case letters, digits, and underscores' })
  @MaxLength(40)
  code!: string;

  @ApiProperty({ example: 'Study Leave', maxLength: 100 })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @ApiPropertyOptional({
    example: 15,
    description:
      'Days granted per leave year, the same for everybody. Ignored when accrualWorkingDays is set.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(365)
  defaultDays?: number;

  @ApiPropertyOptional({
    example: 3,
    description:
      'Days for an employee still serving a qualifying period -- probation or an internship. Omit, or send null, when the type makes no distinction.',
  })
  @IsOptional()
  @ValidateIf((dto: { probationDefaultDays?: number | null }) => dto.probationDefaultDays !== null)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(365)
  probationDefaultDays?: number | null;

  @ApiPropertyOptional({
    example: 18,
    description:
      'Turns the type into an earned one: one day is credited for every this-many office working days that elapse, counted from the joining date. Omit for a flat grant.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  accrualWorkingDays?: number;

  @ApiPropertyOptional({ example: '#0048b5' })
  @IsOptional()
  @IsHexColor()
  color?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isPaid?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  requiresAttachment?: boolean;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  displayOrder?: number;

  @ApiPropertyOptional({
    enum: LEAVE_AUTO_APPROVAL_VALUES,
    default: LeaveAutoApproval.NEVER,
    description: POLICY_FIELDS_DESCRIPTION.autoApproval,
  })
  @IsOptional()
  @IsEnum(LeaveAutoApproval)
  autoApproval?: LeaveAutoApproval;

  @ApiPropertyOptional({
    type: [LeavePolicyTierDto],
    description: POLICY_FIELDS_DESCRIPTION.policyTiers,
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => LeavePolicyTierDto)
  policyTiers?: LeavePolicyTierDto[];

  @ApiPropertyOptional({ default: true, description: POLICY_FIELDS_DESCRIPTION.requiresHandover })
  @IsOptional()
  @IsBoolean()
  requiresHandover?: boolean;
  @ApiPropertyOptional({
    example: 2,
    nullable: true,
    description: POLICY_FIELDS_DESCRIPTION.monthlyLimitDays,
  })
  @IsOptional()
  @ValidateIf((dto: { monthlyLimitDays?: number | null }) => dto.monthlyLimitDays !== null)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.5)
  @Max(31)
  monthlyLimitDays?: number | null;

  @ApiPropertyOptional({
    example: 1,
    nullable: true,
    description: POLICY_FIELDS_DESCRIPTION.halfDayFundingOrder,
  })
  @IsOptional()
  @ValidateIf((dto: { halfDayFundingOrder?: number | null }) => dto.halfDayFundingOrder !== null)
  @IsInt()
  @Min(1)
  @Max(100)
  halfDayFundingOrder?: number | null;
}

export class UpdateLeaveTypeDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(365)
  defaultDays?: number;

  @ApiPropertyOptional({
    example: 3,
    description:
      'Days for an employee still serving a qualifying period -- probation or an internship. Omit, or send null, when the type makes no distinction.',
  })
  @IsOptional()
  @ValidateIf((dto: { probationDefaultDays?: number | null }) => dto.probationDefaultDays !== null)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(365)
  probationDefaultDays?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsHexColor()
  color?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPaid?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requiresAttachment?: boolean;

  @ApiPropertyOptional({ description: 'Set false to retire; historical records keep it.' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  /**
   * Null switches earning off and returns the type to a flat grant.
   *
   * Which is why this is not `@IsOptional()`: that helper skips null as well as undefined,
   * so there would be no way to clear the value once set. `@ValidateIf` lets null through to
   * be stored and validates anything else.
   */
  @ApiPropertyOptional({
    example: 18,
    nullable: true,
    description:
      'Office working days that earn one day. Null returns the type to a flat defaultDays grant. Changing it only affects days not yet earned.',
  })
  @ValidateIf((dto: UpdateLeaveTypeDto) => dto.accrualWorkingDays !== null)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  accrualWorkingDays?: number | null;

  @ApiPropertyOptional({
    enum: LEAVE_AUTO_APPROVAL_VALUES,
    description: POLICY_FIELDS_DESCRIPTION.autoApproval,
  })
  @IsOptional()
  @IsEnum(LeaveAutoApproval)
  autoApproval?: LeaveAutoApproval;

  @ApiPropertyOptional({
    type: [LeavePolicyTierDto],
    description: POLICY_FIELDS_DESCRIPTION.policyTiers,
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => LeavePolicyTierDto)
  policyTiers?: LeavePolicyTierDto[];

  @ApiPropertyOptional({ description: POLICY_FIELDS_DESCRIPTION.requiresHandover })
  @IsOptional()
  @IsBoolean()
  requiresHandover?: boolean;
  @ApiPropertyOptional({
    example: 2,
    nullable: true,
    description: POLICY_FIELDS_DESCRIPTION.monthlyLimitDays,
  })
  @IsOptional()
  @ValidateIf((dto: { monthlyLimitDays?: number | null }) => dto.monthlyLimitDays !== null)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.5)
  @Max(31)
  monthlyLimitDays?: number | null;

  @ApiPropertyOptional({
    example: 1,
    nullable: true,
    description: POLICY_FIELDS_DESCRIPTION.halfDayFundingOrder,
  })
  @IsOptional()
  @ValidateIf((dto: { halfDayFundingOrder?: number | null }) => dto.halfDayFundingOrder !== null)
  @IsInt()
  @Min(1)
  @Max(100)
  halfDayFundingOrder?: number | null;
}

export class CreateHolidayDto {
  @ApiProperty({ example: 'Victory Day', maxLength: 150 })
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  name!: string;

  @ApiProperty({ format: 'date', example: '2026-12-16' })
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  holidayDate!: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}

export class UpdateHolidayDto {
  @ApiPropertyOptional({ maxLength: 150 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  name?: string;

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @IsDateString({ strict: false })
  holidayDate?: string;

  @ApiPropertyOptional({ description: 'Set false to cancel without deleting.' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class HolidayQueryDto extends IncludeInactiveDto {
  @ApiPropertyOptional({ example: 2026 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year?: number;
}

/** One named slot in the day. HR sets the name and the time; there is nothing else to set. */
export class PolicyBreakDto {
  @ApiProperty({ example: 'Lunch', maxLength: 60 })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name!: string;

  @ApiProperty({ example: '13:00' })
  @Matches(CLOCK_TIME, { message: 'must be HH:MM or HH:MM:SS' })
  startTime!: string;

  @ApiProperty({ example: '14:00' })
  @Matches(CLOCK_TIME, { message: 'must be HH:MM or HH:MM:SS' })
  endTime!: string;
}

/**
 * A change to the attendance rules. Always creates a new version rather than editing
 * the current one, so `effectiveFrom` must be later than the version it supersedes.
 */
export class UpdateAttendancePolicyDto {
  @ApiProperty({ example: '08:30' })
  @Matches(CLOCK_TIME, { message: 'must be HH:MM or HH:MM:SS' })
  workStartTime!: string;

  @ApiProperty({ example: '17:30' })
  @Matches(CLOCK_TIME, { message: 'must be HH:MM or HH:MM:SS' })
  workEndTime!: string;

  @ApiProperty({ example: '08:30', description: 'Arrival at or before this is on time.' })
  @Matches(CLOCK_TIME, { message: 'must be HH:MM or HH:MM:SS' })
  onTimeUntil!: string;

  @ApiProperty({ example: '08:45', description: 'After this, arrival is late.' })
  @Matches(CLOCK_TIME, { message: 'must be HH:MM or HH:MM:SS' })
  bufferUntil!: string;

  @ApiProperty({
    example: [1, 2, 3, 4, 5],
    description: 'ISO weekdays that are working days: 1 is Monday, 7 is Sunday.',
  })
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ArrayUnique()
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  workingDays!: number[];

  @ApiPropertyOptional({
    type: [PolicyBreakDto],
    description:
      'The complete slot schedule. Sent whole rather than as changes, because this writes a new version and there is no existing row to patch; omitting it means a day with no scheduled slots.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @ValidateNested({ each: true })
  @Type(() => PolicyBreakDto)
  breaks?: PolicyBreakDto[];

  @ApiProperty({ format: 'date', example: '2026-09-01' })
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  effectiveFrom!: string;
}

/**
 * When the shift reminders go out.
 *
 * The bounds on the two waits are deliberate rather than defensive. Zero would mean chasing
 * somebody in the same minute their shift starts, which is the shift-start reminder they
 * have already had; four hours is past the point where "you have not clocked in" is news to
 * anybody. Both are wide enough for any office and narrow enough that a typo cannot turn the
 * reminder into a message at midnight.
 */
export class UpdateReminderSettingsDto {
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  /** The clock-in and clock-out announcements, which are switched separately. */
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  clockAlerts?: boolean;

  @ApiPropertyOptional({ example: 30, minimum: 1, maximum: 240 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(240)
  clockInReminderMinutes?: number;

  @ApiPropertyOptional({ example: 30, minimum: 1, maximum: 240 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(240)
  clockOutReminderMinutes?: number;
}

/**
 * The Telegram bot token, saved by an administrator.
 *
 * An empty string clears it, which is how the integration is switched off without anybody
 * touching the host -- and it then falls back to the environment, if that is where the
 * deployment keeps one.
 *
 * The shape is checked loosely on purpose: `<digits>:<secret>` is what @BotFather issues,
 * and it catches the paste that picked up a stray word without this becoming the place that
 * decides what Telegram accepts. Telegram is asked to confirm the token before it is stored,
 * which is the check that actually matters.
 */
export class ConnectTelegramGroupDto {
  @ApiProperty({
    example: '-1001234567890',
    description:
      "The group's chat id (a negative number) or a public channel's @username. The bot must already be a member.",
    maxLength: 33,
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Matches(/^(-?\d{5,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/, {
    message: 'must be a Telegram chat id such as -1001234567890, or a channel @username',
  })
  chatId!: string;
}

export class SetWelcomeMessagesDto {
  @ApiProperty({
    nullable: true,
    description:
      'The welcome posted in the team group when a new joiner arrives. Placeholders: {name}, {firstName}, {company}, {role}, {designation}, {department}, {manager}, {group}; *text* is bold. Null restores the default.',
  })
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(WELCOME_TEMPLATE_MAX)
  groupTemplate!: string | null;

  @ApiProperty({
    nullable: true,
    description:
      'The note sent to the new joiner in their own chat. Same placeholders. Null restores the default.',
  })
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(WELCOME_TEMPLATE_MAX)
  directTemplate!: string | null;
}

export class UpdateTelegramTokenDto {
  @ApiProperty({
    example: '8123456789:AAFq7mK-abcdefghijklmnopqrstuvwxyz',
    description: 'Empty to remove the token.',
    maxLength: 200,
  })
  @IsString()
  @MaxLength(200)
  @Matches(/^$|^\d{5,}:[A-Za-z0-9_-]{20,}$/, {
    message: 'must look like the token @BotFather issues, or be empty to remove it',
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  token!: string;
}

export class UpdateOrganizationSettingsDto {
  @ApiPropertyOptional({ example: 'Blinto', maxLength: 200 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  organizationName?: string;

  @ApiPropertyOptional({ example: 'Asia/Dhaka' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;

  @ApiPropertyOptional({ example: 'BLT', maxLength: 10 })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  employeeCodePrefix?: string;

  @ApiPropertyOptional({ example: 1, minimum: 1, maximum: 12 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  leaveYearStartMonth?: number;

  @ApiPropertyOptional({ example: 'BDT' })
  @IsOptional()
  @IsString()
  @MaxLength(3)
  currencyCode?: string;
}
