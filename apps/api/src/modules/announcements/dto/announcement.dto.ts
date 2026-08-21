import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

import {
  ANNOUNCEMENT_CATEGORY_VALUES,
  AnnouncementCategory,
  AUDIENCE_SCOPE_VALUES,
  AudienceScope,
} from '../../../database/enums';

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
}

export class UpdateAnnouncementDto extends PartialType(CreateAnnouncementDto) {}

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
}
