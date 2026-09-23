import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';

import { UserEntity, UserPermissionOverrideEntity } from '../../database/entities';
import { AudienceScope, Role, UserStatus } from '../../database/enums';
import { Permission } from '../rbac/permission';
import { roleHasPermission } from '../rbac/role-permissions';
import { UsersService } from '../users/users.service';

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
    @InjectRepository(UserPermissionOverrideEntity)
    private readonly overrides: Repository<UserPermissionOverrideEntity>,
    private readonly directory: UsersService,
  ) {}

  /**
   * Whoever has to act on one person's leave: their manager, themselves when they are their
   * own manager, or HR when no manager is named.
   *
   * The same routing the queue and the decision guard read, so the person told about a
   * request is the person who can decide it. Telling every `leave:approve` holder instead
   * would be the older, wider audience -- correct in the sense that they can all still see it,
   * and wrong in the sense that matters: five people pinged for a decision that belongs to
   * one is how a bell gets ignored.
   *
   * The line manager is not on this list. They are told about the request -- see
   * {@link leaveOverseers}, which every leave notification actually uses -- but they have no
   * decision to make on it, and a bell that asks somebody for a decision they cannot give is
   * the fastest way to teach them to ignore the bell.
   */
  async leaveApprovers(requesterId: string): Promise<string[]> {
    const route = await this.directory.routeLeaveFor(requesterId);

    // Their own request, and theirs to decide: nobody else is told, because nobody else has
    // anything to do about it.
    if (route.to === 'SELF') {
      return [route.userId];
    }

    const holders = await this.holders(Permission.LEAVE_APPROVE, requesterId);

    // Somebody who decides leave themselves is an administrator's to answer, so only the
    // administrators among the holders are asked.
    return route.to === 'ADMIN' ? this.holders(Permission.PERMISSION_MANAGE, requesterId) : holders;
  }

  /**
   * Whoever should know that one person's leave approved itself.
   *
   * Wider than {@link leaveApprovers} on purpose, and for the opposite reason that one is
   * narrow. A request awaiting a decision is a task, and a task pinged to five people is a
   * task nobody does. Leave that needed no decision is news, and the people who would have
   * decided it -- the manager, HR, the administrators -- are exactly the ones who would
   * otherwise find out when somebody failed to appear. Nobody here is asked to do anything;
   * the manager alone gets the controls, and the endpoints enforce that, not the audience.
   */
  async leaveOverseers(requesterId: string): Promise<string[]> {
    const [approvers, holders, managerId] = await Promise.all([
      this.leaveApprovers(requesterId),
      this.holders(Permission.LEAVE_APPROVE, requesterId),
      this.directory.managerIdOf(requesterId),
    ]);

    // The manager is named explicitly: they decide nothing now, so they are not among the
    // approvers, and leaving them off would mean a manager never heard that somebody who
    // reports to them had asked for a week away.
    return [...new Set([...approvers, ...holders, ...(managerId ? [managerId] : [])])].filter(
      (id) => id !== requesterId,
    );
  }

  /**
   * Everyone who may act on the thing being announced: the holders of one capability.
   *
   * Once "HR and administrators". That was right while a role decided everything, and wrong
   * the moment an administrator could hand `leave:approve` to a team lead or take it from an
   * HR colleague: the lead would decide on requests they were never told about, and the
   * colleague would be told about requests they could no longer open. So the audience is
   * resolved the same way the guard resolves access -- role defaults, then overrides -- and
   * the two cannot disagree about who a notification is for.
   *
   * Two small reads rather than a join: active accounts with their role, and the override
   * rows naming this one capability. The workforce is tens of people, not thousands, and the
   * filter is a set membership per person.
   */
  async holders(permission: Permission, exceptUserId?: string): Promise<string[]> {
    const [people, overrides] = await Promise.all([
      this.users.find({
        where: { status: UserStatus.ACTIVE, ...(exceptUserId ? { id: Not(exceptUserId) } : {}) },
        select: { id: true, role: true },
      }),
      this.overrides.find({ where: { permission }, select: { userId: true, granted: true } }),
    ]);

    const overridesByUser = new Map<string, boolean>();

    for (const override of overrides) {
      overridesByUser.set(override.userId, override.granted);
    }

    return people
      .filter((person) => {
        if (person.role === Role.ADMIN) {
          return true;
        }

        const override = overridesByUser.get(person.id);

        return override ?? roleHasPermission(person.role, permission);
      })
      .map((person) => person.id);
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
