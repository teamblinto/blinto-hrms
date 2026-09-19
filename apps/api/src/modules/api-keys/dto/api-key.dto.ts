import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type {
  ApiKey,
  CreateApiKeyInput,
  CreatedApiKey,
  Permission,
  PersonSummary,
} from '@repo/types';
import { API_KEY_PERMISSIONS } from '@repo/types';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

const trimmed = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CreateApiKeyDto implements CreateApiKeyInput {
  @ApiProperty({ example: 'Performance System', maxLength: 100 })
  @IsString()
  @Transform(trimmed)
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  /**
   * Validated against the key allowlist here, not the whole catalogue: a request naming a
   * write capability is malformed rather than forbidden, and saying so at the door keeps the
   * service's own check for the case that matters -- a capability the caller does not hold.
   */
  @ApiProperty({
    enum: API_KEY_PERMISSIONS,
    isArray: true,
    example: ['attendance:read:any', 'leave:read:any'],
    description: 'Read-only capabilities only, and only ones the caller holds.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(API_KEY_PERMISSIONS.length)
  @IsIn(API_KEY_PERMISSIONS, { each: true })
  permissions!: Permission[];

  @ApiPropertyOptional({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When the key stops working. Omit or null for a key that does not expire.',
  })
  @IsOptional()
  @IsDateString()
  expiresAt?: string | null;
}

export class ApiKeyDto implements ApiKey {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ example: 'hrms_ak_Ab3dE9fG' })
  prefix!: string;

  @ApiProperty({ enum: API_KEY_PERMISSIONS, isArray: true })
  permissions!: Permission[];

  @ApiProperty({ type: Object, nullable: true, description: 'Who minted it, as a person summary.' })
  createdBy!: PersonSummary | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastUsedAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  expiresAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  revokedAt!: string | null;
}

export class CreatedApiKeyDto extends ApiKeyDto implements CreatedApiKey {
  @ApiProperty({
    description: 'The full key. Shown in this response only; the server keeps its hash.',
  })
  secret!: string;
}
