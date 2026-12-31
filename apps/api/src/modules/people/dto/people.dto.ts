import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  type AssignLeadRequest,
  type CreateDepartmentRequest,
  type CreateMemberRequest,
  EMPLOYMENT_TYPES,
  type EmploymentType,
  type OffboardRequest,
  type Role,
  type SetDepartmentMembersRequest,
  type UpdateMemberRequest,
  type UpdateProfileRequest,
} from '@repo/types';
import { Transform } from 'class-transformer';
import {
  IsArray,
  IsEmail,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

/** ui.js:136-137 */
const REQUIRED = { message: 'This field is required.' };
/** `YYYY-MM-DD` that is a real calendar date. */
const IsBusinessDate = (): PropertyDecorator =>
  applyDecorators(Matches(/^\d{4}-\d{2}-\d{2}$/, REQUIRED), IsISO8601({ strict: true }, REQUIRED));
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;
const blankToNull = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() || null : value;

const CODE = { message: 'Use letters, a dash and a number, like BLT-0018.' };

class PersonFieldsDto {
  @ApiProperty()
  @Transform(trim)
  @IsString(REQUIRED)
  @Matches(/\S/, REQUIRED)
  @MaxLength(100)
  fullName!: string;
}

class MemberFieldsDto extends PersonFieldsDto {
  @ApiProperty({ nullable: true })
  @Transform(blankToNull)
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone!: string | null;

  @ApiPropertyOptional({ example: 'BLT-0018' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsOptional()
  @IsString(CODE)
  @Matches(/^[A-Z]{2,5}-\d{3,6}$/, CODE)
  employeeCode?: string;

  @ApiProperty()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsString(REQUIRED)
  @Matches(/\S/, REQUIRED)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(255)
  email!: string;

  @ApiProperty()
  @Transform(trim)
  @IsString(REQUIRED)
  @Matches(/\S/, REQUIRED)
  @MaxLength(150)
  jobTitle!: string;

  @ApiProperty()
  @IsUUID('4', REQUIRED)
  departmentId!: string;
}

export class CreateMemberDto extends MemberFieldsDto implements CreateMemberRequest {
  @ApiProperty({ enum: EMPLOYMENT_TYPES })
  @IsIn(EMPLOYMENT_TYPES, REQUIRED)
  employmentType!: EmploymentType;

  @ApiProperty()
  @IsBusinessDate()
  joinedOn!: string;

  @ApiProperty({ nullable: true, description: 'Trials default to threeMonths(joinedOn).' })
  @IsOptional()
  @IsBusinessDate()
  trialEndsOn!: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Null = match department and job title.' })
  @IsOptional()
  @IsUUID('4')
  onboardingTemplateId?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Null = match department and job title.' })
  @IsOptional()
  @IsUUID('4')
  hrChecklistId?: string | null;
}

export class UpdateMemberDto extends MemberFieldsDto implements UpdateMemberRequest {
  @ApiPropertyOptional({ enum: ['EMPLOYEE', 'HR', 'ADMIN'] })
  @IsOptional()
  @IsIn(['EMPLOYEE', 'HR', 'ADMIN'])
  role?: Role;

  @ApiPropertyOptional({ enum: EMPLOYMENT_TYPES })
  @IsOptional()
  @IsIn(EMPLOYMENT_TYPES, REQUIRED)
  employmentType?: EmploymentType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBusinessDate()
  joinedOn?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsBusinessDate()
  trialEndsOn?: string | null;
}

export class UpdateProfileDto extends PersonFieldsDto implements UpdateProfileRequest {
  @ApiPropertyOptional({ nullable: true, maxLength: 60 })
  @Transform(blankToNull)
  @IsOptional()
  @IsString()
  @MaxLength(60, { message: 'Use 60 characters or fewer.' })
  nickname!: string | null;
}

export class OffboardDto implements OffboardRequest {
  @ApiProperty()
  @IsBusinessDate()
  lastWorkingDay!: string;

  @ApiPropertyOptional({ nullable: true, maxLength: 500 })
  @Transform(blankToNull)
  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'Use 500 characters or fewer.' })
  note!: string | null;
}

export class CreateDepartmentDto implements CreateDepartmentRequest {
  @ApiProperty({ maxLength: 100 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
  )
  @IsString(REQUIRED)
  @Matches(/\S/, REQUIRED)
  @MaxLength(100, { message: 'Use 100 characters or fewer.' })
  name!: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID('4')
  leadUserId!: string | null;
}

export class SetDepartmentMembersDto implements SetDepartmentMembersRequest {
  @ApiProperty({ type: [String] })
  @IsArray()
  @IsUUID('4', { each: true })
  userIds!: string[];
}

export class AssignLeadDto implements AssignLeadRequest {
  @ApiProperty()
  @IsUUID('4', REQUIRED)
  userId!: string;
}
