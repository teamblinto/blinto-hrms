import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  type Actor,
  adjustmentPair,
  balance,
  canAdjustLeave,
  canHave,
  canManage,
  categorySummary,
  dayLabel,
  daysFor,
  extraDays,
  finalBy,
  fmt,
  leaveDays,
  type LeavePerson,
  plannedAdjustment,
  typeName,
  yearlyTypes,
  yearOf,
} from '@repo/domain';
import type {
  AdjustBalanceRequest,
  BalanceChange,
  EventBalance,
  IsoDate,
  LeaveBalancesResponse,
  LeaveType,
  OwnDays,
  PersonBalance,
} from '@repo/types';
import { DataSource, type EntityManager } from 'typeorm';

import { FORBIDDEN, NOT_FOUND } from '../../common/actor';
import { lockPerson } from '../../common/locks';
import { businessDate } from '../../common/time/business-date';
import { LeaveBalanceAdjustmentEntity, type UserEntity } from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { fullNameOf, personRef, subjectOf } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { invalid, REQUIRED } from './leave-tx';
import { isActiveUser, type World, WorldService } from './world.service';

const halfSteps = (n: number): boolean => n >= 0 && n <= 365 && n % 0.5 === 0;

/** Categories given each time that a person can use, with the days taken this year. */
export const eventBalances = (world: World, p: LeavePerson): EventBalance[] =>
  world.categories
    .filter((c) => c.per === 'EVENT' && canHave(world, p, c))
    .map((c) => ({
      type: c.code,
      name: c.name,
      days: daysFor(world, p, c.code),
      used: world.requests
        .filter(
          (r) =>
            r.userId === p.id &&
            r.type === c.code &&
            r.status === 'APPROVED' &&
            yearOf(r.from) === yearOf(world.today),
        )
        .reduce((n, r) => n + leaveDays(world, r), 0),
    }));

