import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsEnum, IsOptional, IsUUID } from 'class-validator';

import { Role } from '../../../database/enums';

/**
 * The decision that turns a pending signup into an account.
 *
 * Everything is optional: an approver who knows nothing yet beyond "this person works
 * here" can admit them and fill in the rest from the directory afterwards. The role
 * defaults to `EMPLOYEE`, which is also the only value HR is allowed to send.
 */
export class ApproveSignupDto {
  @ApiPropertyOptional({ enum: ['ADMIN', 'HR', 'EMPLOYEE'], default: 'EMPLOYEE' })
  @IsOptional()
  @IsEnum(Role)
  role?: Role;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  departmentId?: string | null;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  designationId?: string | null;

  @ApiPropertyOptional({ format: 'date', example: '2026-08-19' })
  @IsOptional()
  @IsDateString({ strict: true })
  joinedOn?: string | null;
}
