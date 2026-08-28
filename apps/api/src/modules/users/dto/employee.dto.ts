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
 * Inviting an employee.
 *
 * There is no password field. One is generated and shown to the administrator once, to
 * hand over directly; it is never emailed, so taking the account needs both the mailbox
 * and the handover. No `users` row exists until the address is verified.
 */
export class InviteEmployeeDto {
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

  @ApiPropertyOptional({ format: 'date', example: '2024-03-30' })
  @IsOptional()
  @IsDateString({ strict: false }, { message: 'must be a YYYY-MM-DD date' })
  joinedOn?: string;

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
