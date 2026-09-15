import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class TeamQueryDto {
  @ApiPropertyOptional({ default: false, description: 'Include teams that were switched off.' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === 'true' || value === true)
  @IsBoolean()
  includeInactive?: boolean;
}

export class CreateTeamDto {
  @ApiProperty({ example: 'Platform', maxLength: 100 })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  /**
   * Capped at a number no real team reaches, which is all the validation a planned figure
   * warrants: it is never enforced against the membership, so the only thing worth refusing
   * is a value that is obviously a typo.
   */
  @ApiPropertyOptional({
    description: 'Planned headcount. Displayed, never enforced.',
    maximum: 500,
    minimum: 1,
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(500)
  plannedSize?: number | null;

  @ApiPropertyOptional({ description: 'Must be one of the members named below.' })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  leadUserId?: string | null;

  @ApiPropertyOptional({ description: 'The whole membership. Replaces whatever the team had.' })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  memberIds?: string[];
}

export class UpdateTeamDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ maximum: 500, minimum: 1 })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(500)
  plannedSize?: number | null;

  @ApiPropertyOptional({ description: 'Set false to switch the team off without deleting it.' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  /**
   * Membership and lead travel with the rest of the edit.
   *
   * One request rather than three, because the screen presents a team as one thing and saving
   * it is one act. Sending them separately would let a save half-succeed -- renamed but not
   * reassigned -- with nothing to tell the person which half took.
   */
  @ApiPropertyOptional({ description: 'The whole membership. Replaces whatever the team had.' })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  memberIds?: string[];

  @ApiPropertyOptional({ description: 'Null removes the lead, leaving the team to HR.' })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  leadUserId?: string | null;
}

export class SetTeamMembersDto {
  @ApiProperty({ description: 'The whole membership after this edit, not the additions.' })
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  memberIds!: string[];
}

export class SetTeamLeadDto {
  @ApiPropertyOptional({ description: 'Null removes the lead, leaving the team to HR.' })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  leadUserId!: string | null;
}
