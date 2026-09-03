import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  IsUrl,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

import { Role, UserStatus } from '../../../database/enums';

const trimmed = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/**
 * Onboarding an employee from the HR portal, rather than waiting for them to sign up.
 *
 * There is no password field, and that is the whole design: the account is created with no
 * credential at all, and the person signs in with Google. Their identity attaches itself on
 * that first sign-in, matched on this address -- which is why the address has to be the one
 * their Google account actually uses, and why nothing here needs to be handed over in
 * person.
 *
 * The avatar is absent for the same reason. There is no upload anywhere in the product, so
 * the photo arrives from Google when they first sign in and not before.
 */
export class CreateEmployeeDto {
  /**
   * The company's own identifier for this person, as HR knows them.
   *
   * Required on both routes in, because it is what every screen shows and an account without
   * one displays a dash. Free text within reason rather than a pattern: how a company numbers
   * its staff is its own business, and a format assumed here would be a migration the first
   * time somebody joined from an acquisition.
   */
  @ApiProperty({ example: 'EMP-1042', maxLength: 30 })
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  @Transform(trimmed)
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
   * The day a probation or internship ended, for somebody who served one before this system
   * existed.
   *
   * The case it is here for: an organisation adopting this software enters staff who joined
   * years ago. Their probation is long over, so they are entered as Full-Time -- and annual
   * leave must count from the day probation ended, not from the day they walked in, which
   * would grant them months the probation carried none for.
   *
   * Only read for a type that derives no period of its own. A probation still running
   * computes its end from its duration, and the two can never disagree because only one of
   * them is ever consulted.
   */
  @ApiPropertyOptional({
    format: 'date',
    example: '2025-07-14',
    description: 'Only for permanent types. Annual leave counts from this day.',
  })
  @IsOptional()
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  employmentPeriodEndDate?: string;

  @ApiProperty({ example: 'Imran', maxLength: 100 })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  @Transform(trimmed)
  firstName!: string;

  @ApiProperty({ example: 'Hossain', maxLength: 100 })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  @Transform(trimmed)
  lastName!: string;

  @ApiProperty({ example: 'imran.hossain@blinto.co', maxLength: 255 })
  @IsEmail({}, { message: 'email must be a valid email address' })
  @MaxLength(255)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  email!: string;

  @ApiPropertyOptional({ example: '+880 1700 000001', maxLength: 30 })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  @Transform(trimmed)
  phone?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Job title, labelled "Role" in the design.' })
  @IsOptional()
  @IsUUID()
  designationId?: string;

  /**
   * Required, unlike the department and the job title.
   *
   * Earned leave counts office working days from this date, so an employee onboarded without
   * one accrues nothing at all -- silently, looking like a broken feature rather than a
   * missing field.
   */
  @ApiProperty({
    format: 'date',
    example: '2026-08-03',
    description: 'Required. Earned leave is counted from this date.',
  })
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  joinedOn!: string;

  @ApiPropertyOptional({
    enum: [Role.ADMIN, Role.HR, Role.EMPLOYEE],
    default: Role.EMPLOYEE,
    description: 'Access level. Unrelated to the job title.',
  })
  @IsOptional()
  @IsEnum(Role)
  role?: Role;
}

/** Fields an employee may change on their own profile, and HR on anyone's. */
export class UpdateEmployeeDto {
  /**
   * HR only, and the controller refuses it on the self-service route.
   *
   * Editable at all because every account created before the field existed has none, and
   * somebody has to be able to fill those in without recreating the person.
   */
  @ApiPropertyOptional({ example: 'EMP-1042', maxLength: 30 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  @Transform(trimmed)
  employeeId?: string;

  /** Changeable from the employee's own page: somebody moves from Probation to Full-Time. */
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  employeeTypeId?: string;

  @ApiPropertyOptional({ example: 3, minimum: 1, maximum: 120 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(120)
  employmentDurationMonths?: number;

  /**
   * The day a probation or internship ended, recorded after the fact.
   *
   * Clearable, unlike the joining date, and the distinction matters: a date entered here by
   * mistake has to be retractable, and an explicit null is the retraction -- it says there
   * was no qualifying period, which puts annual leave back on the joining date. An absent
   * field changes nothing, as everywhere else on this DTO.
   *
   * `@ValidateIf` rather than `@IsOptional()`, which would skip null as well as undefined
   * and let the two mean the same thing.
   */
  @ApiPropertyOptional({
    format: 'date',
    nullable: true,
    description: 'Null clears it: annual leave then counts from the joining date.',
  })
  @ValidateIf(
    (dto: UpdateEmployeeDto) =>
      dto.employmentPeriodEndDate !== undefined && dto.employmentPeriodEndDate !== null,
  )
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  employmentPeriodEndDate?: string | null;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  @Transform(trimmed)
  firstName?: string;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  @Transform(trimmed)
  lastName?: string;

  @ApiPropertyOptional({ maxLength: 30 })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  @Transform(trimmed)
  phone?: string;

  /**
   * Profile photo, always optional.
   *
   * There is no upload endpoint: the intended source is the picture returned by an
   * external identity provider when Google sign-in is added, so this accepts an absolute
   * URL rather than a path this API serves.
   */
  @ApiPropertyOptional({
    maxLength: 500,
    example: 'https://lh3.googleusercontent.com/a/default-user',
    description: 'Absolute URL. Populated from an identity provider; never uploaded here.',
  })
  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(500)
  avatarUrl?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  designationId?: string;

  /**
   * Changeable, but not clearable.
   *
   * `@IsOptional()` alone would skip null as well as undefined, so a client could blank the
   * joining date -- and earned leave counts from it, so blanking it silently stops somebody
   * accruing. `@ValidateIf` sends an explicit null to the date validator instead, which
   * refuses it, while leaving "field absent, change nothing" working as before.
   */
  @ApiPropertyOptional({ format: 'date', description: 'Cannot be cleared once set.' })
  @ValidateIf((dto: UpdateEmployeeDto) => dto.joinedOn !== undefined)
  @IsDateString({ strict: false })
  joinedOn?: string;
}

export class ListEmployeesDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 20;

  @ApiPropertyOptional({ enum: [Role.ADMIN, Role.HR, Role.EMPLOYEE] })
  @IsOptional()
  @IsEnum(Role)
  role?: Role;

  @ApiPropertyOptional({ enum: [UserStatus.ACTIVE, UserStatus.SUSPENDED] })
  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  designationId?: string;

  @ApiPropertyOptional({ description: 'Matches name, email, or employee code.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Transform(trimmed)
  search?: string;

  @ApiPropertyOptional({
    description:
      'List offboarded employees instead of current ones. Never mixed together: a removed person shown among current staff would read as though they still worked here.',
  })
  @IsOptional()
  @IsBoolean()
  // A query string carries text, so the literal 'true' is what arrives. Anything else,
  // the absent case included, means the ordinary directory.
  @Transform(({ value }: { value: unknown }) => value === 'true' || value === true)
  deleted?: boolean;
}
