import { ApiProperty } from '@nestjs/swagger';
import type { Holiday, SaveHolidaysRequest } from '@repo/types';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsISO8601,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

const REQUIRED = { message: 'This field is required.' };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = { message: 'Enter a valid date.' };
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** One holiday. 150 characters is the column size. */
export class HolidayDto implements Holiday {
  @ApiProperty({ example: '2026-12-16' })
  @Matches(DATE, DATE_MESSAGE)
  @IsISO8601({ strict: true }, DATE_MESSAGE)
  date!: string;

  @ApiProperty({ example: 'Victory Day', maxLength: 150 })
  @Transform(trim)
  @IsString(REQUIRED)
  @MinLength(1, REQUIRED)
  @MaxLength(150, { message: 'Use 150 characters or fewer.' })
  name!: string;
}

export class SaveHolidaysDto implements SaveHolidaysRequest {
  @ApiProperty({ type: [HolidayDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Add at least one holiday.' })
  @ArrayMaxSize(100, { message: 'Add at most 100 holidays at once.' })
  @ValidateNested({ each: true })
  @Type(() => HolidayDto)
  holidays!: HolidayDto[];
}

export class HolidayDateParam {
  @Matches(DATE, DATE_MESSAGE)
  @IsISO8601({ strict: true }, DATE_MESSAGE)
  date!: string;
}
