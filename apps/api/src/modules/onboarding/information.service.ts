import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type Actor,
  canEditMember,
  canManage,
  isBirthDate,
  isPhone,
  samePhone,
} from '@repo/domain';
import type {
  InformationFields,
  InformationState,
  MyInformation,
  PersonInformation,
} from '@repo/types';
import { DataSource, In, type EntityManager, Repository } from 'typeorm';

import { FORBIDDEN, NOT_FOUND } from '../../common/actor';
import { businessDate } from '../../common/time/business-date';
import { EmployeeInformationEntity, UserEntity } from '../../database/entities';
import { type AuditAction, AuditService } from '../audit/audit.service';
import { DirectoryService, fullNameOf, personRef, subjectOf } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { FirstDayService } from './first-day.service';

const invalid = (details: Record<string, string>): BadRequestException => {
  const [message = 'Check the form.'] = Object.values(details);

  return new BadRequestException({
    code: 'VALIDATION_FAILED',
    message,
    details: Object.fromEntries(Object.entries(details).map(([k, v]) => [k, [v]])),
  });
};

/** Personal information: the person fills it in, HR checks it (info.js). */
@Injectable()
export class InformationService {
  constructor(
    @InjectRepository(EmployeeInformationEntity)
    private readonly information: Repository<EmployeeInformationEntity>,
    private readonly dataSource: DataSource,
    private readonly directory: DirectoryService,
    private readonly settings: OrganizationSettingsService,
    private readonly firstDay: FirstDayService,
    private readonly audit: AuditService,
  ) {}

  /** Where each person's information stands, without any of its values. */
  async states(userIds: readonly string[]): Promise<Map<string, InformationState>> {
    if (!userIds.length) return new Map();
    const rows = await this.information.findBy({ userId: In([...userIds]) });
    const by = new Map(rows.map((r) => [r.userId, r]));
    const checkers = await this.directory.usersById(
      rows.flatMap((r) => (r.approvedById ? [r.approvedById] : [])),
    );
    const tz = await this.settings.timezone();

    return new Map(
      userIds.map((id) => {
        const r = by.get(id);
        const approver = r?.approvedById ? checkers.get(r.approvedById) : undefined;
        const on = (at: Date | null | undefined) => (at ? businessDate(tz, at) : null);
        return [
          id,
          {
            status: r?.filledAt ? r.status : 'MISSING',
            sentOn: on(r?.sentAt ?? r?.filledAt),
            askedNote: r?.status === 'AGAIN' ? r.askedNote : null,
            askedOn: r?.status === 'AGAIN' ? on(r.askedAt) : null,
            approvedByName: approver ? fullNameOf(approver) : null,
            approvedOn: on(r?.approvedAt),
            remindedOn: on(r?.remindedAt),
          },
        ];
      }),
    );
  }

  async mine(userId: string): Promise<MyInformation> {
    const user = (await this.directory.usersById([userId])).get(userId);
    if (!user) throw new NotFoundException(NOT_FOUND);

    return this.wire(user);
  }

