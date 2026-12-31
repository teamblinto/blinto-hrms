import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { type Actor, canManage, sameJob } from '@repo/domain';
import type {
  OnboardingSetup,
  SaveHrChecklistRequest,
  SaveTaskTypesRequest,
  SaveTemplateRequest,
  SaveTemplateTaskRequest,
} from '@repo/types';
import { DataSource, type EntityManager, In } from 'typeorm';

import { FORBIDDEN, NOT_FOUND } from '../../common/actor';
import {
  DepartmentEntity,
  HrChecklistEntity,
  HrChecklistItemEntity,
  OnboardingTaskEntity,
  OnboardingTaskTypeEntity,
  OnboardingTemplateEntity,
  OnboardingTemplateTaskEntity,
} from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { OnboardingService } from './onboarding.service';

const invalid = (field: string, message: string): BadRequestException =>
  new BadRequestException({ code: 'VALIDATION_FAILED', message, details: { [field]: [message] } });
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
const NAME_TAKEN = 'There is already a template with this name.';

/** Templates, task types and HR's own checklists (onboarding.js, hrlist.js). */
@Injectable()
export class OnboardingSetupService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly onboarding: OnboardingService,
    private readonly audit: AuditService,
  ) {}

  async view(actor: Actor): Promise<OnboardingSetup> {
    this.mustManage(actor);
    const m = this.dataSource.manager;
    const [templates, tasks, types, lists, items, departments, active, going, titles, uses] =
      await Promise.all([
        m.getRepository(OnboardingTemplateEntity).find({ order: { createdAt: 'ASC' } }),
        m
          .getRepository(OnboardingTemplateTaskEntity)
          .find({ order: { dueDays: 'ASC', position: 'ASC' } }),
        m.getRepository(OnboardingTaskTypeEntity).find({ order: { position: 'ASC' } }),
        m.getRepository(HrChecklistEntity).find({ order: { general: 'DESC', createdAt: 'ASC' } }),
        m.getRepository(HrChecklistItemEntity).find({ order: { phase: 'ASC', position: 'ASC' } }),
        m.getRepository(DepartmentEntity).find(),
        m.query<{ id: string; n: number }[]>(
          `SELECT r.template_id AS id, count(DISTINCT r.user_id)::int AS n
             FROM onboarding_records r
             JOIN users u ON u.id = r.user_id AND u.status = 'ACTIVE'
             JOIN onboarding_tasks t ON t.user_id = r.user_id AND t.done_at IS NULL
            WHERE r.template_id IS NOT NULL GROUP BY 1`,
        ),
        m.query<{ id: string; n: number }[]>(
          `SELECT r.hr_checklist_id AS id, count(DISTINCT r.user_id)::int AS n
             FROM onboarding_records r
             JOIN users u ON u.id = r.user_id AND u.status = 'ACTIVE'
             JOIN onboarding_hr_items i ON i.user_id = r.user_id AND i.done_at IS NULL
            WHERE r.hr_checklist_id IS NOT NULL GROUP BY 1`,
        ),
        m.query<{ job_title: string }[]>(
          `SELECT DISTINCT job_title FROM users
            WHERE status = 'ACTIVE' AND NOT is_system_account AND job_title IS NOT NULL ORDER BY 1`,
        ),
        this.uses(m),
      ]);
    const dept = (id: string | null) => departments.find((d) => d.id === id)?.name ?? null;
    const count = (rows: { id: string; n: number }[], id: string) =>
      rows.find((r) => r.id === id)?.n ?? 0;

    return {
      templates: templates.map((t) => ({
        id: t.id,
        name: t.name,
        departmentId: t.departmentId,
        departmentName: dept(t.departmentId),
        jobTitle: t.jobTitle,
        tasks: tasks
          .filter((k) => k.templateId === t.id)
          .map((k) => {
            const type = types.find((x) => x.id === k.typeId);
            return {
              id: k.id,
              title: k.title,
              typeId: k.typeId,
              typeName: type?.name ?? '',
              kind: type?.kind ?? 'TODO',
              note: k.note,
              builtin: k.builtin,
              free: k.free,
              dueDays: k.dueDays,
            };
          }),
        active: count(active, t.id),
      })),
      types: types.map((t) => ({
        id: t.id,
        name: t.name,
        kind: t.kind,
        uses: uses.get(t.id) ?? 0,
      })),
      checklists: lists.map((l) => ({
        id: l.id,
        name: l.name,
        departmentId: l.departmentId,
        departmentName: dept(l.departmentId),
        jobTitle: l.jobTitle,
        general: l.general,
        items: items
          .filter((x) => x.checklistId === l.id)
          .map((x) => ({ id: x.id, title: x.title, phase: x.phase })),
        inProgress: count(going, l.id),
      })),
      jobTitles: titles.map((t) => t.job_title),
    };
  }

  /** Returns the id of the template, new or old. */
  async saveTemplate(actor: Actor, id: string | null, input: SaveTemplateRequest): Promise<string> {
    this.mustManage(actor);

    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(OnboardingTemplateEntity);
      const all = await repo.find();
      const others = all.filter((t) => t.id !== id);
      if (id && others.length === all.length) throw new NotFoundException(NOT_FOUND);
      if (others.some((t) => same(t.name, input.name))) throw invalid('name', NAME_TAKEN);
      const twin = others.find((t) => sameJob(t, input));
      if (twin)
        throw invalid(
          'jobTitle',
          `${twin.name} is already used for this. Change the department or job title.`,
        );
      const values = {
        name: input.name,
        departmentId: input.departmentId,
        jobTitle: input.jobTitle,
      };
      if (id) await repo.update({ id }, values);
      const saved = id ?? (await repo.save(repo.create(values))).id;
      if (!id && input.copyFromId) {
        const tasks = manager.getRepository(OnboardingTemplateTaskEntity);
        const from = await tasks.findBy({ templateId: input.copyFromId });
        if (from.length)
          await tasks.insert(from.map(({ id: _, ...t }) => ({ ...t, templateId: saved })));
      }
      await this.log(manager, actor, 'ONBOARDING_TEMPLATE_SAVED', saved, { ...values });

      return saved;
    });
  }

  /** Checklists in use stay; only new employees stop getting it. */
  async deleteTemplate(actor: Actor, id: string): Promise<void> {
    this.mustManage(actor);
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(OnboardingTemplateEntity);
      const t = await repo.findOneBy({ id });
      if (!t) throw new NotFoundException(NOT_FOUND);
      await repo.delete({ id });
      await this.log(manager, actor, 'ONBOARDING_TEMPLATE_DELETED', id, { name: t.name });
    });
  }

  async addTask(actor: Actor, templateId: string, input: SaveTemplateTaskRequest): Promise<void> {
    this.mustManage(actor);
    await this.dataSource.transaction(async (manager) => {
      if (!(await manager.getRepository(OnboardingTemplateEntity).existsBy({ id: templateId })))
        throw new NotFoundException(NOT_FOUND);
      const type = await this.onboarding.typeFor(manager, input);
      const repo = manager.getRepository(OnboardingTemplateTaskEntity);
      const now = await repo.find({ where: { templateId }, order: { position: 'ASC' } });
      const reads = new Set(
        (await manager.getRepository(OnboardingTaskTypeEntity).findBy({ kind: 'READ' })).map(
          (t) => t.id,
        ),
      );
      const row = await repo.save(repo.create({ ...input, templateId, position: 0 }));
      const at =
        type.kind === 'READ'
          ? now.map((t) => reads.has(t.typeId)).lastIndexOf(true) + 1
          : now.length;
      const order = [...now.slice(0, at), row, ...now.slice(at)];
      for (const [i, t] of order.entries()) await repo.update({ id: t.id }, { position: i + 1 });
    });
  }

  async editTask(actor: Actor, taskId: string, input: SaveTemplateTaskRequest): Promise<void> {
    this.mustManage(actor);
    const manager = this.dataSource.manager;
    const repo = manager.getRepository(OnboardingTemplateTaskEntity);
    const old = await repo.findOneBy({ id: taskId });
    if (!old) throw new NotFoundException(NOT_FOUND);
    const type = await this.onboarding.typeFor(manager, input, old.builtin !== null);
    await repo.update({ id: taskId }, { ...input, free: type.kind === 'READ' ? false : old.free });
  }

  async removeTask(actor: Actor, taskId: string): Promise<void> {
    this.mustManage(actor);
    const done = await this.dataSource.manager
      .getRepository(OnboardingTemplateTaskEntity)
      .delete({ id: taskId });
    if (!done.affected) throw new NotFoundException(NOT_FOUND);
  }

  /** The whole list of types; one in use can only be renamed (`saveTypes`). */
  async saveTypes(actor: Actor, { types }: SaveTaskTypesRequest): Promise<void> {
    this.mustManage(actor);
    if (!types.length) throw invalid('types', 'Keep at least one type.');
    if (types.some((t, i) => types.some((x, j) => j < i && same(x.name, t.name))))
      throw invalid('types', 'There is already a type with this name.');
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(OnboardingTaskTypeEntity);
      const old = await repo.find();
      const uses = await this.uses(manager);
      const keep = new Set(types.map((t) => t.id));
      const gone = old.filter((t) => !keep.has(t.id));
      const changed = types.filter(
        (t) => t.id && old.some((o) => o.id === t.id && o.kind !== t.kind),
      );
      if ([...gone, ...changed].some((t) => uses.get(t.id ?? '')))
        throw new ConflictException({
          code: 'TASK_TYPE_IN_USE',
          message: 'A type in use can only be renamed.',
        });
      if (gone.length) await repo.delete({ id: In(gone.map((t) => t.id)) });
      // Free the old names first, so two types can swap names.
      for (const t of old) if (keep.has(t.id)) await repo.update({ id: t.id }, { name: t.id });
      for (const [i, t] of types.entries()) {
        const values = { name: t.name, kind: t.kind, position: i + 1 };
        if (t.id && old.some((o) => o.id === t.id)) await repo.update({ id: t.id }, values);
        else await repo.insert(values);
      }
    });
  }

  /** Checklists still in progress follow the change; what is ticked stays ticked. */
  async saveChecklist(
    actor: Actor,
    id: string | null,
    input: SaveHrChecklistRequest,
  ): Promise<void> {
    this.mustManage(actor);
    if (!input.items.length) throw invalid('items', 'Keep at least one item.');
    if (input.items.some((x, i) => input.items.some((y, j) => j < i && same(y.title, x.title))))
      throw invalid('items', 'This item is already in the list.');
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(HrChecklistEntity);
      const all = await repo.find();
      const old = all.find((l) => l.id === id);
      if (id && !old) throw new NotFoundException(NOT_FOUND);
      const values = old?.general
        ? {} // the general list keeps its name and is for everyone
        : { name: input.name, departmentId: input.departmentId, jobTitle: input.jobTitle };
      if (!old?.general) {
        const others = all.filter((l) => l.id !== id);
        if (others.some((l) => same(l.name, input.name)))
          throw invalid('name', 'There is already a checklist with this name.');
        if (!input.departmentId && !input.jobTitle)
          throw invalid('jobTitle', 'Choose a department or enter a job title.');
        const twin = others.find((l) => sameJob(l, input));
        if (twin)
          throw invalid(
            'jobTitle',
            `${twin.name} is already used for this. Change the department or job title.`,
          );
      }
      const going = await this.onboarding.hrGoing(manager);
      if (old && !old.general) await repo.update({ id: old.id }, values);
      const listId = old?.id ?? (await repo.save(repo.create(values))).id;
      const items = manager.getRepository(HrChecklistItemEntity);
      const known = new Set((await items.findBy({ checklistId: listId })).map((x) => x.id));
      const kept = input.items.flatMap((x) => (x.id && known.has(x.id) ? [x.id] : []));
      const gone = [...known].filter((x) => !kept.includes(x));
      if (gone.length) await items.delete({ id: In(gone) });
      for (const [i, x] of input.items.entries()) {
        const row = { title: x.title, phase: x.phase, position: i + 1 };
        if (x.id && known.has(x.id)) await items.update({ id: x.id }, row);
        else await items.insert({ ...row, checklistId: listId });
      }
      await this.onboarding.syncHr(manager, going);
      await this.log(manager, actor, 'HR_CHECKLIST_SAVED', listId, {
        ...values,
        items: input.items.length,
      });
    });
  }

  async deleteChecklist(actor: Actor, id: string): Promise<void> {
    this.mustManage(actor);
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(HrChecklistEntity);
      const list = await repo.findOneBy({ id });
      if (!list) throw new NotFoundException(NOT_FOUND);
      if (list.general)
        throw new ConflictException({
          code: 'HR_CHECKLIST_GENERAL',
          message: `${list.name} can't be deleted.`,
        });
      const going = await this.onboarding.hrGoing(manager);
      await repo.delete({ id });
      await this.onboarding.syncHr(manager, going);
      await this.log(manager, actor, 'HR_CHECKLIST_DELETED', id, { name: list.name });
    });
  }

  private mustManage(actor: Actor): void {
    if (!canManage(actor)) throw new ForbiddenException(FORBIDDEN);
  }

  private async uses(manager: EntityManager): Promise<Map<string, number>> {
    const [a, b] = await Promise.all(
      [OnboardingTemplateTaskEntity, OnboardingTaskEntity].map((entity) =>
        manager
          .getRepository<OnboardingTemplateTaskEntity | OnboardingTaskEntity>(entity)
          .find({ select: { typeId: true } }),
      ),
    );
    const out = new Map<string, number>();
    for (const t of [...(a ?? []), ...(b ?? [])]) out.set(t.typeId, (out.get(t.typeId) ?? 0) + 1);

    return out;
  }

  private async log(
    manager: EntityManager,
    actor: Actor,
    action: Parameters<AuditService['record']>[0]['action'],
    entityId: string,
    newValues: Record<string, unknown>,
  ): Promise<void> {
    await this.audit.record(
      { actorUserId: actor.id, action, entityType: 'onboarding', entityId, newValues },
      manager,
    );
  }
}
