import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ANNOUNCEMENT_CATEGORIES,
  type AnnouncementCategory,
  type CreateAnnouncementRequest,
} from '@repo/types';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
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
const given = (_: unknown, v: unknown): boolean => v !== null && v !== undefined;
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CreateAnnouncementDto implements CreateAnnouncementRequest {
  @ApiProperty({ maxLength: 120 })
  @IsString(REQUIRED)
  @Transform(trim)
  @MinLength(1, REQUIRED)
  @MaxLength(120, { message: 'Use 120 characters or fewer.' })
  title!: string;

  @ApiProperty({ maxLength: 2000 })
  @IsString(REQUIRED)
  @Transform(trim)
  @MinLength(1, REQUIRED)
  @MaxLength(2000, { message: 'Use 2000 characters or fewer.' })
  text!: string;

  @ApiProperty({ enum: ANNOUNCEMENT_CATEGORIES })
  @IsIn(ANNOUNCEMENT_CATEGORIES)
  category!: AnnouncementCategory;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'Null = all employees.' })
  @ValidateIf(given)
  @IsUUID()
  departmentId!: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Null = now.' })
  @ValidateIf(given)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Enter a valid date.' })
  publishOn!: string | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf(given)
  @IsInt({ message: 'Enter a valid time.' })
  @Min(0, { message: 'Enter a valid time.' })
  @Max(1439, { message: 'Enter a valid time.' })
  publishAt!: number | null;
}
