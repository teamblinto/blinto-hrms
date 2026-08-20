import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class AttendanceRangeDto {
  @ApiProperty({ format: 'date', example: '2026-08-01' })
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  from!: string;

  @ApiProperty({ format: 'date', example: '2026-08-31' })
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  to!: string;
}

/**
 * A range to export, optionally for somebody else.
 *
 * `userId` is a request, not a right: the handler ignores it without the capability to
 * read others, so an employee who supplies one simply gets their own records.
 */
export class AttendanceExportDto extends AttendanceRangeDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  userId?: string;
}

/**
 * An HR correction to a day.
 *
 * Every field is optional so a correction can adjust only what was wrong; supplying
 * none simply clears the review flag, which is the right action when the recorded times
 * turn out to be correct after all.
 */
export class CorrectAttendanceDto {
  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString()
  firstClockInAt?: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString()
  lastClockOutAt?: string;

  @ApiPropertyOptional({ maxLength: 500, description: 'Why the record was changed.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
