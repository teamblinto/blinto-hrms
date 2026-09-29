import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import type { LifecycleStatus } from '@repo/types';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsISO8601,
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
import {
  ANNOUNCEMENT_CATEGORY_VALUES,
  AnnouncementCategory,
  AUDIENCE_SCOPE_VALUES,
  AudienceScope,
} from '../../../database/enums';

/** A calendar date and nothing else: a timestamp here would be read as a different day. */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export class CreateAnnouncementDto {
  @ApiProperty({ example: 'Q3 Company Performance & Looking Ahead', maxLength: 200 })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @ApiProperty({ enum: ANNOUNCEMENT_CATEGORY_VALUES, default: AnnouncementCategory.GENERAL })
  @IsOptional()
  @IsEnum(ANNOUNCEMENT_CATEGORY_VALUES)
  category?: AnnouncementCategory;

  @ApiProperty({ example: 'A brief overview of our achievements this quarter.' })
  @IsString()
  @MinLength(1)
  @MaxLength(20_000)
  body!: string;

  @ApiProperty({ enum: AUDIENCE_SCOPE_VALUES, default: AudienceScope.ALL })
  @IsOptional()
  @IsEnum(AUDIENCE_SCOPE_VALUES)
  audienceScope?: AudienceScope;

  /** Required when the scope is `DEPARTMENT`, rejected otherwise. */
  @ApiPropertyOptional({ format: 'uuid' })
  @ValidateIf((dto: CreateAnnouncementDto) => dto.audienceScope === AudienceScope.DEPARTMENT)
  @IsUUID()
  departmentId?: string;

  /**
   * When to release it. Omitted with `publishNow` false, the announcement is a draft.
   *
   * A time in the future schedules it; the status is derived from this on every read, so
   * nothing has to run when the moment arrives.
   */
  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsISO8601()
  publishAt?: string;

  @ApiPropertyOptional({
    description: 'Publish immediately. Ignored when `publishAt` is supplied.',
    default: false,
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  publishNow?: boolean;

  /**
   * The first day the announcement is about. Omit it and it is about the day it is released,
   * which is what most announcements mean. On an edit, `null` returns to that default.
   */
  @ApiPropertyOptional({ format: 'date', example: '2026-10-05', nullable: true })
  @IsOptional()
  @Matches(DATE_ONLY, { message: 'must be a YYYY-MM-DD date' })
  @IsISO8601({ strict: true }, { message: 'must be a real calendar date' })
  effectiveFrom?: string | null;

  /**
   * The last day it is about, for something that runs over several days. Omit it for a
   * single day. It may not fall before the first day.
   */
  @ApiPropertyOptional({ format: 'date', example: '2026-10-07', nullable: true })
  @IsOptional()
  @Matches(DATE_ONLY, { message: 'must be a YYYY-MM-DD date' })
  @IsISO8601({ strict: true }, { message: 'must be a real calendar date' })
  effectiveUntil?: string | null;
}

export class UpdateAnnouncementDto extends PartialType(CreateAnnouncementDto) {}

export class AnnouncementFeedDto {
  @ApiPropertyOptional({ default: 3, minimum: 1, maximum: 10 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(10)
  limit = 3;
}

export class ListAnnouncementsDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 6, minimum: 1, maximum: 100 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 6;

  /** Only announcements in these lifecycle states. Drafts have none and are then left out. */
  @LifecycleFilter()
  lifecycle?: LifecycleStatus[];
}
