import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { type Actor, addDays, canManage, isOff, linksIn, matchJob } from '@repo/domain';
import type {
  HrProgress,
  InformationState,
  IsoDate,
  MyOnboarding,
  OnboardingBoard,
  OnboardingOverview,
  OnboardingTask,
  PersonOnboarding,
  SavePersonTaskRequest,
  TeamInfo,
} from '@repo/types';
import { DataSource, type EntityManager, In } from 'typeorm';

import { FORBIDDEN, NOT_FOUND } from '../../common/actor';
import { businessDate } from '../../common/time/business-date';
import {
  DepartmentEntity,
  EmployeeInformationEntity,
  HrChecklistEntity,
  OnboardingHrItemEntity,
  OnboardingRecordEntity,
  OnboardingTaskEntity,
  OnboardingTaskTypeEntity,
  UserEntity,
} from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { DirectoryService, fullNameOf, personRef } from '../core/directory.service';
import { HolidaysService } from '../core/holidays.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { FirstDayService } from './first-day.service';
import { InformationService } from './information.service';
import { type ChecklistChoice, putHr, startChecklist } from './start';

const RECENT_COMPLETED_DAYS = 90;

/** Onboarding messages for the Inbox (topbar.js). */
export interface OnboardingInbox {
  toCheck: { id: string; name: string; n: number; on: IsoDate; hasBoard: boolean }[];
  mine: InformationState & { n: number };
  completed: { id: string; name: string; on: IsoDate }[];
  open: { count: number; first: string; on: IsoDate; key: string } | null;
  followUps: { id: string; n: number; title: string; dueOn: IsoDate; on: IsoDate }[];
  overdue: { id: string; title: string; dueOn: IsoDate }[];
}

interface Loaded {
  record: OnboardingRecordEntity;
  user: UserEntity;
  board: OnboardingBoard;
  hr: HrProgress;
  hrDoneToday: boolean;
}

