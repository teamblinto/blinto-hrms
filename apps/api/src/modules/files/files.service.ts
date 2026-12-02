import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type Actor, canReadFile, canViewLeaveRequest } from '@repo/domain';
import { AVATAR_MIN_PX, type FilePurpose, type FileRef, MAX_FILE_BYTES } from '@repo/types';
import { createHash, randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { type EntityManager, IsNull, LessThan, Repository } from 'typeorm';

import { NOT_FOUND } from '../../common/actor';
import { FileEntity, LeaveRequestEntity } from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { DirectoryService, subjectOf } from '../core/directory.service';
import { imageSize, sanitizeFileName, sniffType } from './sniff';
import { OBJECT_STORAGE, type ObjectStorage } from './storage/object-storage';

export interface UploadInput {
  buffer: Buffer;
  originalName: string;
  purpose: FilePurpose;
  uploadedById: string;
  subjectUserId: string;
}

export const toFileRef = (file: FileEntity): FileRef => ({
  id: file.id,
  name: file.originalName,
  contentType: file.contentType,
  sizeBytes: file.sizeBytes,
  purpose: file.purpose,
});

const SWEEP_AFTER_MS = 24 * 60 * 60 * 1000;
/** ENGINEERING L5: uploads waiting to be attached, per person (100 MB at 5 MB each). */
export const MAX_UNATTACHED_PER_USER = 20;

/** Upload, authorization-checked reads, linking to records, and the sweep (SPEC §7.16). */
@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);

  constructor(
    @InjectRepository(FileEntity) private readonly files: Repository<FileEntity>,
    @InjectRepository(LeaveRequestEntity)
    private readonly leaveRequests: Repository<LeaveRequestEntity>,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    private readonly directory: DirectoryService,
    private readonly audit: AuditService,
  ) {}

  /** Validates by content, stores the bytes, records the row. Avatars attach immediately. */
  async upload(input: UploadInput): Promise<FileEntity> {
    if (input.buffer.length === 0) {
      throw new BadRequestException({ code: 'INVALID_FILE', message: 'Attach an image or a PDF.' });
    }

    if (input.buffer.length > MAX_FILE_BYTES) {
      throw new PayloadTooLargeException({
        code: 'FILE_TOO_LARGE',
        message: 'The file is larger than 5 MB.',
      });
    }

    const contentType = sniffType(input.buffer);

    if (input.purpose === 'AVATAR') {
      if (contentType !== 'image/png' && contentType !== 'image/jpeg') {
        throw new BadRequestException({
          code: 'INVALID_FILE',
          message: 'Use a PNG or JPEG image.',
        });
      }

      const size = imageSize(input.buffer, contentType);

      if (!size || size.width < AVATAR_MIN_PX || size.height < AVATAR_MIN_PX) {
        throw new BadRequestException({
          code: 'IMAGE_TOO_SMALL',
          message: 'The photo must be at least 400 x 400 px.',
        });
      }
    } else if (!contentType) {
      throw new BadRequestException({ code: 'INVALID_FILE', message: 'Attach an image or a PDF.' });
    }

    // shortcut: concurrent uploads can pass the count together, so the cap can be exceeded by a
    // few in a burst; the per-IP throttle bounds that. Upgrade to a per-user lock if it matters.
    const unattached = await this.files.count({
      where: { uploadedById: input.uploadedById, attachedAt: IsNull(), deletedAt: IsNull() },
    });

    if (unattached >= MAX_UNATTACHED_PER_USER) {
      throw new HttpException(
        {
          code: 'TOO_MANY_UPLOADS',
          message: 'Too many of your uploads are not attached yet. Try again later.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const id = randomUUID();
    const now = new Date();
    const storageKey = `files/${String(now.getUTCFullYear())}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${id}`;

    await this.storage.put(storageKey, input.buffer, contentType);

    const file = await this.files.save(
      this.files.create({
        id,
        storageKey,
        originalName: sanitizeFileName(input.originalName),
        contentType,
        sizeBytes: input.buffer.length,
        sha256: createHash('sha256').update(input.buffer).digest('hex'),
        purpose: input.purpose,
        uploadedById: input.uploadedById,
        subjectUserId: input.subjectUserId,
        attachedAt: input.purpose === 'AVATAR' ? now : null,
        deletedAt: null,
      }),
    );

    await this.audit.record({
      actorUserId: input.uploadedById,
      action: 'FILE_UPLOADED',
      entityType: 'file',
      entityId: file.id,
      newValues: { purpose: file.purpose, sizeBytes: file.sizeBytes, contentType },
    });

    return file;
  }

  /**
   * Links an uploaded file to a record inside the caller's transaction. Requires the caller to
   * be the uploader, the purpose to match, and the file to be live and not linked elsewhere.
   */
  async attach(
    manager: EntityManager,
    fileId: string,
    expected: { uploadedById: string; purpose: FilePurpose },
  ): Promise<FileEntity> {
    const repository = manager.getRepository(FileEntity);
    const file = await repository.findOne({
      where: { id: fileId },
      lock: { mode: 'pessimistic_write' },
    });

    if (
      file?.deletedAt !== null ||
      file.uploadedById !== expected.uploadedById ||
      file.purpose !== expected.purpose
    ) {
      throw new BadRequestException({
        code: 'INVALID_FILE_REFERENCE',
        message: 'The attached file is not available. Choose the file again.',
      });
    }

    if (file.attachedAt !== null) {
      throw new ConflictException({
        code: 'FILE_ALREADY_ATTACHED',
        message: 'The attached file is already in use. Choose the file again.',
      });
    }

    file.attachedAt = new Date();
    await repository.update({ id: file.id }, { attachedAt: file.attachedAt });

    return file;
  }

  /** Soft-deletes a file and removes its bytes (used when an avatar is replaced). */
  async remove(fileId: string): Promise<void> {
    const file = await this.files.findOne({ where: { id: fileId } });

    if (!file || file.deletedAt) {
      return;
    }

    await this.files.update({ id: file.id }, { deletedAt: new Date() });
    await this.storage.delete(file.storageKey).catch((error: unknown) => {
      this.logger.warn(`Could not delete object ${file.storageKey}: ${String(error)}`);
    });
  }

  /** Metadata by id for building `FileRef`s; null when missing or deleted. */
  async findLive(fileId: string | null): Promise<FileEntity | null> {
    return fileId ? this.files.findOne({ where: { id: fileId, deletedAt: IsNull() } }) : null;
  }

  /** The bytes, if `actor` may read the file; otherwise 404 so existence is not revealed. */
  async open(actor: Actor, fileId: string): Promise<{ file: FileEntity; body: Readable }> {
    const file = await this.findLive(fileId);

    if (!file || !(await this.mayRead(actor, file))) {
      throw new NotFoundException(NOT_FOUND);
    }

    return { file, body: await this.storage.get(file.storageKey) };
  }

  /** Deletes unattached uploads older than 24 h. Returns how many were removed. */
  async sweep(manager: EntityManager): Promise<number> {
    const repository = manager.getRepository(FileEntity);
    const stale = await repository.find({
      where: {
        attachedAt: IsNull(),
        deletedAt: IsNull(),
        createdAt: LessThan(new Date(Date.now() - SWEEP_AFTER_MS)),
      },
      take: 500,
    });

    for (const file of stale) {
      await this.storage.delete(file.storageKey);
      await repository.update({ id: file.id }, { deletedAt: new Date() });
    }

    return stale.length;
  }

  private async mayRead(actor: Actor, file: FileEntity): Promise<boolean> {
    if (file.attachedAt === null) {
      return file.uploadedById === actor.id;
    }

    const owner = (await this.directory.usersById([file.subjectUserId])).get(file.subjectUserId);

    if (!owner) {
      return false;
    }

    let canViewLinkedLeave = false;

    if (file.purpose === 'LEAVE_ATTACHMENT') {
      const request = await this.leaveRequests.findOne({
        select: { id: true, userId: true },
        where: { attachmentFileId: file.id },
      });
      const requester = request
        ? (await this.directory.usersById([request.userId])).get(request.userId)
        : undefined;

      canViewLinkedLeave =
        request !== null &&
        requester !== undefined &&
        canViewLeaveRequest(actor, request, subjectOf(requester));
    }

    return canReadFile(
      actor,
      { purpose: file.purpose, subject: subjectOf(owner), uploadedById: file.uploadedById },
      { canViewLinkedLeave },
    );
  }
}
