import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  type Actor,
  canAdjustLeave,
  canEditLeaveRules,
  canHave,
  categorySummary,
  categoryWho,
  dayLabel,
  fmt,
  typeLabel,
} from '@repo/domain';
import {
  EMPLOYMENT_TYPES,
  type LeaveCategory,
  type LeaveCategoryView,
  type SaveLeaveCategoryRequest,
  UNPAID_LEAVE,
} from '@repo/types';
import { DataSource, type EntityManager, In } from 'typeorm';

import { FORBIDDEN, NOT_FOUND } from '../../common/actor';
import { lockPerson } from '../../common/locks';
import {
  LeaveCategoryEntity,
  LeaveCategoryMemberChangeEntity,
  LeaveCategoryMemberEntity,
  LeaveRuleChangeEntity,
  LeaveRuleVersionEntity,
  LeaveScheduledChangeEntity,
} from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { subjectOf } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { invalid, REQUIRED } from './leave-tx';
import { currentVersion, isActiveUser, WorldService } from './world.service';

type Values = Omit<LeaveCategory, 'code' | 'core' | 'active'>;
interface Line {
  rule: string;
  before: string;
  after: string;
}

const MAX_CODE = 20;
const COUNT = { WORK: 'working days', ALL: 'every calendar day' } as const;
const PER = { YEAR: 'every year', EVENT: 'each time' } as const;
const halfSteps = (n: number): boolean => n > 0 && n <= 365 && n % 0.5 === 0;

/** A stable code for a new category: "Study leave" → STUDY, STUDY_2 when taken. */
export function categoryCode(name: string, taken: ReadonlySet<string>): string {
  const base =
    name
      .normalize('NFKD')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^[^A-Z]+|_+$/g, '')
      .slice(0, MAX_CODE - 3) || 'LEAVE';
  let code = base;
  for (let n = 2; taken.has(code) || code === UNPAID_LEAVE; n += 1) code = `${base}_${String(n)}`;

  return code;
}

/** What differs, as the prototype writes it (`submitCat`). */
export function categoryDiff(old: LeaveCategory, next: Values, people: number): Line[] {
  const word = typeLabel(old.name);
  const lines: [string, string, string][] = [
    ['name', old.name, next.name],
    ['days', dayLabel(old.days), dayLabel(next.days)],
    ['days are given', PER[old.per], PER[next.per]],
    ['days counted', COUNT[old.count], COUNT[next.count]],
    [
      'who can use it',
      categoryWho({ ...old, monthsOfService: 0 }, people),
      categoryWho({ ...next, monthsOfService: 0 }, people),
    ],
    [
      'service needed',
      `${String(old.monthsOfService)} months`,
      `${String(next.monthsOfService)} months`,
    ],
  ];

  return lines
    .filter(([, before, after]) => before !== after)
    .map(([rule, before, after]) => ({ rule: `${word}: ${rule}`, before, after }));
}

