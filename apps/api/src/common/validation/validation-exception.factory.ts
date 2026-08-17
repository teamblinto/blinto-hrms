import { BadRequestException } from '@nestjs/common';
import type { ValidationError } from 'class-validator';

/**
 * Turns class-validator output into field-keyed detail rather than the default flat
 * array of sentences, so clients can attach messages to the inputs that produced them.
 */
export function validationExceptionFactory(errors: ValidationError[]): BadRequestException {
  return new BadRequestException({
    code: 'VALIDATION_FAILED',
    message: 'Request validation failed.',
    details: collect(errors),
  });
}

function collect(
  errors: ValidationError[],
  parentPath = '',
  accumulator: Record<string, string[]> = {},
): Record<string, string[]> {
  for (const error of errors) {
    const path = parentPath ? `${parentPath}.${error.property}` : error.property;
    const messages = Object.values(error.constraints ?? {});

    if (messages.length > 0) {
      accumulator[path] = [...(accumulator[path] ?? []), ...messages];
    }

    if (error.children && error.children.length > 0) {
      collect(error.children, path, accumulator);
    }
  }

  return accumulator;
}
