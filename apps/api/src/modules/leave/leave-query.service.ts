import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  above,
  type Actor,
  addDays,
  balance,
  canDecideLeave,
  canManage,
  canOpenLeaveRequest,
  canSeeLeaveQueue,
  canViewPersonRecords,
  isLeadOf,
  isPendingStatus,
  leaveScore,
  queueStatusOptions,
  yearOf,
} from '@repo/domain';
import type {
  EmploymentType,
  IsoDate,
  LeaveOverview,
  LeaveQueueResponse,
  LeaveRequestItem,
  LeaveRuleChange,
  TeamCalendarEntry,
} from '@repo/types';
import { DataSource, MoreThanOrEqual } from 'typeorm';

import { FORBIDDEN, NOT_FOUND } from '../../common/actor';
import {
  type LeaveRequestEntity,
  LeaveRuleVersionEntity,
  type UserEntity,
} from '../../database/entities';
import { ApprovedLeaveReader, type ApprovedLeave } from '../core/approved-leave.reader';
import { personRef, subjectOf } from '../core/directory.service';
import { RulesService } from './rules.service';
import { actorOfUser, ViewsService } from './views.service';
import { isActiveUser, type World, WorldService } from './world.service';

const DAY_MS = 864e5;

/** Active staff on `today` (§1.1). */
const staffOn = (world: World, today: IsoDate): UserEntity[] =>
  [...world.users.values()].filter((u) => isActiveUser(u) && u.joinedOn <= today);

/** On approved full-day leave today (`presence(...).leave`, charts.js:37). */
const onLeaveToday = (world: World, ids: Set<string>): number =>
  new Set(
    [...world.entities.values()]
      .filter(
        (e) =>
          ids.has(e.userId) &&
          e.status === 'APPROVED' &&
          !e.half &&
          e.startDate <= world.today &&
          e.endDate >= world.today,
      )
      .map((e) => e.userId),
  ).size;

/** Sunday-first 6-week grid of a month (charts.js:63). */
export function monthGrid(month: string): { from: IsoDate; to: IsoDate } {
  const start = `${month}-01`;
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const dow = (d: IsoDate): number => new Date(`${d}T00:00:00Z`).getUTCDay();

  return { from: addDays(start, -dow(start)), to: addDays(end, 6 - dow(end)) };
}

/**
 * Leave reads: the queue, a person's overview, the team calendar and the cross-module read
 * services of SPEC §5.2 (exported for notifications and the dashboard).
 */