/** Leave categories on the leave rules page (entitle.js). */
@Injectable()
export class CategoriesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly worlds: WorldService,
    private readonly settings: OrganizationSettingsService,
    private readonly audit: AuditService,
  ) {}

  async list(manager: EntityManager): Promise<LeaveCategoryView[]> {
    const rows = await manager
      .getRepository(LeaveCategoryEntity)
      .find({ order: { position: 'ASC' } });
    const counts = await manager.query<{ code: string; n: number }[]>(
      `SELECT m.category_code AS code, count(*)::int AS n FROM leave_category_members m
         JOIN users u ON u.id = m.user_id AND u.status = 'ACTIVE' AND NOT u.is_system_account
        GROUP BY 1`,
    );
    const people = new Map(counts.map((c) => [c.code, c.n]));

    return rows.map((c) => ({ ...toCategory(c), people: people.get(c.code) ?? 0 }));
  }

  /** Adds (`code` null) or edits a category, now or on a date. Returns the scheduled date. */
  async save(actor: Actor, code: string | null, input: SaveLeaveCategoryRequest): Promise<void> {
    if (!canEditLeaveRules(actor)) throw new ForbiddenException(FORBIDDEN);
    const today = await this.settings.today();
    if (input.startsOn !== null && input.startsOn <= today)
      throw invalid({ startsOn: 'Choose a date after today.' });

    await this.dataSource.transaction(async (manager) => {
      await lockPerson(manager, 'leave-rules');
      const all = await this.list(manager);
      const old = code === null ? null : all.find((c) => c.code === code);
      if (old === undefined) throw new NotFoundException(NOT_FOUND);
      const next = this.validate(input, old, all);
      const lines = old ? categoryDiff(old, next, old.people) : [];
      if (old && !lines.length) throw invalid({ days: 'Nothing has changed yet.' });
      const text = old
        ? `${typeLabel(old.name)}. ${lines.map((l) => `${cap(l.rule.split(': ')[1] ?? '')}: ${l.before} to ${l.after}`).join('. ')}`
        : `New category: ${typeLabel(next.name).toLowerCase()}, ${categorySummary(next)}`;
      const values = old ? changed(old, next) : next;

      if (input.startsOn) {
        const row = await manager.getRepository(LeaveScheduledChangeEntity).save({
          kind: 'CATEGORY' as const,
          payload: { code, values },
          text,
          employmentType: old?.core ? ('FULL_TIME' as const) : null,
          startsOn: input.startsOn,
          setById: actor.id,
        });
        await this.audit.record(
          {
            actorUserId: actor.id,
            action: 'LEAVE_CHANGE_SCHEDULED',
            entityType: 'leave_scheduled_change',
            entityId: row.id,
            newValues: { text, startsOn: input.startsOn },
          },
          manager,
        );
        return;
      }
      await this.apply(manager, actor.id, code, values);
    });
  }

  /** Writes the change and its log line. Also runs a scheduled change on its date. */
  async apply(
    manager: EntityManager,
    byId: string | null,
    code: string | null,
    values: Partial<Values>,
  ): Promise<void> {
    const repo = manager.getRepository(LeaveCategoryEntity);
    const all = await this.list(manager);

    if (code === null) {
      const v = values as Values;
      // The name was free when this was scheduled; someone may have used it since.
      if (all.some((c) => c.name.toLowerCase() === v.name.toLowerCase())) return;
      const row = await repo.save(
        repo.create({
          ...v,
          code: categoryCode(v.name, new Set(all.map((c) => c.code))),
          position: Math.max(0, ...(await repo.find()).map((c) => c.position)) + 1,
          createdById: byId,
        }),
      );
      await this.log(manager, byId, null, row.code, [
        { rule: typeLabel(v.name), before: 'None', after: categorySummary(v) },
      ]);
      await this.audit.record(
        {
          actorUserId: byId,
          action: 'LEAVE_CATEGORY_ADDED',
          entityType: 'leave_category',
          newValues: { ...toCategory(row) },
        },
        manager,
      );
      return;
    }
    const old = all.find((c) => c.code === code);
    if (!old) return;
    const next: Values = { ...old, ...values };
    const lines = categoryDiff(old, next, old.people);
    if (!lines.length) return;
    await repo.update({ code }, values);
    await this.log(manager, byId, old.core ? 'FULL_TIME' : null, code, lines);
    await this.audit.record(
      {
        actorUserId: byId,
        action: 'LEAVE_CATEGORY_UPDATED',
        entityType: 'leave_category',
        oldValues: { code, ...pick(old, values) },
        newValues: { code, ...values },
      },
      manager,
    );
  }

  /** "Turn off" stops new requests; leave already taken stays in the history. */
  async setActive(actor: Actor, code: string, active: boolean): Promise<void> {
    if (!canEditLeaveRules(actor)) throw new ForbiddenException(FORBIDDEN);
    await this.dataSource.transaction(async (manager) => {
      await lockPerson(manager, 'leave-rules');
      const repo = manager.getRepository(LeaveCategoryEntity);
      const row = await repo.findOneBy({ code });
      if (!row) throw new NotFoundException(NOT_FOUND);
      if (row.core) {
        throw new ConflictException({
          code: 'LEAVE_CATEGORY_CORE',
          message: `${typeLabel(row.name)} can't be turned off.`,
        });
      }
      if (row.active === active) return;
      await repo.update({ code }, { active });
      await this.log(manager, actor.id, null, code, [
        { rule: typeLabel(row.name), before: active ? 'Off' : 'On', after: active ? 'On' : 'Off' },
      ]);
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'LEAVE_CATEGORY_UPDATED',
          entityType: 'leave_category',
          oldValues: { code, active: row.active },
          newValues: { code, active },
        },
        manager,
      );
    });
  }

  /** Who can use a category only HR gives. People above the actor keep what they have. */
  async setPeople(actor: Actor, code: string, userIds: string[]): Promise<number> {
    if (!canEditLeaveRules(actor)) throw new ForbiddenException(FORBIDDEN);
    return this.dataSource.transaction(async (manager) => {
      const world = await this.worlds.load(manager);
      const category = world.categories.find((c) => c.code === code && c.assignedOnly && c.active);
      if (!category) throw new NotFoundException(NOT_FOUND);
      const want = new Set(userIds);
      let n = 0;
      for (const u of world.users.values()) {
        if (!isActiveUser(u) || u.role === 'OWNER' || !canAdjustLeave(actor, subjectOf(u)))
          continue;
        const has = world.people.get(u.id)?.categories.includes(code) ?? false;
        if (has !== want.has(u.id)) {
          await this.give(manager, actor.id, code, u.id, !has);
          n += 1;
        }
      }
      return n;
    });
  }

  /** The categories one person has besides the ones everyone can use. */
  async setForPerson(actor: Actor, userId: string, types: string[]): Promise<number> {
    return this.dataSource.transaction(async (manager) => {
      const world = await this.worlds.load(manager);
      const user = world.users.get(userId);
      const p = world.people.get(userId);
      if (!user || !p || !isActiveUser(user)) throw new NotFoundException(NOT_FOUND);
      if (!canAdjustLeave(actor, subjectOf(user))) throw new ForbiddenException(FORBIDDEN);
      let n = 0;
      for (const c of world.categories) {
        const has = p.categories.includes(c.code);
        const offered = c.active && (has || !canHave(world, p, c));
        if (offered && has !== types.includes(c.code)) {
          await this.give(manager, actor.id, c.code, userId, !has);
          n += 1;
        }
      }
      return n;
    });
  }

  private async give(
    manager: EntityManager,
    byId: string,
    categoryCode: string,
    userId: string,
    added: boolean,
  ): Promise<void> {
    const members = manager.getRepository(LeaveCategoryMemberEntity);
    if (added) {
      await members
        .createQueryBuilder()
        .insert()
        .values({ categoryCode, userId, addedById: byId })
        .orIgnore()
        .execute();
    } else await members.delete({ categoryCode, userId });
    await manager
      .getRepository(LeaveCategoryMemberChangeEntity)
      .insert({ categoryCode, userId, added, changedById: byId });
    await this.audit.record(
      {
        actorUserId: byId,
        action: 'LEAVE_CATEGORY_PEOPLE_CHANGED',
        entityType: 'user',
        entityId: userId,
        newValues: { category: categoryCode, added },
      },
      manager,
    );
  }

  /** A category change is a new rules version, so the Changes log and the Inbox both show it. */
  private async log(
    manager: EntityManager,
    byId: string | null,
    employmentType: 'FULL_TIME' | null,
    categoryCode: string,
    lines: Line[],
  ): Promise<void> {
    const current = await currentVersion(manager);
    const versions = manager.getRepository(LeaveRuleVersionEntity);
    const version = await versions.save(
      versions.create({
        version: current.version + 1,
        rules: current.rules,
        notes: current.notes,
        createdById: byId,
      }),
    );
    const at = Date.now();
    await manager.getRepository(LeaveRuleChangeEntity).insert(
      lines.map((l, i) => ({
        versionId: version.id,
        rule: l.rule.slice(0, 80),
        beforeText: l.before,
        afterText: l.after,
        employmentType,
        categoryCode,
        isNote: false,
        changedById: byId,
        changedAt: new Date(at + i),
      })),
    );
  }

  private validate(
    input: SaveLeaveCategoryRequest,
    old: LeaveCategoryView | null,
    all: LeaveCategoryView[],
  ): Values {
    const errors: Record<string, string> = {};
    const name = old?.core
      ? old.name
      : input.name
          .replace(/\s+/g, ' ')
          .replace(/ leave$/i, '')
          .trim();
    if (!name) errors.name = REQUIRED;
    else if (
      all.some((c) => c.code !== old?.code && c.name.toLowerCase() === name.toLowerCase()) ||
      /^(without pay|leave without)/i.test(name)
    )
      errors.name = 'There is already a category with this name.';
    if (!halfSteps(input.days)) errors.days = 'Enter 0.5 to 365, in half day steps.';
    if (
      !Number.isInteger(input.monthsOfService) ||
      input.monthsOfService < 0 ||
      input.monthsOfService > 120
    )
      errors.monthsOfService = 'Enter a whole number from 0 to 120.';
    const types = EMPLOYMENT_TYPES.filter((t) => input.employmentTypes.includes(t));
    if (!old?.core && !input.assignedOnly && !types.length)
      errors.employmentTypes = 'Choose at least one employment type.';
    if (Object.keys(errors).length) throw invalid(errors);

    // Annual, casual and sick leave keep their name and rules; only days and service change.
    return old?.core
      ? { ...strip(old), days: input.days, monthsOfService: input.monthsOfService }
      : {
          name,
          days: input.days,
          per: input.per,
          count: input.count,
          employmentTypes: types.length ? [...types] : ['FULL_TIME'],
          monthsOfService: input.assignedOnly ? 0 : input.monthsOfService,
          assignedOnly: input.assignedOnly,
        };
  }
}

