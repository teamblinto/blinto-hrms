import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UseInterceptors,
} from '@nestjs/common';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { above, canManage } from '@repo/domain';
import type { FileRef } from '@repo/types';
import type { Request, Response } from 'express';

import { actorOf, FORBIDDEN, NOT_FOUND } from '../../common/actor';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { UserPrincipal } from '../../common/types/request-user';
import { DirectoryService, subjectOf } from '../core/directory.service';
import { UploadFileDto } from './dto/upload-file.dto';
import { FilesService, toFileRef } from './files.service';
import { SingleFileInterceptor } from './single-file.interceptor';

const VIEWABLE = /^(image\/(png|jpe?g|webp|gif)|application\/pdf)$/;
const EXCEPTION_EVIDENCE = new Set(['ATTENDANCE_EXCEPTION_EVIDENCE', 'LEAVE_EXCEPTION_EVIDENCE']);

/** A new photo is a new file with its own id, so browsers can keep one and never ask again. */
const PHOTO_CACHE = 'private, max-age=31536000, immutable';
/** Leave attachments and evidence are private: a browser keeps them for five minutes only. */
const DOCUMENT_CACHE = 'private, max-age=300';

@ApiTags('files')
@Controller({ path: 'files', version: '1' })
export class FilesController {
  constructor(
    private readonly files: FilesService,
    private readonly directory: DirectoryService,
  ) {}

  @Post()
  @UseInterceptors(SingleFileInterceptor)
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload an attachment (multipart `file` + `purpose`)' })
  async upload(
    @Req() request: Request,
    @Body() dto: UploadFileDto,
    @CurrentUser() user: UserPrincipal,
  ): Promise<FileRef> {
    let subjectUserId = user.id;

    if (EXCEPTION_EVIDENCE.has(dto.purpose)) {
      if (!canManage(user)) {
        throw new ForbiddenException(FORBIDDEN);
      }

      if (!dto.subjectUserId) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'This field is required.',
          details: { subjectUserId: ['This field is required.'] },
        });
      }

      const subject = await this.directory.findActive(dto.subjectUserId);

      if (!subject) {
        throw new NotFoundException(NOT_FOUND);
      }

      // L5: the same rank rule as marking the exception, checked before the bytes are stored.
      if (!above(actorOf(user), subjectOf(subject))) {
        throw new ForbiddenException(FORBIDDEN);
      }

      subjectUserId = dto.subjectUserId;
    }

    // SingleFileInterceptor guarantees the file.
    const file = request.file!;

    return toFileRef(
      await this.files.upload({
        buffer: file.buffer,
        originalName: file.originalname,
        purpose: dto.purpose,
        uploadedById: user.id,
        subjectUserId,
      }),
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Download a file the caller may read' })
  async download(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Query('view') view?: string,
  ): Promise<StreamableFile> {
    const { file, body } = await this.files.open(actorOf(request), id);
    // `?view=1`: the in-app viewer. Uploads are checked to be images or PDFs (FilesService).
    const inline = file.purpose === 'AVATAR' || (view === '1' && VIEWABLE.test(file.contentType));
    const disposition = inline ? 'inline' : 'attachment';

    response.set({
      'Content-Type': file.contentType,
      'Content-Length': String(file.sizeBytes),
      'Content-Disposition': `${disposition}; filename*=UTF-8''${encodeURIComponent(file.originalName)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': file.purpose === 'AVATAR' ? PHOTO_CACHE : DOCUMENT_CACHE,
    });

    return new StreamableFile(body);
  }
}
