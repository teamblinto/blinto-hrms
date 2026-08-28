import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

import { Role } from '../../../database/enums';

/**
 * The decision that turns a pending signup into an account.
 *
 * Department and job title are optional: an approver who does not know them yet can admit
 * somebody and fill them in from the directory afterwards. The role defaults to `EMPLOYEE`,
 * which is also the only value HR is allowed to send.
 *
 * The joining date is not optional, and it is the one field here that cannot be postponed.
 * Earned leave counts office working days from it, so an account approved without one accrues
 * nothing at all -- and does so silently, looking like a broken feature rather than a missing
 * field. Asking for it once, here, is the cheapest place to get it right.
 */
export class ApproveSignupDto {
  /**
   * The company's own identifier for this person, as HR knows them.
   *
   * Required here as well as on direct onboarding: an approved account is a real employee, and
   * every screen shows this rather than the generated code.
   */
  @ApiProperty({ example: 'EMP-1042', maxLength: 30 })
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  employeeId!: string;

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

  @ApiProperty({
    format: 'date',
    example: '2026-08-19',
    description: 'Required. Earned leave is counted from this date.',
  })
  @IsDateString({ strict: true })
  joinedOn!: string;
}
