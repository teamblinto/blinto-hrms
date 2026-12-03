import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FILE_PURPOSES, type FilePurpose } from '@repo/types';
import { IsIn, IsOptional, IsUUID } from 'class-validator';

/** Avatars go through `PUT /me/avatar`, not `POST /files`. */
export const UPLOAD_PURPOSES = FILE_PURPOSES.filter((purpose) => purpose !== 'AVATAR');

export class UploadFileDto {
  @ApiProperty({ enum: UPLOAD_PURPOSES })
  @IsIn(UPLOAD_PURPOSES)
  purpose!: Exclude<FilePurpose, 'AVATAR'>;

  /** Required for exception evidence: the person being excused. */
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  subjectUserId?: string;
}
