import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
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

  /**
   * What kind of employment this is.
   *
   * Required, because annual leave cannot be computed without it: a probationer earns
   * nothing until probation ends and an intern earns nothing at all, and an account with no
   * type would quietly fall back to earning from its joining date.
   */
  @ApiProperty({ format: 'uuid', description: 'From GET /configuration/employee-types.' })
  @IsUUID()
  employeeTypeId!: string;

  /**
   * How long a probation, internship, or contract runs.
   *
   * Required by the types that say so, and refused with the type named if it is missing. The
   * period end date is worked out from this rather than entered, so the two cannot disagree.
   */
  @ApiPropertyOptional({ example: 3, minimum: 1, maximum: 120 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(120)
  employmentDurationMonths?: number;

  /**
   * The day a probation or internship ended, when the person being admitted served one
   * before this system existed.
   *
   * Rarer on this route than on direct onboarding -- somebody presenting a Google identity
   * is usually new -- but the form is the same form, and an organisation mid-adoption has
   * existing staff signing in for the first time. Only read for a type that derives no
   * period of its own.
   */
  @ApiPropertyOptional({ format: 'date', example: '2025-07-14' })
  @IsOptional()
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  employmentPeriodEndDate?: string;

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
