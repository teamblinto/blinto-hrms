import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, IsOptional, Matches } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = { message: 'Enter a valid date.' };

export class MonthQueryDto {
  @ApiPropertyOptional({ example: '2026-12', description: 'Defaults to the current month.' })
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month must look like 2026-09.' })
  month?: string;
}

export class HolidaysQueryDto {
  @ApiProperty({ example: '2026-01-01' })
  @Matches(DATE, DATE_MESSAGE)
  @IsISO8601({ strict: true }, DATE_MESSAGE)
  from!: string;

  @ApiProperty({ example: '2026-12-31' })
  @Matches(DATE, DATE_MESSAGE)
  @IsISO8601({ strict: true }, DATE_MESSAGE)
  to!: string;
}
