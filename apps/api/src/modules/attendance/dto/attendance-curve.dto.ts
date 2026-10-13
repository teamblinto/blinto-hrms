import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CURVE_PERIODS, type CurvePeriod } from '@repo/types';
import { IsIn, IsOptional, IsUUID } from 'class-validator';

export class AttendanceCurveQueryDto {
  @ApiProperty({
    enum: CURVE_PERIODS,
    example: 'THIS_MONTH',
    description: 'Each period ends today. LAST_3_MONTHS is this month and the two before it.',
  })
  @IsIn(CURVE_PERIODS)
  period!: CurvePeriod;
}

export class AttendanceReportQueryDto extends AttendanceCurveQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  teamId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Only the people this manager manages.' })
  @IsOptional()
  @IsUUID()
  managerId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  userId?: string;
}
