import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { MarkReadRequest } from '@repo/types';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class MarkReadDto implements MarkReadRequest {
  @ApiProperty({ type: [String], minItems: 1, maxItems: 500 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  keys!: string[];

  @ApiPropertyOptional({ description: 'False puts them back to unread.' })
  @IsOptional()
  @IsBoolean()
  read?: boolean;
}
