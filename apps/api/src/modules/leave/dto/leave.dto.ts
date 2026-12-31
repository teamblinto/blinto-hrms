import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  type DecideLeaveRequest,
  type ExcuseLeaveRequest,
  type Half,
  type LeaveDraftInput,
  type LeavePreviewRequest,
  type LeaveRules,
  type LeaveType,
  type LeaveCategory,
  type AdjustBalanceRequest,
  EMPLOYMENT_TYPES,
  type EmploymentType,
  type RejectLeaveRequest,
  type SaveLeaveCategoryRequest,
  type SetLeaveCategoryPeopleRequest,
  type SetPersonCategoriesRequest,
  type SaveLeaveRulesRequest,
  type Urgency,
} from '@repo/types';
import { Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const LEAVE_CODE = /^[A-Z][A-Z0-9_]{0,19}$/;
const URGENCIES: Urgency[] = ['REGULAR', 'EMERGENCY', 'SICKNESS'];
const REQUIRED = 'This field is required.';
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;
const notNull = (_: object, v: unknown): boolean => v !== null && v !== undefined;

/** The apply form: drafts, previews and submissions (SPEC §4.6). */
export class LeaveFormDto implements LeavePreviewRequest {
  @ApiPropertyOptional({ nullable: true, description: 'A leave category code, or UNPAID.' })
  @ValidateIf(notNull)
  @Matches(LEAVE_CODE, { message: REQUIRED })
  type!: LeaveType | null;

  @ApiPropertyOptional({ enum: ['AM', 'PM'], nullable: true })
  @ValidateIf(notNull)
  @IsIn(['AM', 'PM'])
  half!: Half | null;

  @ApiPropertyOptional({ nullable: true, example: '2026-12-01' })
  @ValidateIf(notNull)
  @Matches(DATE, { message: 'Enter a valid date.' })
  from!: string | null;

  @ApiPropertyOptional({ nullable: true, example: '2026-12-02' })
  @ValidateIf(notNull)
  @Matches(DATE, { message: 'Enter a valid date.' })
  to!: string | null;

  @ApiProperty({ enum: URGENCIES })
  @IsIn(URGENCIES)
  urgency!: Urgency;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  hasAttachment?: boolean;
}

export class LeaveDraftDto extends LeaveFormDto implements LeaveDraftInput {
  @ApiProperty({ maxLength: 200 })
  @IsString()
  @Transform(trim)
  @MaxLength(200, { message: 'Use 200 characters or fewer.' })
  reason!: string;

  @ApiProperty({ maxLength: 2000 })
  @IsString()
  @Transform(trim)
  @MaxLength(2000, { message: 'Use 2000 characters or fewer.' })
  handover!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @ValidateIf(notNull)
  @IsUUID()
  attachmentFileId!: string | null;
}

export class DecideLeaveDto implements DecideLeaveRequest {
  @ApiPropertyOptional({ nullable: true, maxLength: 500 })
  @IsOptional()
  @IsString()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || null : value,
  )
  @MaxLength(500, { message: 'Use 500 characters or fewer.' })
  note!: string | null;

  @ApiPropertyOptional({ description: 'Required from the line manager.' })
  @IsOptional()
  @IsBoolean()
  handoverConfirmed?: boolean;
}

export class RejectLeaveDto implements RejectLeaveRequest {
  @ApiProperty({ maxLength: 500 })
  @IsString({ message: REQUIRED })
  @Transform(trim)
  @MinLength(1, { message: REQUIRED })
  @MaxLength(500, { message: 'Use 500 characters or fewer.' })
  reason!: string;
}

export class ExcuseLeaveDto implements ExcuseLeaveRequest {
  @ApiProperty({ maxLength: 2000 })
  @IsString({ message: REQUIRED })
  @Transform(trim)
  @MinLength(1, { message: REQUIRED })
  @MaxLength(2000, { message: 'Use 2000 characters or fewer.' })
  reason!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @ValidateIf(notNull)
  @IsUUID()
  evidenceFileId?: string | null;
}

export class SaveLeaveRulesDto implements SaveLeaveRulesRequest {
  /** Checked field by field against RULE_FIELDS in the service. */
  @ApiProperty({ type: Object })
  @IsObject()
  rules!: LeaveRules;

  @ApiProperty({ type: [String] })
  @IsArray()
  @IsString({ each: true })
  notes!: string[];

  @ApiPropertyOptional({ nullable: true, description: 'Null = immediately.' })
  @ValidateIf(notNull)
  @Matches(DATE, { message: 'Enter a valid date.' })
  startsOn!: string | null;
}

export class SaveLeaveCategoryDto implements SaveLeaveCategoryRequest {
  @ApiProperty({ maxLength: 30 })
  @IsString()
  @Transform(trim)
  @MaxLength(30, { message: 'Use 30 characters or fewer.' })
  name!: string;

  @ApiProperty()
  @IsNumber({}, { message: 'Enter 0.5 to 365, in half day steps.' })
  days!: number;

  @ApiProperty({ enum: ['YEAR', 'EVENT'] })
  @IsIn(['YEAR', 'EVENT'])
  per!: LeaveCategory['per'];

  @ApiProperty({ enum: ['WORK', 'ALL'] })
  @IsIn(['WORK', 'ALL'])
  count!: LeaveCategory['count'];

  @ApiProperty({ enum: EMPLOYMENT_TYPES, isArray: true })
  @IsArray()
  @IsIn(EMPLOYMENT_TYPES, { each: true })
  employmentTypes!: EmploymentType[];

  @ApiProperty()
  @IsNumber({}, { message: 'Enter a whole number from 0 to 120.' })
  monthsOfService!: number;

  @ApiProperty()
  @IsBoolean()
  assignedOnly!: boolean;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf(notNull)
  @Matches(DATE, { message: 'Enter a valid date.' })
  startsOn!: string | null;
}

export class SetCategoryActiveDto {
  @ApiProperty()
  @IsBoolean()
  active!: boolean;
}

export class SetCategoryPeopleDto implements SetLeaveCategoryPeopleRequest {
  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @IsUUID(undefined, { each: true })
  userIds!: string[];
}

export class SetPersonCategoriesDto implements SetPersonCategoriesRequest {
  @ApiProperty({ type: [String] })
  @IsArray()
  @Matches(LEAVE_CODE, { each: true })
  types!: string[];
}

export class AdjustBalanceDto implements AdjustBalanceRequest {
  @ApiProperty()
  @Matches(LEAVE_CODE, { message: REQUIRED })
  type!: string;

  @ApiProperty()
  @IsNumber({}, { message: 'Enter 0 to 365, in half day steps.' })
  total!: number;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf(notNull)
  @Matches(DATE, { message: 'Enter a valid date.' })
  startsOn!: string | null;

  @ApiProperty({ maxLength: 500 })
  @IsString({ message: REQUIRED })
  @Transform(trim)
  @MinLength(1, { message: REQUIRED })
  @MaxLength(500, { message: 'Use 500 characters or fewer.' })
  reason!: string;
}

export class MonthQueryDto {
  @ApiPropertyOptional({ example: '2026-09' })
  @IsOptional()
  @Matches(MONTH, { message: 'month must look like 2026-09.' })
  month?: string;
}

export class TeamCalendarQueryDto extends MonthQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  focus?: string;
}

export class HistoryQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Defaults to the caller.' })
  @IsOptional()
  @IsUUID()
  userId?: string;
}
