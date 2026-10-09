import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  GIFT_STATUS_VALUES,
  type GiftStatus,
  ONBOARDING_DOCUMENT_NAME_MAX,
  ONBOARDING_DOCUMENTS_MAX,
} from '@repo/types';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

/** Collapses runs of whitespace, so "NID  copy " and "NID copy" are one document. */
const tidied = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : value;

export class OnboardingDocumentDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'An existing document to keep. Absent for one being added.',
  })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiProperty({ example: 'National ID (copy)', maxLength: ONBOARDING_DOCUMENT_NAME_MAX })
  @Transform(tidied)
  @IsString()
  @MinLength(1, { message: 'every document needs a name' })
  @MaxLength(ONBOARDING_DOCUMENT_NAME_MAX)
  name!: string;

  @ApiProperty({ description: 'Whether HR has received it.' })
  @IsBoolean()
  submitted!: boolean;
}

/**
 * The whole checklist, as HR sees it on screen.
 *
 * Sent in full on every save rather than as a list of changes: a document missing from
 * `documents` is a document removed, so what is stored is always exactly what was shown.
 */
export class SaveOnboardingDto {
  @ApiProperty({
    description: 'HR chose "None": no documents are needed, and `documents` must be empty.',
  })
  @IsBoolean()
  documentsNotRequired!: boolean;

  @ApiProperty({ type: [OnboardingDocumentDto], maxItems: ONBOARDING_DOCUMENTS_MAX })
  @IsArray()
  @ArrayMaxSize(ONBOARDING_DOCUMENTS_MAX)
  @ValidateNested({ each: true })
  @Type(() => OnboardingDocumentDto)
  documents!: OnboardingDocumentDto[];

  @ApiProperty({ enum: GIFT_STATUS_VALUES })
  @IsIn(GIFT_STATUS_VALUES)
  giftStatus!: GiftStatus;
}
