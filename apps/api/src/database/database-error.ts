import { QueryFailedError } from 'typeorm';

/**
 * PostgreSQL SQLSTATE codes the application reacts to by name.
 *
 * Matching on the driver code rather than on a TypeORM error subclass keeps the
 * handling stable across TypeORM versions, which change their error hierarchy far more
 * often than PostgreSQL changes its error classes.
 */
export const PostgresErrorCode = {
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
  NOT_NULL_VIOLATION: '23502',
  INVALID_TEXT_REPRESENTATION: '22P02',
  CANNOT_CONNECT_NOW: '57P03',
} as const;

/**
 * Narrows to the concrete error type. `QueryFailedError` is generic in its cause, and a
 * bare `instanceof` leaves that parameter as `any`, so the guard pins it here once
 * rather than at every call site.
 */
export function isQueryFailedError(error: unknown): error is QueryFailedError<Error> {
  return error instanceof QueryFailedError;
}

/** The driver's SQLSTATE for a failed query, when it reported one. */
export function databaseErrorCode(error: unknown): string | undefined {
  if (!isQueryFailedError(error)) {
    return undefined;
  }

  return (error.driverError as { code?: string } | undefined)?.code;
}

/**
 * Which constraint or unique index a failed query violated.
 *
 * Needed as soon as one table has more than one unique column: `users` is now unique on both
 * the email address and the company's employee identifier, and reporting "already exists"
 * without saying which of the two would leave the caller guessing at what to change.
 */
export function databaseErrorConstraint(error: unknown): string | undefined {
  if (!isQueryFailedError(error)) {
    return undefined;
  }

  return (error.driverError as { constraint?: string } | undefined)?.constraint;
}
