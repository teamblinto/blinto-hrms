import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { LIFECYCLE_VALUES } from '@repo/types';
import { Transform } from 'class-transformer';
import { ArrayUnique, IsArray, IsIn, IsOptional } from 'class-validator';

/**
 * A `?lifecycle=` query filter: one status, or several separated by commas.
 *
 * `CURRENT,UPCOMING` is what a dashboard asks for ("not over yet") and `PAST` is what a
 * history tab asks for, so a list rather than a single value -- and an unknown status is
 * refused by name rather than silently matching nothing.
 */
export function LifecycleFilter(): PropertyDecorator {
  return applyDecorators(
    ApiPropertyOptional({
      description: 'Comma-separated lifecycle statuses to include.',
      example: 'CURRENT,UPCOMING',
      enum: LIFECYCLE_VALUES,
      isArray: true,
    }),
    IsOptional(),
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string'
        ? value
            .split(',')
            .map((part) => part.trim().toUpperCase())
            .filter((part) => part.length > 0)
        : value,
    ),
    IsArray(),
    ArrayUnique(),
    IsIn(LIFECYCLE_VALUES, {
      each: true,
      message: `each value in lifecycle must be one of: ${LIFECYCLE_VALUES.join(', ')}`,
    }),
  );
}
