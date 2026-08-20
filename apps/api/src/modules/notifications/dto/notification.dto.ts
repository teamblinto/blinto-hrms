import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsArray, IsEnum, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

import { NOTIFICATION_CATEGORY_VALUES, NotificationCategory } from '../../../database/enums';

export class ListNotificationsDto {
  @ApiPropertyOptional({ enum: NOTIFICATION_CATEGORY_VALUES })
  @IsOptional()
  @IsEnum(NOTIFICATION_CATEGORY_VALUES)
  category?: NotificationCategory;

  @ApiPropertyOptional({ default: 30, minimum: 1, maximum: 100 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 30;
}

export class MarkReadDto {
  /** Specific notifications. Ignored when a category is given. */
  @ApiPropertyOptional({ type: [String], format: 'uuid' })
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  ids?: string[];

  /** Clears a whole section, which is what visiting the page does. */
  @ApiPropertyOptional({ enum: NOTIFICATION_CATEGORY_VALUES })
  @IsOptional()
  @IsEnum(NOTIFICATION_CATEGORY_VALUES)
  category?: NotificationCategory;
}
