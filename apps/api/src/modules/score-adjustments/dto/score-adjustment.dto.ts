import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  SCORE_CRITERIA,
  SCORE_TYPE_VALUES,
  type ScoreCriterion,
  type ScoreType,
} from '@repo/types';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

/** A calendar month, `YYYY-MM`, with a real month number. */
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const ALL_CRITERIA: readonly ScoreCriterion[] = [
  ...SCORE_CRITERIA.ATTENDANCE,
  ...SCORE_CRITERIA.LEAVE,
];

/** A deduction is points off a score of 100, so it can be anything from none to all of it. */
const MAX_DEDUCTION = 100;

/** Far past any real month's count, and the same ceiling the database holds. */
const MAX_COUNT = 100;

const trimmed = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CreateScoreAdjustmentDto {
  @ApiProperty({ format: 'uuid', description: 'The employee whose score is adjusted.' })
  @IsUUID()
  userId!: string;

  @ApiProperty({ enum: SCORE_TYPE_VALUES })
  @IsIn(SCORE_TYPE_VALUES)
  scoreType!: ScoreType;

  @ApiProperty({ example: '2026-09', description: 'The scoring month, `YYYY-MM`.' })
  @Matches(MONTH, { message: 'month must be a YYYY-MM month' })
  month!: string;

  /** Must belong to `scoreType`; the service refuses a criterion from the other score. */
  @ApiProperty({ enum: ALL_CRITERIA, example: 'UNAUTHORIZED_ABSENCE' })
  @IsIn(ALL_CRITERIA)
  criterion!: ScoreCriterion;

  @ApiProperty({
    minimum: 0,
    maximum: MAX_DEDUCTION,
    example: 0,
    description: 'The deduction, in points, the score should take for this criterion.',
  })
  @IsInt()
  @Min(0)
  @Max(MAX_DEDUCTION)
  adjustedDeduction!: number;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: MAX_COUNT,
    nullable: true,
    example: 0,
    description:
      'The count the score should report for this criterion, e.g. 0 unauthorised absences. Omitted or null leaves the calculated count.',
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(0)
  @Max(MAX_COUNT)
  adjustedCount?: number | null;

  @ApiProperty({ minLength: 3, maxLength: 300, example: 'The absence was an approved site visit.' })
  @Transform(trimmed)
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;
}

export class UpdateScoreAdjustmentDto {
  @ApiPropertyOptional({ minimum: 0, maximum: MAX_DEDUCTION })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_DEDUCTION)
  adjustedDeduction?: number;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: MAX_COUNT,
    nullable: true,
    description: 'Omitted keeps the count as it is; null returns it to the calculated count.',
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(0)
  @Max(MAX_COUNT)
  adjustedCount?: number | null;

  /** Required on every change, so the audit trail says why each one was made. */
  @ApiProperty({ minLength: 3, maxLength: 300 })
  @Transform(trimmed)
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;
}

export class ListScoreAdjustmentsDto {
  @ApiPropertyOptional({ example: '2026-09' })
  @IsOptional()
  @Matches(MONTH, { message: 'month must be a YYYY-MM month' })
  month?: string;

  @ApiPropertyOptional({ enum: SCORE_TYPE_VALUES })
  @IsOptional()
  @IsIn(SCORE_TYPE_VALUES)
  scoreType?: ScoreType;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 100 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 50;
}
