import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  type DecideLeaveRequest,
  type ExcuseLeaveRequest,
  type Half,
  LEAVE_TYPES,
  type LeaveDraftInput,
  type LeavePreviewRequest,
  type LeaveRules,
  type LeaveType,
  type RejectLeaveRequest,
  type SaveLeaveRulesRequest,
  type Urgency,
} from '@repo/types';
import { Transform } from 'class-transformer';
import {
  IsArray,
  IsIn,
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
const URGENCIES: Urgency[] = ['REGULAR', 'EMERGENCY', 'SICKNESS'];
const REQUIRED = 'This field is required.';
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;
const notNull = (_: object, v: unknown): boolean => v !== null && v !== undefined;

/** The apply form: drafts, previews and submissions (SPEC §4.6). */
export class LeaveFormDto implements LeavePreviewRequest {
  @ApiPropertyOptional({ enum: LEAVE_TYPES, nullable: true })
  @ValidateIf(notNull)
  @IsIn(LEAVE_TYPES)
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

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @ValidateIf(notNull)
  @IsUUID()
  certificateFileId!: string | null;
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
