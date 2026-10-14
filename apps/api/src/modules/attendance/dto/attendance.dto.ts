import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';

export class AttendanceRangeDto {
  @ApiProperty({ format: 'date', example: '2026-08-01' })
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  from!: string;

  @ApiProperty({ format: 'date', example: '2026-08-31' })
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  to!: string;
}

/**
 * The month a late report covers.
 *
 * A `YYYY-MM` string rather than two dates: the report is defined by a calendar month, and
 * accepting a free range would invite a "month" spanning two of them and a total nobody could
 * reconcile against a payslip. Validated here so the service can do arithmetic on it without
 * checking the shape again.
 */
/**
 * The month a report covers, where asking for none means the one in progress.
 *
 * Optional on purpose: this is polled by another system on a schedule, and a caller that has
 * to compute "this month" in the office's timezone before it can ask a question will
 * eventually ask the wrong one on the first of the month.
 */
export class PunctualityQueryDto {
  @ApiPropertyOptional({
    example: '2026-09',
    description: 'Calendar month as YYYY-MM. Defaults to the current month in the office timezone.',
  })
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'must be a YYYY-MM month' })
  month?: string;
}

export class LateReportDto {
  @ApiProperty({ example: '2026-08', description: 'Calendar month as YYYY-MM.' })
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'must be a YYYY-MM month' })
  month!: string;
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

export class AdjustClockInDto {
  @ApiProperty({
    example: '09:05',
    description: 'The clock-in time, `HH:MM` on a 24-hour clock, in the office’s timezone.',
  })
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'time must be HH:MM on a 24-hour clock' })
  time!: string;
}

export class ScoreQueryDto {
  /** Whose score. Omitted means the caller's own, which needs no extra capability. */
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  employee?: string;

  /**
   * Which month to score, as `YYYY-MM`. Omitted means the current one.
   *
   * A month rather than a range, because the policy resets monthly and a score over
   * "the last 30 days" would answer a question nobody asked: the allowance of two late
   * arrivals belongs to a calendar month, and a rolling window would forgive a third one
   * simply by waiting.
   */
  @ApiPropertyOptional({ example: '2026-09', pattern: '^[0-9]{4}-(0[1-9]|1[0-2])$' })
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month must look like 2026-09.' })
  month?: string;
}

/** A manager marking a day as an unauthorised absence. */
export class MarkAbsenceDto {
  /** Why, in the manager's words. Optional, and shown to the employee. */
  @ApiPropertyOptional({ example: 'No word all day, and nothing in the calendar.', maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
}
