import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import type { LifecycleStatus } from '@repo/types';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsInt,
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

import { LifecycleFilter } from '../../../common/validation/lifecycle-filter';
import { AUDIENCE_SCOPE_VALUES, AudienceScope } from '../../../database/enums';

/** `HH:MM` or `HH:MM:SS`, the shape a Postgres `time` column accepts. */
const CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

export class CalendarRangeDto {
  @ApiProperty({ format: 'date', example: '2026-06-01' })
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  from!: string;

  @ApiProperty({ format: 'date', example: '2026-06-30' })
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  to!: string;
}

export class UpcomingQueryDto {
  @ApiPropertyOptional({ default: 3, minimum: 1, maximum: 20 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(20)
  limit = 3;
}

export class ListCompanyEventsDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 10, minimum: 1, maximum: 100 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 10;

  /** Only events in these lifecycle states: `CURRENT,UPCOMING` for what is still to come. */
  @LifecycleFilter()
  lifecycle?: LifecycleStatus[];
}

export class CreateCompanyEventDto {
  @ApiProperty({ example: 'Q4 Planning Session', maxLength: 200 })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({ example: 'Quarterly business review and roadmap update.' })
  @IsOptional()
  @IsString()
  @MaxLength(5_000)
  description?: string;

  @ApiProperty({ format: 'date', example: '2026-06-25' })
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  startDate!: string;

  /** Defaults to the start date, which is how a single-day event is expressed. */
  @ApiPropertyOptional({ format: 'date', example: '2026-06-26' })
  @IsOptional()
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  endDate?: string;

  @ApiPropertyOptional({ example: '10:00' })
  @IsOptional()
  @Matches(CLOCK_TIME, { message: 'must be a HH:MM time' })
  startTime?: string;

  @ApiPropertyOptional({ example: '11:30' })
  @IsOptional()
  @Matches(CLOCK_TIME, { message: 'must be a HH:MM time' })
  endTime?: string;

  @ApiPropertyOptional({ example: 'Virtual via Microsoft Teams' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  location?: string;

  @ApiPropertyOptional({ enum: AUDIENCE_SCOPE_VALUES, default: AudienceScope.ALL })
  @IsOptional()
  @IsEnum(AUDIENCE_SCOPE_VALUES)
  visibilityScope?: AudienceScope;

  @ApiPropertyOptional({ format: 'uuid' })
  @ValidateIf((dto: CreateCompanyEventDto) => dto.visibilityScope === AudienceScope.DEPARTMENT)
  @IsUUID()
  departmentId?: string;
}

export class UpdateCompanyEventDto extends PartialType(CreateCompanyEventDto) {}
