import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { SessionUser } from '@repo/types';
import { Repository } from 'typeorm';

import { UserEntity } from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { DirectoryService, fullNameOf, personRef } from '../core/directory.service';
import { FilesService } from '../files/files.service';
import type { UpdateProfileDto } from './dto/people.dto';
import { splitFullName } from './people.rules';

/** Own profile: name, phone and photo (D8). Email and the rest are read-only here. */
@Injectable()
export class ProfileService {
  constructor(
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    private readonly directory: DirectoryService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
  ) {}

  async update(userId: string, dto: UpdateProfileDto): Promise<SessionUser> {
    const user = await this.users.findOneByOrFail({ id: userId });
    const before = { fullName: fullNameOf(user), phone: user.phone };
    const name = splitFullName(dto.fullName);
    const after = { fullName: fullNameOf(name), phone: dto.phone ?? null };

    if (before.fullName !== after.fullName || before.phone !== after.phone) {
      await this.users.update({ id: userId }, { ...name, phone: after.phone });
      await this.audit.record({
        actorUserId: userId,
        action: 'PROFILE_UPDATED',
        entityType: 'user',
        entityId: userId,
        oldValues: before,
        newValues: after,
      });
    }

    return this.sessionUser(userId);
  }

  /** PNG/JPEG ≥ 400×400 (checked by `FilesService`); the previous photo is deleted. */
  async changeAvatar(userId: string, file: Express.Multer.File): Promise<SessionUser> {
    const uploaded = await this.files.upload({
      buffer: file.buffer,
      originalName: file.originalname,
      purpose: 'AVATAR',
      uploadedById: userId,
      subjectUserId: userId,
    });
    const { avatarFileId: previous } = await this.users.findOneByOrFail({ id: userId });

    await this.users.update({ id: userId }, { avatarFileId: uploaded.id });
    await this.audit.record({
      actorUserId: userId,
      action: 'AVATAR_CHANGED',
      entityType: 'user',
      entityId: userId,
      oldValues: { avatarFileId: previous },
      newValues: { avatarFileId: uploaded.id },
    });

    if (previous) {
      await this.files.remove(previous);
    }

    return this.sessionUser(userId);
  }

  /** Same shape as `AuthService.sessionFor().user`. */
  private async sessionUser(userId: string): Promise<SessionUser> {
    const user = await this.users.findOneOrFail({
      where: { id: userId },
      relations: { department: true },
    });
    const led = await this.directory.departmentLedBy(user.id);

    return {
      ...personRef(user),
      email: user.email,
      phone: user.phone,
      employmentTypeSince: user.employmentTypeSince,
      leadsDepartmentId: led?.id ?? null,
      leadsDepartmentName: led?.name ?? null,
      hasPassword: user.passwordHash !== null,
      mustChangePassword: user.mustChangePassword,
      isSystemAccount: user.isSystemAccount,
    };
  }
}
