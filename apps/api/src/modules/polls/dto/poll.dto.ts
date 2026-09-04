import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreatePollDto {
  @ApiProperty({ example: 'Which Friday should the team lunch be on?', maxLength: 300 })
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  question!: string;

  @ApiPropertyOptional({
    description: 'Why the question is being asked, and what the answers will decide.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(4_000)
  description?: string;

  /**
   * The answers, in the order they should appear.
   *
   * At least two, because a poll with one answer asks nothing. Capped at ten: beyond that the
   * percentages are all single digits and the result stops distinguishing anything, which is
   * a sign the question wanted a different shape.
   */
  @ApiProperty({ example: ['The 12th', 'The 19th', 'The 26th'], maxItems: 10, minItems: 2 })
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  options!: string[];

  /**
   * When voting stops on its own. Omitted, the poll runs until somebody closes it.
   *
   * Refused if it has already passed: that would open a poll that is closed, so the screen
   * would show a question nobody can answer.
   */
  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsISO8601()
  closesAt?: string;
}

/**
 * Everything is optional, and everything is refused once somebody has voted -- rewording an
 * answer already chosen changes what that vote meant, and nothing in the result would say so.
 */
export class UpdatePollDto extends PartialType(CreatePollDto) {}

export class CastVoteDto {
  @ApiProperty({ format: 'uuid', description: 'The chosen option. Must belong to this poll.' })
  @IsUUID()
  optionId!: string;
}

export class ListPollsDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 10, minimum: 1, maximum: 100 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 10;
}