@Injectable()
export class LeaveQueryService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly worlds: WorldService,
    private readonly views: ViewsService,
    private readonly rules: RulesService,
    private readonly approved: ApprovedLeaveReader,
  ) {}

  /** `GET /leave/queue` (leave.js:84-92). */
  async queue(actor: Actor): Promise<LeaveQueueResponse> {
    if (!canSeeLeaveQueue(actor)) throw new ForbiddenException(FORBIDDEN);
    const world = await this.worlds.load();
    const leadOnly = !canManage(actor);
    const staff = staffOn(world, world.today);
    // A lead's team includes people who have not joined yet (`myTeam`, data.js:53).
    const people = leadOnly
      ? [...world.users.values()].filter((u) => isActiveUser(u) && isLeadOf(actor, subjectOf(u)))
      : staff;
    const ids = new Set(people.map((u) => u.id));
    // Withdrawn requests stay listed (ranked last) so approvers see the change of status.
    const all = [...world.entities.values()].filter((e) =>
      leadOnly ? ids.has(e.userId) : isActiveUser(world.users.get(e.userId)!),
    );
    const items = (await this.views.items(world, actor, all)).sort(
      (a, b) => a.rank - b.rank || (b.appliedOn ?? '').localeCompare(a.appliedOn ?? ''),
    );
    const count = (f: (i: LeaveRequestItem) => boolean): number => items.filter(f).length;

    return {
      items,
      pills: leadOnly
        ? [
            { label: 'Team members', value: people.length },
            { label: 'On leave today', value: onLeaveToday(world, ids) },
            {
              label: 'Waiting for you',
              value: count((i) => i.status === 'PENDING_MANAGER' && i.canDecide),
            },
            { label: 'Waiting for HR', value: count((i) => i.status === 'PENDING_FINAL') },
          ]
        : [
            { label: 'Total employees', value: staff.length },
            { label: 'On leave today', value: onLeaveToday(world, ids) },
            {
              label: 'Waiting for line manager',
              value: count((i) => i.status === 'PENDING_MANAGER'),
            },
            {
              label: 'Waiting for you',
              value: count((i) => i.status === 'PENDING_FINAL' && i.canDecide),
            },
          ],
      statusOptions: queueStatusOptions(leadOnly),
    };
  }

  /** `GET /leave/requests/:id`. */
  async detail(actor: Actor, id: string) {
    const world = await this.worlds.load();
    const e = world.entities.get(id);
    const user = e && world.users.get(e.userId);
    if (!e || !user || !canOpenLeaveRequest(actor, subjectOf(user))) {
      throw new NotFoundException(NOT_FOUND);
    }
    return this.views.detail(world, actor, e);
  }

  /** `GET /leave/overview/:userId` (leave.js:21-26). */
  async overview(actor: Actor, userId: string): Promise<LeaveOverview> {
    const world = await this.worlds.load();
    const user = world.users.get(userId);
    if (!user || !isActiveUser(user)) throw new NotFoundException(NOT_FOUND);
    if (!canViewPersonRecords(actor, subjectOf(user))) throw new ForbiddenException(FORBIDDEN);
    const year = yearOf(world.today);
    const b = balance(world, userId, year);

    return {
      person: personRef(user),
      year,
      kind: b.kind,
      balances: b.rows,
      score: leaveScore(world, userId, year),
      waiting: [...world.entities.values()].filter(
        (e) => e.userId === userId && isPendingStatus(e.status),
      ).length,
    };
  }

  /** `GET /leave/team-calendar` (charts.js:71-72). */
  async teamCalendar(actor: Actor, month?: string, focus?: string): Promise<TeamCalendarEntry[]> {
    const world = await this.worlds.load();
    let list: LeaveRequestEntity[];
    let m = month;

    if (focus) {
      const e = world.entities.get(focus);
      const user = e && world.users.get(e.userId);
      // Colleagues' leave types and statuses: never for someone who only applied (home.js:4).
      if (!e || !user || !canOpenLeaveRequest(actor, subjectOf(user))) {
        throw new NotFoundException(NOT_FOUND);
      }
      m ??= e.startDate.slice(0, 7);
      list = [...world.entities.values()].filter((q) => {
        const u = world.users.get(q.userId)!;
        return (
          q.id === focus ||
          (isActiveUser(u) &&
            u.departmentId === user.departmentId &&
            q.status !== 'REJECTED' &&
            q.status !== 'WITHDRAWN')
        );
      });
    } else {
      if (!canSeeLeaveQueue(actor)) throw new ForbiddenException(FORBIDDEN);
      const leadOnly = !canManage(actor);
      list = [...world.entities.values()].filter((q) => {
        const u = world.users.get(q.userId)!;
        return (
          isActiveUser(u) &&
          (!leadOnly || isLeadOf(actor, subjectOf(u))) &&
          q.status !== 'REJECTED' &&
          q.status !== 'WITHDRAWN'
        );
      });
    }
    const grid = monthGrid(m ?? world.today.slice(0, 7));

    return list
      .filter((q) => q.startDate <= grid.to && q.endDate >= grid.from)
      .sort((a, b) => a.startDate.localeCompare(b.startDate))
      .map((q) => ({
        id: q.id,
        person: personRef(world.users.get(q.userId)!),
        type: q.leaveType,
        status: q.status,
        from: q.startDate,
        to: q.endDate,
        half: q.half,
      }));
  }

  // ---- SPEC §5.2 read services -------------------------------------------------------------

  /** Pending requests of active staff the actor can decide. */
  async decidableBy(actor: Actor): Promise<LeaveRequestItem[]> {
    return this.pick(
      actor,
      (world, e, u) => isActiveUser(u) && canDecideLeave(actor, e, subjectOf(u)),
    );
  }

  /** Rejected requests with a review requested, for someone above the requester. */
  async reviewRequestsFor(actor: Actor): Promise<LeaveRequestItem[]> {
    return this.pick(
      actor,
      (world, e, u) =>
        isActiveUser(u) &&
        e.status === 'REJECTED' &&
        e.reviewState === 'REQUESTED' &&
        above(actor, subjectOf(u)),
    );
  }

  /** Auto-approved sick leave still running, of people below the actor or in their team. */
  async autoSickVisibleTo(actor: Actor, today: IsoDate): Promise<LeaveRequestItem[]> {
    return this.pick(
      actor,
      (world, e, u) =>
        isActiveUser(u) &&
        e.autoApproved &&
        e.endDate >= today &&
        e.userId !== actor.id &&
        (above(actor, subjectOf(u)) || isLeadOf(actor, subjectOf(u))),
    );
  }

  /** The person's non-withdrawn requests updated in the last `sinceDays` days. */
  async myRecentRequests(userId: string, sinceDays: number): Promise<LeaveRequestItem[]> {
    const since = new Date(Date.now() - sinceDays * DAY_MS);
    const world = await this.worlds.load();
    const user = world.users.get(userId);
    if (!user) return [];
    const list = [...world.entities.values()]
      .filter((e) => e.userId === userId && e.status !== 'WITHDRAWN' && e.updatedAt >= since)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

    return this.views.items(world, actorOfUser(user), list);
  }

  /** Rule versions saved in the last `sinceDays` days with their change lines. */
  async recentRuleChanges(sinceDays: number): Promise<
    {
      version: number;
      on: IsoDate;
      lines: LeaveRuleChange[];
      employmentTypes: (EmploymentType | null)[];
    }[]
  > {
    const manager = this.dataSource.manager;
    const versions = await manager.getRepository(LeaveRuleVersionEntity).find({
      where: { createdAt: MoreThanOrEqual(new Date(Date.now() - sinceDays * DAY_MS)) },
      order: { version: 'DESC' },
    });
    if (!versions.length) return [];
    const log = await this.rules.changeLog(
      manager,
      versions.map((v) => v.id),
    );

    // The seeded version 1 has no change lines and is not news.
    return versions.flatMap((v) => {
      const mine = log.filter((x) => x.versionId === v.id);
      const first = mine[0];
      return first
        ? [
            {
              version: v.version,
              on: first.change.date,
              lines: mine.map((x) => x.change),
              employmentTypes: [...new Set(mine.map((x) => x.employmentType))],
            },
          ]
        : [];
    });
  }

  approvedLeaveBetween(from: IsoDate, to: IsoDate): Promise<ApprovedLeave[]> {
    return this.approved.approvedLeaveBetween(from, to);
  }

  /** Nav count `team` (app.js:31, SPEC §7.14). */
  async teamNavCount(actor: Actor): Promise<number> {
    if (!canSeeLeaveQueue(actor)) return 0;
    const [decide, review] = await Promise.all([
      this.decidableBy(actor),
      canManage(actor) ? this.reviewRequestsFor(actor) : Promise.resolve([]),
    ]);
    return decide.length + review.length;
  }

  private async pick(
    actor: Actor,
    f: (world: World, e: LeaveRequestEntity, u: UserEntity) => boolean,
  ): Promise<LeaveRequestItem[]> {
    const world = await this.worlds.load();
    const list = [...world.entities.values()].filter((e) => {
      const u = world.users.get(e.userId);
      return !!u && f(world, e, u);
    });

    return this.views.items(world, actor, list);
  }
}
