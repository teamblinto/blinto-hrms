import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  type Actor,
  canEditLeaveRules,
  canManage,
  cleanNotes,
  diffRules,
  hasChanges,
  MAX_NOTE_LENGTH,
  MAX_NOTES,
  RULE_FIELDS,
  rulesSaid,
  validateRules,
} from '@repo/domain';
import {
  EMPLOYMENT_TYPES,
  type EmploymentType,
  type LeaveRuleChange,
  type LeaveRules,
  type LeaveRulesView,
} from '@repo/types';
import { DataSource, type EntityManager, In } from 'typeorm';

import { lockPerson } from '../../common/locks';
import { FORBIDDEN } from '../../common/actor';
import { businessDate } from '../../common/time/business-date';
import {
  LeaveRuleChangeEntity,
  LeaveScheduledChangeEntity,
  UserEntity,
} from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { DirectoryService, fullNameOf } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { CategoriesService } from './categories.service';
import type { SaveLeaveRulesDto } from './dto/leave.dto';
import { invalid } from './leave-tx';
import { publishRules } from './publish-rules';
import { ScheduledChangesService } from './scheduled-changes.service';
import { currentVersion } from './world.service';

/** Reads every RULE_FIELDS value from untrusted input (NaN when missing). */
function readRules(base: LeaveRules, input: unknown): LeaveRules {
  const out = structuredClone(base);
  for (const f of RULE_FIELDS) {
    let v: unknown;
    try {
      v = f.get(input as LeaveRules);
    } catch {
      v = undefined;
    }
    f.set(out, typeof v === 'number' ? v : Number.NaN);
  }
  return out;
}

/** Versioned leave rules and the Changes log (SPEC §1.12-1.13, §7.15). */
@Injectable()
export class RulesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly directory: DirectoryService,
    private readonly settings: OrganizationSettingsService,
    private readonly audit: AuditService,
    private readonly categories: CategoriesService,
    private readonly scheduled: ScheduledChangesService,
  ) {}

  async view(actor: Actor): Promise<LeaveRulesView> {
    const manager = this.dataSource.manager;
    const version = await currentVersion(manager);
    const staff = await this.directory.activeStaff(await this.settings.today());
    const peopleCounts = Object.fromEntries(EMPLOYMENT_TYPES.map((t) => [t, 0])) as Record<
      EmploymentType,
      number
    >;
    for (const p of staff) if (p.role !== 'OWNER') peopleCounts[p.employmentType] += 1;

    return {
      version: version.version,
      rules: version.rules,
      notes: version.notes,
      changes: canManage(actor) ? await this.changes(manager) : [],
      peopleCounts,
      canEdit: canEditLeaveRules(actor),
      categories: canManage(actor) ? await this.categories.list(manager) : [],
      scheduled: canManage(actor) ? await this.scheduled.list(manager) : [],
    };
  }

  async save(actor: Actor, dto: SaveLeaveRulesDto): Promise<LeaveRulesView> {
    if (!canEditLeaveRules(actor)) throw new ForbiddenException(FORBIDDEN);

    await this.dataSource.transaction(async (manager) => {
      await lockPerson(manager, 'leave-rules'); // one save at a time, so versions stay consecutive
      const current = await currentVersion(manager);
      const rules = readRules(current.rules, dto.rules);
      const errors = validateRules(rules);
      const notes = cleanNotes(dto.notes);
      if (notes.length > MAX_NOTES || notes.some((n) => n.length > MAX_NOTE_LENGTH)) {
        errors.notes = `Keep up to ${String(MAX_NOTES)} notes of ${String(MAX_NOTE_LENGTH)} characters or fewer.`;
      }
      if (Object.keys(errors).length) throw invalid(errors);

      const startsOn = dto.startsOn ?? null;
      if (startsOn !== null && startsOn <= (await this.settings.today()))
        throw invalid({ startsOn: 'Choose a date after today.' });

      const diff = diffRules(current.rules, current.notes, rules, notes);
      if (!hasChanges(diff)) return;
      if (startsOn !== null) {
        const only = [...new Set(diff.fields.map((x) => x.field.employmentType))];
        const row = await manager.getRepository(LeaveScheduledChangeEntity).save({
          kind: 'RULES' as const,
          payload: {
            fields: Object.fromEntries(diff.fields.map((x) => [x.field.key, x.after])),
            notes: diff.notesChanged ? notes : null,
          },
          text: rulesSaid(diff) || 'Good to know notes change',
          employmentType: !diff.notesChanged && only.length === 1 ? (only[0] ?? null) : null,
          startsOn,
          setById: actor.id,
        });
        await this.audit.record(
          {
            actorUserId: actor.id,
            action: 'LEAVE_CHANGE_SCHEDULED',
            entityType: 'leave_scheduled_change',
            entityId: row.id,
            newValues: { text: row.text, startsOn },
          },
          manager,
        );
        return;
      }
      const version = await publishRules(manager, current, rules, notes, actor.id);
      if (!version) return;
      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'LEAVE_RULES_SAVED',
          entityType: 'leave_rule_version',
          entityId: version.id,
          oldValues: { version: current.version, rules: current.rules, notes: current.notes },
          newValues: { version: version.version, rules, notes },
        },
        manager,
      );
    });

    return this.view(actor);
  }

  /** The Changes table, newest first. */
  async changes(manager: EntityManager): Promise<LeaveRuleChange[]> {
    return (await this.changeLog(manager)).map((x) => x.change);
  }

  /** Change rows with their version and employment type, newest first. */
  async changeLog(
    manager: EntityManager,
    versionIds?: string[],
  ): Promise<
    {
      versionId: string;
      employmentType: EmploymentType | null;
      categoryCode: string | null;
      change: LeaveRuleChange;
    }[]
  > {
    const rows = await manager.getRepository(LeaveRuleChangeEntity).find({
      where: versionIds ? { versionId: In(versionIds) } : {},
      order: { changedAt: 'DESC' },
    });
    const ids = [...new Set(rows.map((r) => r.changedById).filter((x): x is string => !!x))];
    const users = new Map(
      (ids.length
        ? await manager.getRepository(UserEntity).find({ where: { id: In(ids) } })
        : []
      ).map((u) => [u.id, u]),
    );
    const tz = await this.settings.timezone();

    return rows.map((r) => {
      const by = r.changedById ? users.get(r.changedById) : undefined;
      return {
        versionId: r.versionId,
        employmentType: r.employmentType,
        categoryCode: r.categoryCode,
        change: {
          id: r.id,
          rule: r.rule,
          before: r.beforeText,
          after: r.afterText,
          changedByName: by ? fullNameOf(by) : 'System',
          date: businessDate(tz, r.changedAt),
          isNote: r.isNote,
        },
      };
    });
  }
}
