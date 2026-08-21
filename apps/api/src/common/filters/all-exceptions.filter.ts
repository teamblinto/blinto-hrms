import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ApiErrorResponse } from '@repo/types';
import type { Request, Response } from 'express';
import { EntityNotFoundError, type QueryFailedError } from 'typeorm';

import {
  databaseErrorCode,
  isQueryFailedError,
  PostgresErrorCode,
} from '../../database/database-error';

interface NormalisedError {
  status: number;
  code: string;
  message: string;
  details?: Record<string, string[]>;
}

/** Plain number so the comparison below is not an enum-to-number mismatch. */
const SERVER_ERROR_THRESHOLD = 500;

const DEFAULT_CODES: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'BAD_REQUEST',
  [HttpStatus.UNAUTHORIZED]: 'UNAUTHORIZED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.CONFLICT]: 'CONFLICT',
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'PAYLOAD_TOO_LARGE',
  [HttpStatus.TOO_MANY_REQUESTS]: 'TOO_MANY_REQUESTS',
  [HttpStatus.INTERNAL_SERVER_ERROR]: 'INTERNAL_SERVER_ERROR',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'SERVICE_UNAVAILABLE',
};

/**
 * Renders every failure as one predictable JSON shape.
 *
 * A single `@Catch()` filter is used instead of several narrower ones because global
 * filter precedence is easy to get subtly wrong; here the mapping order is explicit and
 * readable in one place.
 *
 * Nothing about an unexpected failure reaches the client: stack traces and raw database
 * messages are logged with a request id and replaced with a generic message.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<Request>();
    const response = context.getResponse<Response>();
    const requestId = (request as Request & { id?: string }).id;
    const normalised = this.normalise(exception);

    if (normalised.status >= SERVER_ERROR_THRESHOLD) {
      this.logger.error(
        `${request.method} ${request.originalUrl} failed [${requestId ?? 'no-request-id'}]`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    } else {
      this.logger.debug(
        `${request.method} ${request.originalUrl} -> ${String(normalised.status)} ${normalised.code}`,
      );
    }

    const body: ApiErrorResponse = {
      statusCode: normalised.status,
      code: normalised.code,
      message: normalised.message,
      path: request.originalUrl,
      timestamp: new Date().toISOString(),
      ...(requestId ? { requestId } : {}),
      ...(normalised.details ? { details: normalised.details } : {}),
    };

    response.status(normalised.status).json(body);
  }

  private normalise(exception: unknown): NormalisedError {
    if (exception instanceof HttpException) {
      return this.fromHttpException(exception);
    }

    if (exception instanceof EntityNotFoundError) {
      return {
        status: HttpStatus.NOT_FOUND,
        code: 'RESOURCE_NOT_FOUND',
        message: 'The requested record does not exist.',
      };
    }

    if (isQueryFailedError(exception)) {
      return this.fromQueryError(exception);
    }

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred.',
    };
  }

  private fromHttpException(exception: HttpException): NormalisedError {
    const status = exception.getStatus();
    const payload = exception.getResponse();
    const fallbackCode = DEFAULT_CODES[status] ?? 'ERROR';

    if (typeof payload === 'string') {
      return { status, code: fallbackCode, message: payload };
    }

    const body = payload as {
      code?: unknown;
      message?: unknown;
      details?: unknown;
    };

    return {
      status,
      code: typeof body.code === 'string' ? body.code : fallbackCode,
      message: this.toMessage(body.message) ?? exception.message,
      ...(this.toDetails(body.details) ? { details: this.toDetails(body.details) } : {}),
    };
  }

  /**
   * Maps PostgreSQL SQLSTATE classes, not TypeORM types, because the driver code is the
   * only part of a failed query that is stable across TypeORM versions.
   */
  private fromQueryError(exception: QueryFailedError<Error>): NormalisedError {
    const code = databaseErrorCode(exception);

    switch (code) {
      case PostgresErrorCode.UNIQUE_VIOLATION:
        return {
          status: HttpStatus.CONFLICT,
          code: 'RESOURCE_CONFLICT',
          message: 'A record with these details already exists.',
        };
      case PostgresErrorCode.FOREIGN_KEY_VIOLATION:
        return {
          status: HttpStatus.BAD_REQUEST,
          code: 'RELATED_RECORD_MISSING',
          message: 'A referenced record does not exist.',
        };
      case PostgresErrorCode.NOT_NULL_VIOLATION:
      case PostgresErrorCode.INVALID_TEXT_REPRESENTATION:
        return {
          status: HttpStatus.BAD_REQUEST,
          code: 'INVALID_QUERY',
          message: 'The request could not be processed.',
        };
      case 'ECONNREFUSED':
      case PostgresErrorCode.CANNOT_CONNECT_NOW:
        return {
          status: HttpStatus.SERVICE_UNAVAILABLE,
          code: 'DATABASE_UNAVAILABLE',
          message: 'The service is temporarily unavailable.',
        };
      default:
        this.logger.error(`Unmapped database error ${code ?? 'unknown'}`, exception.stack);
        return {
          status: HttpStatus.INTERNAL_SERVER_ERROR,
          code: 'DATABASE_ERROR',
          message: 'An unexpected error occurred.',
        };
    }
  }

  private toMessage(value: unknown): string | undefined {
    if (typeof value === 'string') {
      return value;
    }

    if (Array.isArray(value)) {
      return value.filter((entry): entry is string => typeof entry === 'string').join('; ');
    }

    return undefined;
  }

  private toDetails(value: unknown): Record<string, string[]> | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return undefined;
    }

    const entries = Object.entries(value as Record<string, unknown>).filter(
      (entry): entry is [string, string[]] =>
        Array.isArray(entry[1]) && entry[1].every((item) => typeof item === 'string'),
    );

    return entries.length > 0 ? Object.fromEntries(entries) : undefined;
  }
}