/** Checklists of new employees and HR's own part (onboarding.js, sop.js, hrlist.js). */
@Injectable()
export class OnboardingService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly directory: DirectoryService,
    private readonly holidays: HolidaysService,
    private readonly settings: OrganizationSettingsService,
    private readonly information: InformationService,
    private readonly firstDay: FirstDayService,
    private readonly audit: AuditService,
  ) {}

  /** Gives a new member their copies (`startOnboarding`); a null choice = match the job. */
  async start(
    manager: EntityManager,
    user: UserEntity,
    choice: ChecklistChoice,
    byId: string,
  ): Promise<void> {
    await startChecklist(manager, user, choice, byId, (d) => this.nextWork(d));
  }

  async mine(actor: Actor): Promise<MyOnboarding> {
    const user = (await this.directory.usersById([actor.id])).get(actor.id);
    if (!user) throw new NotFoundException(NOT_FOUND);
    const [x] = await this.load([user.id]);

    return { board: x?.board ?? null, team: await this.team(user) };
  }

  /** "I have read this" or "Mark done" on my own item. */
  async finishMine(actor: Actor, taskId: string): Promise<MyOnboarding> {
    await this.dataSource.transaction(async (manager) => {
      const tasks = manager.getRepository(OnboardingTaskEntity);
      if (!(await tasks.existsBy({ id: taskId, userId: actor.id })))
        throw new NotFoundException(NOT_FOUND);
      await tasks
        .createQueryBuilder()
        .update()
        .set({ doneAt: new Date(), doneById: actor.id })
        .where('id = :taskId AND done_at IS NULL', { taskId })
        .execute();
      await this.firstDay.refresh(manager, actor.id);
    });

    return this.mine(actor);
  }

  /** What HR has to check, and HR's own checklists that are still open (`progressTab`). */
  async overview(actor: Actor): Promise<OnboardingOverview> {
    this.mustManage(actor);
    const tz = await this.settings.timezone();
    const [waiting, all, checklists] = await Promise.all([
      this.information.toCheck(actor),
      this.load(null),
      this.checklists(),
    ]);
    const boards = new Map(all.map((x) => [x.user.id, x.board]));

    return {
      toCheck: waiting.map((w) => {
        const b = boards.get(w.user.id);
        return {
          person: personRef(w.user),
          sentOn: businessDate(tz, w.sentAt),
          done: b?.done ?? null,
          total: b?.total ?? null,
        };
      }),
      hr: all
        .filter((x) => x.hr.items.length && (this.hrLeft(x.hr) || x.hrDoneToday))
        .sort(
          (a, b) =>
            Number(!this.hrLeft(a.hr)) - Number(!this.hrLeft(b.hr)) ||
            b.record.startsOn.localeCompare(a.record.startsOn),
        )
        .map((x) => x.hr),
      checklists,
    };
  }

  async person(actor: Actor, userId: string): Promise<PersonOnboarding> {
    this.mustManage(actor);
    const [x] = await this.load([userId]);
    if (!x) throw new NotFoundException(NOT_FOUND);
    const gate = await this.firstDay.gate(x.user);
    const steps = x.board.tasks.filter((t) => !t.free);

    return {
      board: x.board,
      hr: x.hr,
      waiting:
        gate === 'READING'
          ? {
              left: steps.filter((t) => t.state !== 'DONE').length,
              onlyRead: steps.every((t) => t.kind === 'READ'),
              empty: !x.board.tasks.length,
            }
          : null,
      team: await this.team(x.user),
      checklists: await this.checklists(),
    };
  }

  async addTask(
    actor: Actor,
    userId: string,
    input: SavePersonTaskRequest,
  ): Promise<PersonOnboarding> {
    this.mustManage(actor);
    await this.dataSource.transaction(async (manager) => {
      if (!(await manager.getRepository(OnboardingRecordEntity).existsBy({ userId })))
        throw new NotFoundException(NOT_FOUND);
      const type = await this.typeFor(manager, input);
      const tasks = manager.getRepository(OnboardingTaskEntity);
      const now = await tasks.find({ where: { userId }, order: { position: 'ASC' } });
      const row = await tasks.save(
        tasks.create({ ...input, userId, typeId: type.id, position: 0, givenById: actor.id }),
      );
      const types = await this.kinds(manager);
      // A document goes after the last document, so the reading order stays together.
      const at =
        type.kind === 'READ' ? now.map((t) => types.get(t.typeId)).lastIndexOf('READ') + 1 : -1;
      const order = at < 0 ? [...now, row] : [...now.slice(0, at), row, ...now.slice(at)];
      for (const [i, t] of order.entries())
        if (t.position !== i + 1) await tasks.update({ id: t.id }, { position: i + 1 });
      await this.log(manager, actor, 'ONBOARDING_TASK_ADDED', userId, { title: input.title });
    });

    return this.person(actor, userId);
  }

  async editTask(
    actor: Actor,
    taskId: string,
    input: SavePersonTaskRequest,
  ): Promise<PersonOnboarding> {
    const task = await this.task(actor, taskId);
    if (task.doneAt) throw this.moved();
    await this.dataSource.transaction(async (manager) => {
      const type = await this.typeFor(manager, input, task.builtin !== null);
      await manager.getRepository(OnboardingTaskEntity).update(
        { id: taskId },
        {
          title: input.title,
          note: input.note,
          dueOn: input.dueOn,
          typeId: type.id,
          // Only the item that never held up the HRMS stays free; a document always counts.
          free: type.kind === 'READ' ? false : task.free,
        },
      );
      await this.log(manager, actor, 'ONBOARDING_TASK_UPDATED', task.userId, {
        title: input.title,
      });
    });

    return this.person(actor, task.userId);
  }

  async removeTask(actor: Actor, taskId: string): Promise<PersonOnboarding> {
    const task = await this.task(actor, taskId);
    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(OnboardingTaskEntity).delete({ id: taskId });
      await this.log(manager, actor, 'ONBOARDING_TASK_REMOVED', task.userId, { title: task.title });
      await this.firstDay.refresh(manager, task.userId);
    });

    return this.person(actor, task.userId);
  }

  /** HR marks an item done for someone, or opens it again. */
  async setDone(actor: Actor, taskId: string, done: boolean): Promise<PersonOnboarding> {
    const task = await this.task(actor, taskId);
    await this.dataSource.transaction(async (manager) => {
      await manager
        .getRepository(OnboardingTaskEntity)
        .update(
          { id: taskId },
          done
            ? { doneAt: task.doneAt ?? new Date(), doneById: task.doneById ?? actor.id }
            : { doneAt: null, doneById: null },
        );
      await this.log(
        manager,
        actor,
        done ? 'ONBOARDING_TASK_DONE' : 'ONBOARDING_TASK_REOPENED',
        task.userId,
        { title: task.title },
      );
      await this.firstDay.refresh(manager, task.userId);
    });

    return this.person(actor, task.userId);
  }

  async followUp(actor: Actor, taskId: string): Promise<PersonOnboarding> {
    const task = await this.task(actor, taskId);
    if (task.doneAt) throw this.moved();
    await this.dataSource.manager.getRepository(OnboardingTaskEntity).update(
      { id: taskId },
      {
        followUps: () => 'follow_ups + 1',
        followedUpAt: new Date(),
        followedUpById: actor.id,
      },
    );

    return this.person(actor, task.userId);
  }

  async tickHr(actor: Actor, itemId: string, done: boolean): Promise<HrProgress> {
    this.mustManage(actor);
    const repo = this.dataSource.manager.getRepository(OnboardingHrItemEntity);
    const item = await repo.findOneBy({ id: itemId });
    if (!item) throw new NotFoundException(NOT_FOUND);
    if (done !== (item.doneAt !== null))
      await repo.update(
        { id: itemId },
        done ? { doneAt: new Date(), doneById: actor.id } : { doneAt: null, doneById: null },
      );
    const [x] = await this.load([item.userId]);
    if (!x) throw new NotFoundException(NOT_FOUND);

    return x.hr;
  }

  /** Puts one person on another HR checklist by hand. */
  async pickChecklist(
    actor: Actor,
    userId: string,
    checklistId: string,
  ): Promise<PersonOnboarding> {
    this.mustManage(actor);
    await this.dataSource.transaction(async (manager) => {
      const record = await manager.getRepository(OnboardingRecordEntity).findOneBy({ userId });
      const list = await manager.getRepository(HrChecklistEntity).findOneBy({ id: checklistId });
      if (!record || !list) throw new NotFoundException(NOT_FOUND);
      if (record.hrChecklistId === checklistId) return;
      await manager
        .getRepository(OnboardingRecordEntity)
        .update({ userId }, { hrPicked: true, hrChecklistId: checklistId });
      await putHr(manager, userId, checklistId);
      await this.log(manager, actor, 'ONBOARDING_HR_LIST_CHANGED', userId, { list: list.name });
    });

    return this.person(actor, userId);
  }

  /** After a change to HR's lists, checklists still in progress follow it (`hrSync`). */
  async syncHr(manager: EntityManager, going: readonly string[]): Promise<void> {
    const lists = await manager
      .getRepository(HrChecklistEntity)
      .find({ order: { createdAt: 'ASC' } });
    const records = going.length
      ? await manager.getRepository(OnboardingRecordEntity).findBy({ userId: In([...going]) })
      : [];
    for (const r of records) {
      const user = await manager.getRepository(UserEntity).findOneByOrFail({ id: r.userId });
      const own = r.hrPicked ? lists.find((l) => l.id === r.hrChecklistId) : undefined;
      const list = own ?? matchJob(lists, user);
      if (!list) continue;
      await manager
        .getRepository(OnboardingRecordEntity)
        .update({ userId: r.userId }, { hrChecklistId: list.id, hrPicked: own !== undefined });
      await putHr(manager, r.userId, list.id);
    }
  }

  /** People whose HR checklist still has something left. */
  async hrGoing(manager: EntityManager): Promise<string[]> {
    const rows = await manager.query<{ user_id: string }[]>(
      `SELECT DISTINCT i.user_id FROM onboarding_hr_items i
         JOIN users u ON u.id = i.user_id AND u.status = 'ACTIVE'
        WHERE i.done_at IS NULL`,
    );

    return rows.map((r) => r.user_id);
  }

  async navCount(actor: Actor): Promise<number> {
    if (!canManage(actor)) return 0;
    const [waiting, going] = await Promise.all([
      this.information.toCheck(actor),
      this.hrGoing(this.dataSource.manager),
    ]);

    return waiting.length + going.length;
  }

  async inbox(actor: Actor): Promise<OnboardingInbox> {
    const manager = this.dataSource.manager;
    const tz = await this.settings.timezone();
    const today = await this.settings.today();
    const [waiting, states, info] = await Promise.all([
      this.information.toCheck(actor),
      this.information.states([actor.id]),
      manager.getRepository(EmployeeInformationEntity).findOneBy({ userId: actor.id }),
    ]);
    const boards = await this.load(canManage(actor) ? null : [actor.id]);
    const mine = boards.find((x) => x.user.id === actor.id)?.board;
    const raw = mine
      ? await manager.getRepository(OnboardingTaskEntity).findBy({ userId: actor.id })
      : [];
    const followUps = new Map(raw.map((t) => [t.id, t.followUps]));
    const open = (mine?.tasks ?? []).filter((t) => t.state !== 'DONE');
    const lastGiven = open
      .map((t) => t.givenOn)
      .sort()
      .at(-1);

    return {
      toCheck: waiting.map((w) => ({
        id: w.user.id,
        name: fullNameOf(w.user),
        n: w.submissions,
        on: businessDate(tz, w.sentAt),
        hasBoard: boards.some((b) => b.user.id === w.user.id),
      })),
      mine: { ...states.get(actor.id)!, n: info?.submissions ?? 0 },
      completed: canManage(actor)
        ? boards.flatMap(({ user, board }) =>
            user.id !== actor.id &&
            board.completedOn &&
            board.completedOn > addDays(today, -RECENT_COMPLETED_DAYS)
              ? [{ id: user.id, name: fullNameOf(user), on: board.completedOn }]
              : [],
          )
        : [],
      open:
        open[0] && lastGiven
          ? {
              count: open.length,
              first: open[0].title,
              on: lastGiven,
              key: `${String(open.length)}:${open.at(-1)?.id ?? ''}`,
            }
          : null,
      followUps: open.flatMap((t) =>
        t.followedUpOn
          ? [
              {
                id: t.id,
                n: followUps.get(t.id) ?? 1,
                title: t.title,
                dueOn: t.dueOn,
                on: t.followedUpOn,
              },
            ]
          : [],
      ),
      overdue: open
        .filter((t) => t.state === 'OVERDUE' && !t.free && !t.followedUpOn)
        .map((t) => ({ id: t.id, title: t.title, dueOn: t.dueOn })),
    };
  }

  // ---------- internals ----------

  private mustManage(actor: Actor): void {
    if (!canManage(actor)) throw new ForbiddenException(FORBIDDEN);
  }

  private moved(): ConflictException {
    return new ConflictException({
      code: 'ONBOARDING_CHANGED',
      message: 'This task has changed. Refresh and try again.',
    });
  }

  private hrLeft(hr: HrProgress): number {
    return hr.items.filter((x) => !x.doneOn).length;
  }

  private async task(actor: Actor, id: string): Promise<OnboardingTaskEntity> {
    this.mustManage(actor);
    const task = await this.dataSource.manager
      .getRepository(OnboardingTaskEntity)
      .findOneBy({ id });
    if (!task) throw new NotFoundException(NOT_FOUND);

    return task;
  }

  private async kinds(manager: EntityManager): Promise<Map<string, 'TODO' | 'READ'>> {
    const rows = await manager.getRepository(OnboardingTaskTypeEntity).find();

    return new Map(rows.map((t) => [t.id, t.kind]));
  }

  /** A document needs a link to read, unless the HRMS writes its text. */
  async typeFor(
    manager: EntityManager,
    input: { typeId: string; note: string | null },
    hasText = false,
  ): Promise<OnboardingTaskTypeEntity> {
    const type = await manager
      .getRepository(OnboardingTaskTypeEntity)
      .findOneBy({ id: input.typeId });
    const refuse = (field: string, message: string) =>
      new BadRequestException({
        code: 'VALIDATION_FAILED',
        message,
        details: { [field]: [message] },
      });
    if (!type) throw refuse('typeId', 'This field is required.');
    if (type.kind === 'READ' && !hasText && !linksIn(input.note).length)
      throw refuse('note', 'Add a link here.');

    return type;
  }

  private async log(
    manager: EntityManager,
    actor: Actor,
    action: Parameters<AuditService['record']>[0]['action'],
    userId: string,
    newValues: Record<string, unknown>,
  ): Promise<void> {
    await this.audit.record(
      { actorUserId: actor.id, action, entityType: 'user', entityId: userId, newValues },
      manager,
    );
  }

  /** The next working day, or the day itself. */
  private async nextWork(date: IsoDate): Promise<IsoDate> {
    const holidays = await this.holidays.lookup(date, addDays(date, 60));
    let d = date;
    for (let i = 0; i < 60 && isOff(d, holidays); i += 1) d = addDays(d, 1);

    return d;
  }

  private async checklists(): Promise<{ id: string; name: string }[]> {
    const rows = await this.dataSource.manager
      .getRepository(HrChecklistEntity)
      .find({ order: { general: 'DESC', createdAt: 'ASC' } });

    return rows.map((l) => ({ id: l.id, name: l.name }));
  }

  /** "Your team and who to ask": the line manager, and who helps with HR questions. */
  private async team(user: UserEntity): Promise<TeamInfo> {
    const manager = this.dataSource.manager;
    const lead = await this.directory.leadOfUser(user);
    const staff = await this.directory.activeStaff(await this.settings.today());
    const leads = new Set(
      (await manager.getRepository(DepartmentEntity).find({ where: { isActive: true } })).map(
        (d) => d.leadUserId,
      ),
    );
    const people = staff.filter((u) => u.role === 'HR' && u.id !== user.id);
    const hr = people.find((u) => leads.has(u.id)) ?? people[0];

    return {
      departmentName: user.department?.name ?? null,
      jobTitle: user.jobTitle,
      managerName: lead ? fullNameOf(lead) : null,
      hrName: hr ? fullNameOf(hr) : null,
      hrDepartmentName: hr?.department?.name ?? null,
    };
  }

  /** Boards of active people; null = everyone who has one. */
  private async load(userIds: readonly string[] | null): Promise<Loaded[]> {
    const manager = this.dataSource.manager;
    const records = await manager
      .getRepository(OnboardingRecordEntity)
      .find({ where: userIds ? { userId: In([...userIds]) } : {}, order: { startsOn: 'DESC' } });
    if (!records.length) return [];
    const ids = records.map((r) => r.userId);
    const [tasks, items, types, lists, info, today, tz] = await Promise.all([
      manager
        .getRepository(OnboardingTaskEntity)
        .find({ where: { userId: In(ids) }, order: { position: 'ASC' } }),
      manager
        .getRepository(OnboardingHrItemEntity)
        .find({ where: { userId: In(ids) }, order: { phase: 'ASC', position: 'ASC' } }),
      this.kinds(manager),
      manager.getRepository(HrChecklistEntity).find(),
      this.information.states(ids),
      this.settings.today(),
      this.settings.timezone(),
    ]);
    const users = await this.directory.usersById([
      ...ids,
      ...records.flatMap((r) => (r.createdById ? [r.createdById] : [])),
      ...tasks.flatMap((t) => [t.givenById, t.doneById].filter((x): x is string => x !== null)),
      ...items.flatMap((x) => (x.doneById ? [x.doneById] : [])),
    ]);
    const name = (id: string | null) => {
      const u = id ? users.get(id) : undefined;
      return u ? fullNameOf(u) : 'System';
    };
    const on = (at: Date | null) => (at ? businessDate(tz, at) : null);
    const out: Loaded[] = [];

    for (const record of records) {
      const user = users.get(record.userId);
      if (user?.status !== 'ACTIVE') continue;
      const ends = [
        await this.nextWork(record.startsOn),
        await this.nextWork(addDays(record.startsOn, 7)),
        await this.nextWork(addDays(record.startsOn, 30)),
      ];
      const own = tasks
        .filter((t) => t.userId === user.id)
        .map((t): OnboardingTask => {
          const phase = ends.findIndex((end) => t.dueOn <= end);
          return {
            id: t.id,
            title: t.title,
            typeId: t.typeId,
            kind: types.get(t.typeId) ?? 'TODO',
            note: t.note,
            builtin: t.builtin,
            free: t.free,
            dueOn: t.dueOn,
            phase: (phase < 0 ? 3 : phase) as OnboardingTask['phase'],
            state: t.doneAt ? 'DONE' : t.dueOn < today ? 'OVERDUE' : 'PENDING',
            doneOn: on(t.doneAt),
            doneByName: t.doneAt && t.doneById !== user.id ? name(t.doneById) : null,
            givenOn: businessDate(tz, t.givenAt),
            givenByName: name(t.givenById),
            followedUpOn: on(t.followedUpAt),
          };
        });
      const state = info.get(user.id)!;
      const total = own.length + 1;
      const done = own.filter((t) => t.state === 'DONE').length + Number(state.status === 'DONE');
      const hrItems = items.filter((x) => x.userId === user.id);
      out.push({
        record,
        user,
        board: {
          person: personRef(user),
          startsOn: record.startsOn,
          templateName: record.templateName,
          givenOn: businessDate(tz, record.createdAt),
          givenByName: name(record.createdById),
          information: state,
          tasks: own,
          done,
          total,
          completedOn:
            own.length && done === total
              ? ([...own.map((t) => t.doneOn), state.approvedOn]
                  .filter((d): d is string => d !== null)
                  .sort()
                  .at(-1) ?? null)
              : null,
        },
        hr: {
          person: personRef(user),
          startsOn: record.startsOn,
          checklistId: record.hrChecklistId,
          checklistName: lists.find((l) => l.id === record.hrChecklistId)?.name ?? '',
          items: hrItems.map((x) => ({
            id: x.id,
            title: x.title,
            phase: x.phase,
            doneOn: on(x.doneAt),
            doneByName: x.doneAt ? name(x.doneById) : null,
          })),
        },
        hrDoneToday: hrItems.some((x) => on(x.doneAt) === today),
      });
    }

    return out;
  }
}
