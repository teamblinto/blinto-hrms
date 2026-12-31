import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  EVENT_TYPES,
  type EventAudience,
  type EventType,
  type SaveEventRequest,
} from '@repo/types';
import { Transform } from 'class-transformer';
import {
  IsIn,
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

const REQUIRED = { message: 'This field is required.' };
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;
const TIME = { message: 'Enter a valid time.' };
const given = (_: unknown, v: unknown): boolean => v !== null && v !== undefined;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = { message: 'Enter a valid date.' };

/** Event dialog (screens.js:133-136). The end-before-start rule is checked by the service. */
export class SaveEventDto implements SaveEventRequest {
  @ApiProperty({ maxLength: 200 })
  @Transform(trim)
  @IsString(REQUIRED)
  @MinLength(1, REQUIRED)
  @MaxLength(200, { message: 'Use 200 characters or fewer.' })
  title!: string;

  @ApiProperty({ enum: EVENT_TYPES })
  @IsIn(EVENT_TYPES, { message: 'Choose an event type.' })
  type!: EventType;

  @ApiProperty({ example: '2026-12-16' })
  @Matches(DATE, DATE_MESSAGE)
  @IsISO8601({ strict: true }, DATE_MESSAGE)
  startDate!: string;

  @ApiProperty({ example: '2026-12-17' })
  @Matches(DATE, DATE_MESSAGE)
  @IsISO8601({ strict: true }, DATE_MESSAGE)
  endDate!: string;

  @ApiProperty({ nullable: true, required: false })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || null : value,
  )
  @IsOptional()
  @IsString()
  @MaxLength(2000, { message: 'Use 2000 characters or fewer.' })
  description!: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Minutes since midnight; null = all day.' })
  @ValidateIf(given)
  @IsInt(TIME)
  @Min(0, TIME)
  @Max(1439, TIME)
  startTime!: number | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf(given)
  @IsInt(TIME)
  @Min(0, TIME)
  @Max(1439, TIME)
  endTime!: number | null;

  @ApiPropertyOptional({ nullable: true, maxLength: 300 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || null : value,
  )
  @IsOptional()
  @IsString()
  @MaxLength(300, { message: 'Use 300 characters or fewer.' })
  place!: string | null;

  @ApiPropertyOptional({ enum: ['ALL', 'LEADS', 'DEPARTMENT'], default: 'ALL' })
  @IsOptional()
  @IsIn(['ALL', 'LEADS', 'DEPARTMENT'])
  audience: EventAudience = 'ALL';

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @ValidateIf(given)
  @IsUUID()
  departmentId!: string | null;
}
