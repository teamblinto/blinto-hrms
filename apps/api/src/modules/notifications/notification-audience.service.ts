import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Not, Repository } from 'typeorm';

import { UserEntity } from '../../database/entities';
import { AudienceScope, Role, UserStatus } from '../../database/enums';

/**
 * Who gets told.
 *
 * Every rule here answers the same question the underlying resource already answers: a
 * notification must never widen who could see the thing it describes. Leave is visible to
 * HR, administrators, and the person it belongs to, so that is exactly who hears about
 * it; an announcement's audience is the one already stored on the announcement. Keeping
 * the two in step by construction means there is no second access-control system that can
 * drift out of agreement with the first.
 *
 * Suspended accounts are excluded throughout. Someone who cannot sign in has no use for a
 * notification, and writing rows they will never read only inflates the table.
 */
@Injectable()
export class NotificationAudienceService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
  ) {}

  /** HR and administrators: the people who act on requests. */
  async managers(exceptUserId?: string): Promise<string[]> {
    return this.idsWhere({
      role: In([Role.ADMIN, Role.HR]),
      ...(exceptUserId ? { id: Not(exceptUserId) } : {}),
    });
  }

  /** Everyone with an active account. */
  async everyone(exceptUserId?: string): Promise<string[]> {
    return this.idsWhere(exceptUserId ? { id: Not(exceptUserId) } : {});
  }

  /**
   * The audience an announcement or company event already declares.
   *
   * Reused rather than re-derived, so a departmental announcement notifies exactly the
   * people who can open it.
   */
  async forScope(
    scope: AudienceScope,
    departmentId: string | null,
    exceptUserId?: string,
  ): Promise<string[]> {
    if (scope === AudienceScope.ALL || !departmentId) {
      return this.everyone(exceptUserId);
    }

    return this.idsWhere({
      departmentId,
      ...(exceptUserId ? { id: Not(exceptUserId) } : {}),
    });
  }

  private async idsWhere(where: Record<string, unknown>): Promise<string[]> {
    const rows = await this.users.find({
      where: { status: UserStatus.ACTIVE, ...where },
      select: { id: true },
    });

    return rows.map((row) => row.id);
  }
}
