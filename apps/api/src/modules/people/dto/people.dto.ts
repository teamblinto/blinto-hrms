import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  type AssignLeadRequest,
  type CreateMemberRequest,
  EMPLOYMENT_TYPES,
  type EmploymentType,
  type UpdateMemberRequest,
  type UpdateProfileRequest,
} from '@repo/types';
import { Transform } from 'class-transformer';
import {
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

class PersonFieldsDto {
  @ApiProperty()
  @Transform(trim)
  @IsString(REQUIRED)
  @Matches(/\S/, REQUIRED)
  @MaxLength(100)
  fullName!: string;

  @ApiProperty({ nullable: true })
  @Transform(blankToNull)
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone!: string | null;
}

class MemberFieldsDto extends PersonFieldsDto {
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
}

export class UpdateMemberDto extends MemberFieldsDto implements UpdateMemberRequest {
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

export class UpdateProfileDto extends PersonFieldsDto implements UpdateProfileRequest {}

export class AssignLeadDto implements AssignLeadRequest {
  @ApiProperty()
  @IsUUID('4', REQUIRED)
  userId!: string;
}