  async save(actor: Actor, input: InformationFields): Promise<MyInformation> {
    const today = await this.settings.today();
    const errors: Record<string, string> = {};
    if (!isPhone(input.phone)) errors.phone = 'Enter a valid phone number.';
    if (!isPhone(input.emergencyPhone)) errors.emergencyPhone = 'Enter a valid phone number.';
    else if (samePhone(input.phone, input.emergencyPhone))
      errors.emergencyPhone = 'Use a different number from your own.';
    if (!isBirthDate(input.birthDate, today)) errors.birthDate = 'Enter your date of birth.';
    if (Object.keys(errors).length) throw invalid(errors);

    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(EmployeeInformationEntity);
      const users = manager.getRepository(UserEntity);
      await repo.createQueryBuilder().insert().values({ userId: actor.id }).orIgnore().execute();
      const old = await repo.findOneOrFail({
        where: { userId: actor.id },
        lock: { mode: 'pessimistic_write' },
      });
      const user = await users.findOneByOrFail({ id: actor.id });
      const now = new Date();
      const send = user.role !== 'OWNER' && (!old.filledAt || old.status === 'AGAIN');
      const { phone, ...fields } = input;
      // Names of the changed fields only; the values are personal.
      const changed = [
        ...(user.phone === phone ? [] : ['phone']),
        ...Object.keys(fields).filter(
          (k) => old[k as keyof typeof fields] !== fields[k as keyof typeof fields],
        ),
      ];
      await repo.update(
        { userId: actor.id },
        {
          ...fields,
          filledAt: old.filledAt ?? now,
          ...(send
            ? {
                status: 'CHECK',
                sentAt: now,
                submissions: old.submissions + 1,
                approvedAt: null,
                approvedById: null,
              }
            : {}),
        },
      );
      if (user.phone !== phone) await users.update({ id: actor.id }, { phone });
      if (changed.length)
        await this.audit.record(
          {
            actorUserId: actor.id,
            action: 'INFORMATION_SAVED',
            entityType: 'user',
            entityId: actor.id,
            newValues: { fields: changed, sentToHr: send },
          },
          manager,
        );
      await this.firstDay.refresh(manager, actor.id);
    });

    return this.mine(actor.id);
  }

  /** For HR, Admin or the Owner above this person. */
  async person(actor: Actor, userId: string): Promise<PersonInformation> {
    const user = await this.readable(actor, userId, true);
    const x = await this.wire(user);
    // A former member's information can only be read.
    const other = user.id !== actor.id && user.status === 'ACTIVE';

    return {
      ...x,
      person: personRef(user),
      locked: user.firstDayLock,
      canCheck: other && x.status === 'CHECK',
      canRemind: other && x.status === 'MISSING' && user.role !== 'OWNER',
    };
  }

  async approve(actor: Actor, userId: string): Promise<PersonInformation> {
    await this.change(
      actor,
      userId,
      'CHECK',
      { status: 'DONE', approvedAt: new Date(), approvedById: actor.id },
      'INFORMATION_APPROVED',
    );

    return this.person(actor, userId);
  }

  async askAgain(actor: Actor, userId: string, note: string): Promise<PersonInformation> {
    await this.change(
      actor,
      userId,
      'CHECK',
      {
        status: 'AGAIN',
        askedNote: note,
        askedAt: new Date(),
        askedById: actor.id,
        submissions: () => 'submissions + 1',
      },
      'INFORMATION_ASKED_AGAIN',
    );

    return this.person(actor, userId);
  }

  async remind(actor: Actor, userId: string): Promise<PersonInformation> {
    const now = await this.person(actor, userId);
    if (!now.canRemind) throw this.moved();
    await this.information
      .createQueryBuilder()
      .insert()
      .values({ userId, remindedAt: new Date(), remindedById: actor.id })
      .orUpdate(['reminded_at', 'reminded_by_id'], ['user_id'])
      .execute();
    await this.audit.record({
      actorUserId: actor.id,
      action: 'INFORMATION_REMINDED',
      entityType: 'user',
      entityId: userId,
    });

    return this.person(actor, userId);
  }

  /** People whose information waits for this actor's check. */
  async toCheck(actor: Actor): Promise<{ user: UserEntity; sentAt: Date; submissions: number }[]> {
    if (!canManage(actor)) return [];
    const rows = await this.information.find({
      where: { status: 'CHECK' },
      order: { sentAt: 'ASC' },
    });
    const users = await this.directory.usersById(rows.map((r) => r.userId));

    return rows.flatMap((r) => {
      const user = users.get(r.userId);
      return user?.status === 'ACTIVE' &&
        user.id !== actor.id &&
        canEditMember(actor, subjectOf(user)) &&
        r.sentAt
        ? [{ user, sentAt: r.sentAt, submissions: r.submissions }]
        : [];
    });
  }

  private async change(
    actor: Actor,
    userId: string,
    from: 'CHECK',
    set: Parameters<Repository<EmployeeInformationEntity>['update']>[1],
    action: AuditAction,
  ): Promise<void> {
    await this.readable(actor, userId);
    if (actor.id === userId) throw new ForbiddenException(FORBIDDEN); // nobody checks their own
    await this.dataSource.transaction(async (manager: EntityManager) => {
      const done = await manager
        .getRepository(EmployeeInformationEntity)
        .update({ userId, status: from }, set);
      if (done.affected !== 1) throw this.moved();
      await this.audit.record(
        { actorUserId: actor.id, action, entityType: 'user', entityId: userId },
        manager,
      );
    });
  }

  private moved(): ConflictException {
    return new ConflictException({
      code: 'INFORMATION_CHANGED',
      message: 'This information has changed. Refresh and try again.',
    });
  }

  private async readable(actor: Actor, userId: string, former = false): Promise<UserEntity> {
    if (!canManage(actor)) throw new ForbiddenException(FORBIDDEN);
    const user = former
      ? await this.directory.findForRecords(actor, userId)
      : await this.directory.findActive(userId);
    if (!user) throw new NotFoundException(NOT_FOUND);
    if (!canEditMember(actor, subjectOf(user))) throw new ForbiddenException(FORBIDDEN);

    return user;
  }

  private async wire(user: UserEntity): Promise<MyInformation> {
    const row = await this.information.findOneBy({ userId: user.id });
    const state = (await this.states([user.id])).get(user.id)!;

    return {
      ...state,
      phone: user.phone,
      fields: row?.filledAt
        ? {
            phone: user.phone ?? '',
            bloodGroup: row.bloodGroup ?? '',
            birthDate: row.birthDate ?? '',
            address: row.address ?? '',
            emergencyPhone: row.emergencyPhone ?? '',
            relation: row.relation ?? '',
          }
        : null,
    };
  }
}