export const toCategory = (c: LeaveCategoryEntity): LeaveCategory => ({
  code: c.code,
  name: c.name,
  days: c.days,
  per: c.per,
  count: c.count,
  employmentTypes: c.employmentTypes,
  monthsOfService: c.monthsOfService,
  assignedOnly: c.assignedOnly,
  core: c.core,
  active: c.active,
});

const strip = (c: LeaveCategory): Values => ({
  name: c.name,
  days: c.days,
  per: c.per,
  count: c.count,
  employmentTypes: c.employmentTypes,
  monthsOfService: c.monthsOfService,
  assignedOnly: c.assignedOnly,
});

/** Only the values that differ, so a scheduled change leaves later edits of others alone. */
const changed = (old: LeaveCategory, next: Values): Partial<Values> =>
  Object.fromEntries(
    Object.entries(next).filter(
      ([k, v]) => JSON.stringify(v) !== JSON.stringify(old[k as keyof Values]),
    ),
  );

const pick = (c: LeaveCategory, keys: Partial<Values>): Record<string, unknown> =>
  Object.fromEntries(Object.keys(keys).map((k) => [k, c[k as keyof Values]]));

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Category codes with their names, for texts outside the leave module. */
export async function categoryNames(
  manager: EntityManager,
  codes: string[],
): Promise<Map<string, string>> {
  if (!codes.length) return new Map();
  const rows = await manager
    .getRepository(LeaveCategoryEntity)
    .findBy({ code: In([...new Set(codes)]) });

  return new Map(rows.map((c) => [c.code, c.name]));
}

export const startsText = (startsOn: string | null): string =>
  startsOn ? `Starts on ${fmt(startsOn)}.` : 'Starts now.';
