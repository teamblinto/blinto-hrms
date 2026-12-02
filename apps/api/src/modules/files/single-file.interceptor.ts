import {
  BadRequestException,
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  PayloadTooLargeException,
} from '@nestjs/common';
import { MAX_FILE_BYTES } from '@repo/types';
import type { Request, Response } from 'express';
import multer, { MulterError } from 'multer';
import type { Observable } from 'rxjs';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 5, fieldSize: 1024 },
}).single('file');

/**
 * Parses one multipart `file` field into memory (≤ 5 MB) with the prototype's messages.
 * Used by `POST /files` and by `PUT /me/avatar` (WP2).
 */
@Injectable()
export class SingleFileInterceptor implements NestInterceptor {
  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();

    await new Promise<void>((resolve, reject) => {
      upload(request, http.getResponse<Response>(), (error: unknown) => {
        if (!error) {
          resolve();
        } else if (error instanceof MulterError && error.code === 'LIMIT_FILE_SIZE') {
          reject(
            new PayloadTooLargeException({
              code: 'FILE_TOO_LARGE',
              message: 'The file is larger than 5 MB.',
            }),
          );
        } else {
          reject(
            new BadRequestException({
              code: 'INVALID_UPLOAD',
              message: error instanceof Error ? error.message : 'The upload could not be read.',
            }),
          );
        }
      });
    });

    if (!request.file) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'This field is required.',
        details: { file: ['This field is required.'] },
      });
    }

    return next.handle();
  }
}
