import { diffRules, hasChanges, ruleChangeLines } from '@repo/domain';
import type { LeaveRules } from '@repo/types';
import type { EntityManager } from 'typeorm';

import { LeaveRuleChangeEntity, LeaveRuleVersionEntity } from '../../database/entities';

/** Saves the rules as a new version with its Changes lines; null when nothing changed. */
export async function publishRules(
  manager: EntityManager,
  current: LeaveRuleVersionEntity,
  rules: LeaveRules,
  notes: string[],
  byId: string | null,
): Promise<LeaveRuleVersionEntity | null> {
  const diff = diffRules(current.rules, current.notes, rules, notes);
  if (!hasChanges(diff)) return null;
  const versions = manager.getRepository(LeaveRuleVersionEntity);
  const version = await versions.save(
    versions.create({ version: current.version + 1, rules, notes, createdById: byId }),
  );
  const at = Date.now();
  // Staggered by a millisecond so the log keeps the prototype's newest-first order.
  await manager.getRepository(LeaveRuleChangeEntity).insert(
    ruleChangeLines(diff).map((line, i) => ({
      versionId: version.id,
      rule: line.rule,
      beforeText: line.before,
      afterText: line.after,
      employmentType: line.employmentType,
      isNote: line.isNote,
      changedById: byId,
      changedAt: new Date(at + i),
    })),
  );

  return version;
}
