import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  type AskAgainRequest,
  BLOOD_GROUPS,
  type HrPhase,
  type InformationFields,
  RELATIONS,
  type SaveHrChecklistRequest,
  type SavePersonTaskRequest,
  type SaveTaskTypesRequest,
  type SaveTemplateRequest,
  type SaveTemplateTaskRequest,
  type TaskKind,
} from '@repo/types';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const REQUIRED = { message: 'This field is required.' };
const NOT_A_TASK = { message: 'Enter a whole number from 0 to 365.' };
const given = (_: unknown, v: unknown): boolean => v !== null && v !== undefined;
const tidy = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;
const blankToNull = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() || null : value;
const Text = (max: number): PropertyDecorator =>
  applyDecorators(
    Transform(tidy),
    IsString(REQUIRED),
    MinLength(1, REQUIRED),
    MaxLength(max, { message: `Use ${String(max)} characters or fewer.` }),
  );
const OptionalText = (max: number): PropertyDecorator =>
  applyDecorators(
    Transform(blankToNull),
    ValidateIf(given),
    IsString(),
    MaxLength(max, { message: `Use ${String(max)} characters or fewer.` }),
  );
const IsBusinessDate = (): PropertyDecorator =>
  applyDecorators(Matches(/^\d{4}-\d{2}-\d{2}$/, REQUIRED), IsISO8601({ strict: true }, REQUIRED));

export class SaveInformationDto implements InformationFields {
  @ApiProperty()
  @Text(30)
  phone!: string;

  @ApiProperty({ enum: BLOOD_GROUPS })
  @IsIn(BLOOD_GROUPS, REQUIRED)
  bloodGroup!: string;

  @ApiProperty()
  @IsBusinessDate()
  birthDate!: string;

  @ApiProperty({ maxLength: 160 })
  @Text(160)
  address!: string;

  @ApiProperty()
  @Text(30)
  emergencyPhone!: string;

  @ApiProperty({ enum: RELATIONS })
  @IsIn(RELATIONS, REQUIRED)
  relation!: string;
}

export class AskAgainDto implements AskAgainRequest {
  @ApiProperty({ maxLength: 200 })
  @Text(200)
  note!: string;
}

export class DoneDto {
  @ApiProperty()
  @IsBoolean()
  done!: boolean;
}

export class PickChecklistDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  checklistId!: string;
}

class TaskFieldsDto {
  @ApiProperty({ maxLength: 100 })
  @Text(100)
  title!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID(undefined, REQUIRED)
  typeId!: string;

  @ApiPropertyOptional({ maxLength: 1000, nullable: true })
  @OptionalText(1000)
  note!: string | null;
}

export class SaveTemplateTaskDto extends TaskFieldsDto implements SaveTemplateTaskRequest {
  @ApiProperty()
  @IsInt(NOT_A_TASK)
  @Min(0, NOT_A_TASK)
  @Max(365, NOT_A_TASK)
  dueDays!: number;
}

export class SavePersonTaskDto extends TaskFieldsDto implements SavePersonTaskRequest {
  @ApiProperty()
  @IsBusinessDate()
  dueOn!: string;
}

class JobDto {
  @ApiProperty({ maxLength: 60 })
  @Text(60)
  name!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @ValidateIf(given)
  @IsUUID()
  departmentId!: string | null;

  @ApiPropertyOptional({ maxLength: 150, nullable: true })
  @OptionalText(150)
  jobTitle!: string | null;
}

export class SaveTemplateDto extends JobDto implements SaveTemplateRequest {
  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @ValidateIf(given)
  @IsUUID()
  copyFromId?: string | null;
}

class TaskTypeDto {
  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @ValidateIf(given)
  @IsUUID()
  id!: string | null;

  @ApiProperty({ maxLength: 40 })
  @Text(40)
  name!: string;

  @ApiProperty({ enum: ['TODO', 'READ'] })
  @IsIn(['TODO', 'READ'])
  kind!: TaskKind;
}

export class SaveTaskTypesDto implements SaveTaskTypesRequest {
  @ApiProperty({ type: [TaskTypeDto] })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => TaskTypeDto)
  types!: TaskTypeDto[];
}

class HrItemDto {
  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @ValidateIf(given)
  @IsUUID()
  id!: string | null;

  @ApiProperty({ maxLength: 80 })
  @Text(80)
  title!: string;

  @ApiProperty({ enum: [0, 1, 2] })
  @IsIn([0, 1, 2])
  phase!: HrPhase;
}

export class SaveHrChecklistDto extends JobDto implements SaveHrChecklistRequest {
  @ApiProperty({ type: [HrItemDto] })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => HrItemDto)
  items!: HrItemDto[];
}
