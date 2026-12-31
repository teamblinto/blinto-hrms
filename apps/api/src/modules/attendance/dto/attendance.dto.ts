import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type {
  ApproveCorrectionRequest,
  CorrectionKind,
  CreateAttendanceExceptionRequest,
  CreateCorrectionRequest,
  DecideWarningRequest,
  IssueWarningRequest,
  RejectCorrectionRequest,
  RespondWarningRequest,
  SaveOfficeTimeRequest,
} from '@repo/types';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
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

const REQUIRED = { message: 'This field is required.' };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = { message: 'Enter a valid date.' };
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const TIME_MESSAGE = { message: 'Enter a valid time.' };
const LONG = { message: 'Use 500 characters or fewer.' };
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** A clock time in minutes since local midnight. */
function Minute(): PropertyDecorator {
  return (target, key) => {
    IsInt(TIME_MESSAGE)(target, key);
    Min(0, TIME_MESSAGE)(target, key);
    Max(1439, TIME_MESSAGE)(target, key);
  };
}

function IsoDateField(): PropertyDecorator {
  return (target, key) => {
    Matches(DATE, DATE_MESSAGE)(target, key);
    IsISO8601({ strict: true }, DATE_MESSAGE)(target, key);
  };
}

export class MonthQueryDto {
  @ApiPropertyOptional({ example: '2026-09' })
  @IsOptional()
  @Matches(MONTH, { message: 'month must look like 2026-09.' })
  month?: string;
}

export class ExportQueryDto {
  @ApiProperty({ example: '2026-09' })
  @Matches(MONTH, { message: 'month must look like 2026-09.' })
  month!: string;
}

export class IssueWarningDto implements IssueWarningRequest {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  userId!: string;

  @ApiProperty({ maxLength: 500 })
  @IsString(REQUIRED)
  @Transform(trim)
  @MinLength(1, REQUIRED)
  @MaxLength(500, LONG)
  message!: string;
}

export class DecideWarningDto implements DecideWarningRequest {
  @ApiProperty()
  @IsBoolean()
  confirm!: boolean;

  @ApiPropertyOptional({ maxLength: 500, nullable: true })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @Transform(trim)
  @MaxLength(500, LONG)
  note!: string | null;
}

export class RespondWarningDto implements RespondWarningRequest {
  @ApiProperty({ maxLength: 500 })
  @IsString(REQUIRED)
  @Transform(trim)
  @MinLength(1, REQUIRED)
  @MaxLength(500, LONG)
  text!: string;
}

export class RosterQueryDto {
  @ApiPropertyOptional({ example: '2026-12-02' })
  @IsOptional()
  @IsoDateField()
  date?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  userId?: string;
}

export class CreateCorrectionDto implements CreateCorrectionRequest {
  @ApiProperty({ example: '2026-12-02' })
  @IsoDateField()
  date!: string;

  @ApiProperty({ enum: ['TIME', 'EXCEPTION'] })
  @IsIn(['TIME', 'EXCEPTION'], REQUIRED)
  kind!: CorrectionKind;

  @ApiPropertyOptional({ example: 510 })
  @IsOptional()
  @Minute()
  clockIn?: number;

  @ApiPropertyOptional({ example: 1020, nullable: true })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @Minute()
  clockOut?: number | null;

  @ApiProperty({ maxLength: 500 })
  @Transform(trim)
  @IsString(REQUIRED)
  @MinLength(1, REQUIRED)
  @MaxLength(500, LONG)
  reason!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsUUID()
  evidenceFileId?: string | null;
}

export class ApproveCorrectionDto implements ApproveCorrectionRequest {
  @ApiPropertyOptional({ maxLength: 500, nullable: true })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(500, LONG)
  note?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  asException?: boolean;
}

export class RejectCorrectionDto implements RejectCorrectionRequest {
  @ApiProperty({ maxLength: 500 })
  @Transform(trim)
  @IsString(REQUIRED)
  @MinLength(1, REQUIRED)
  @MaxLength(500, LONG)
  reason!: string;
}

export class CreateAttendanceExceptionDto implements CreateAttendanceExceptionRequest {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  userId!: string;

  @ApiProperty({ example: '2026-12-02' })
  @IsoDateField()
  date!: string;

  @ApiProperty({ maxLength: 500 })
  @Transform(trim)
  @IsString(REQUIRED)
  @MinLength(1, REQUIRED)
  @MaxLength(500, LONG)
  reason!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsUUID()
  evidenceFileId?: string | null;
}

/** Whole-number and range rules for grace and limit are the domain's (prototype copy). */
export class SaveOfficeTimeDto implements SaveOfficeTimeRequest {
  @ApiProperty({ example: 510 })
  @Minute()
  start!: number;

  @ApiProperty({ example: 1020 })
  @Minute()
  end!: number;

  @ApiProperty({ example: 15 })
  @Type(() => Number)
  @IsNumber({}, { message: 'Enter a whole number from 0 to 120.' })
  graceMinutes!: number;

  @ApiProperty({ example: 570 })
  @Minute()
  latestArrival!: number;

  @ApiProperty({ example: 2 })
  @Type(() => Number)
  @IsNumber({}, { message: 'Enter a whole number from 0 to 31.' })
  monthlyLateLimit!: number;

  @ApiProperty({ example: '2026-12-02' })
  @IsoDateField()
  startsOn!: string;
}