/** All balances, one person's balance, and HR's changes to it (entitle.js). */
@Injectable()
export class BalancesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly worlds: WorldService,
    private readonly settings: OrganizationSettingsService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: Actor): Promise<LeaveBalancesResponse> {
    if (!canManage(actor)) throw new ForbiddenException(FORBIDDEN);
    const world = await this.worlds.load();
    const year = yearOf(world.today);
    const staff = [...world.users.values()]
      .filter((u) => isActiveUser(u) && u.role !== 'OWNER' && u.joinedOn <= world.today)
      .sort((a, b) => fullNameOf(a).localeCompare(fullNameOf(b)));

    return {
      year,
      categories: world.categories.filter((c) => c.active),
      people: staff.map((u) => ({
        person: personRef(u),
        balances: balance(world, u.id, year).rows,
        events: eventBalances(world, world.people.get(u.id)!),
        canAdjust: canAdjustLeave(actor, subjectOf(u)),
      })),
      changes: await this.changes(world, actor),
    };
  }

  async person(actor: Actor, userId: string): Promise<PersonBalance> {
    if (!canManage(actor)) throw new ForbiddenException(FORBIDDEN);
    const world = await this.worlds.load();
    const user = world.users.get(userId);
    if (!user || !isActiveUser(user) || user.role === 'OWNER')
      throw new NotFoundException(NOT_FOUND);
    const p = world.people.get(userId)!;
    const year = yearOf(world.today);
    const canAdjust = canAdjustLeave(actor, subjectOf(user));
    const own = (type: LeaveType): OwnDays => {
      const planned = plannedAdjustment(world, p, type);
      return {
        own: extraDays(world, p, type, world.today),
        nextYear: daysFor(world, p, type, `${String(year + 1)}-01-01`),
        next: planned
          ? { days: adjustmentPair(world, planned)[1], startsOn: planned.startsOn }
          : null,
      };
    };
    const balances = balance(world, userId, year).rows;
    const events = eventBalances(world, p);

    return {
      person: personRef(user),
      year,
      balances: balances.map((b) => ({ ...b, ...own(b.type) })),
      events: events.map((e) => ({
        ...e,
        ...own(e.type),
        addedByHr: p.categories.includes(e.type),
      })),
      changes: await this.changes(world, actor, userId),
      canAdjust,
      note: canAdjust
        ? null
        : userId === actor.id
          ? `You can't change your own balance. ${finalBy(user)} can change it.`
          : `${finalBy(user)} can change this balance.`,
      usable: [...balances, ...events].map((x) => x.name),
      choices: world.categories
        .filter((c) => c.active && (p.categories.includes(c.code) || !canHave(world, p, c)))
        .map((c) => ({
          type: c.code,
          name: c.name,
          summary: categorySummary(c),
          added: p.categories.includes(c.code),
        })),
    };
  }

  /** Sets one person's allocated days, now or from a date (`submitAdjust`). */
  async adjust(actor: Actor, userId: string, input: AdjustBalanceRequest): Promise<PersonBalance> {
    await this.dataSource.transaction(async (manager) => {
      await lockPerson(manager, userId);
      const world = await this.worlds.load(manager);
      const user = world.users.get(userId);
      const p = world.people.get(userId);
      if (!user || !p || !isActiveUser(user) || user.role === 'OWNER')
        throw new NotFoundException(NOT_FOUND);
      if (!canAdjustLeave(actor, subjectOf(user))) throw new ForbiddenException(FORBIDDEN);
      const { type, total } = input;
      const from = input.startsOn ?? world.today;
      const yearly = p.employmentType === 'FULL_TIME' ? yearlyTypes(world, p) : ['CASUAL'];
      const allowed = [...yearly, ...eventBalances(world, p).map((e) => e.type)];
      if (!allowed.includes(type)) throw invalid({ type: REQUIRED });
      if (input.startsOn !== null && input.startsOn <= world.today)
        throw invalid({ startsOn: 'Choose a date after today.' });
      if (!halfSteps(total)) throw invalid({ total: 'Enter 0 to 365, in half day steps.' });
      const reason = input.reason.trim();
      if (!reason) throw invalid({ reason: REQUIRED });
      const planned = plannedAdjustment(world, p, type);
      if (from > world.today && planned) {
        throw invalid({
          type: `A change already starts on ${fmt(planned.startsOn)}. Remove it first.`,
        });
      }
      // The page shows this year's total, which for 2026 may be the figure from before V2.
      const row = balance(world, userId, yearOf(from)).rows.find((b) => b.type === type);
      const carried = row?.carried ?? 0;
      const before = row ? row.total - carried : daysFor(world, p, type, from);
      if (total === before) throw invalid({ total: 'Enter a different number of days.' });
      if (row && yearOf(from) === yearOf(world.today) && total + carried < row.used + row.booked) {
        const taken = row.used + row.booked;
        throw invalid({
          total: `${dayLabel(taken)} are already used or booked. Enter ${String(Math.max(0, taken - carried))} or more.`,
        });
      }
      const saved = await manager.getRepository(LeaveBalanceAdjustmentEntity).save({
        userId,
        categoryCode: type,
        beforeDays: before,
        afterDays: total,
        startsOn: from,
        employmentType: p.employmentType,
        reason,
        changedById: actor.id,
      });
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'LEAVE_BALANCE_ADJUSTED',
          entityType: 'leave_balance_adjustment',
          entityId: saved.id,
          oldValues: { userId, type, days: before },
          newValues: { userId, type, days: total, startsOn: from },
        },
        manager,
      );
    });
    return this.person(actor, userId);
  }

  /** Removes a change that has not started; it stays listed as removed. */
  async remove(actor: Actor, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(LeaveBalanceAdjustmentEntity);
      const row = await repo.findOneBy({ id });
      const world = await this.worlds.load(manager);
      const user = row && world.users.get(row.userId);
      if (!row || !user) throw new NotFoundException(NOT_FOUND);
      if (!canAdjustLeave(actor, subjectOf(user))) throw new ForbiddenException(FORBIDDEN);
      if (row.removedAt) return;
      if (row.startsOn <= world.today) {
        throw invalid({ id: 'This change has already started. Adjust the balance again instead.' });
      }
      await repo.update({ id }, { removedAt: new Date(), removedById: actor.id });
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'LEAVE_BALANCE_CHANGE_REMOVED',
          entityType: 'leave_balance_adjustment',
          entityId: id,
          oldValues: { type: row.categoryCode, days: row.afterDays, startsOn: row.startsOn },
        },
        manager,
      );
    });
  }

  /** HR's changes, newest first; everyone's, or one person's. */
  async changes(world: World, actor: Actor, userId?: string): Promise<BalanceChange[]> {
    const rows = await this.rows(this.dataSource.manager, userId);
    const tz = await this.settings.timezone();

    return rows.flatMap((row) => {
      const user = world.users.get(row.userId);
      if (!user) return [];
      const by = row.changedById ? world.users.get(row.changedById) : undefined;
      return [this.toChange(world, actor, row, user, by, businessDate(tz, row.changedAt))];
    });
  }

  private rows(manager: EntityManager, userId?: string): Promise<LeaveBalanceAdjustmentEntity[]> {
    return manager.getRepository(LeaveBalanceAdjustmentEntity).find({
      where: userId ? { userId } : {},
      order: { changedAt: 'DESC' },
    });
  }

  private toChange(
    world: World,
    actor: Actor,
    row: LeaveBalanceAdjustmentEntity,
    user: UserEntity,
    by: UserEntity | undefined,
    changedOn: IsoDate,
  ): BalanceChange {
    const adjustment = world.adjustments.find((x) => x.id === row.id);
    const [before, after] = adjustment
      ? adjustmentPair(world, adjustment)
      : [row.beforeDays, row.afterDays];
    const state = row.removedAt
      ? 'REMOVED'
      : row.startsOn > world.today
        ? 'SCHEDULED'
        : 'IN_EFFECT';

    return {
      id: row.id,
      person: personRef(user),
      type: row.categoryCode,
      name: typeName(world, row.categoryCode),
      before,
      after,
      startsOn: row.startsOn,
      reason: row.reason,
      changedByName: by ? fullNameOf(by) : 'System',
      changedOn,
      state,
      canRemove: state === 'SCHEDULED' && canAdjustLeave(actor, subjectOf(user)),
    };
  }
}
