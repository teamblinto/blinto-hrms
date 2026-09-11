import type {
  Permission,
  PermissionChange,
  PermissionSwitch,
  Role,
  UserPermissions,
} from '@repo/types';
import { ROLE_DEFAULT_PERMISSIONS } from '@repo/types';

/**
 * What the editor has flipped and not yet saved: the switches, by id, and where each was
 * put. Kept as switch decisions rather than permission changes so the screen can show a
 * count of switches and undo one, and turned into per-capability changes only on save.
 */
export type Draft = ReadonlyMap<string, boolean>;

/** Whether a switch reads as on: every capability behind it is held. */
export function switchIsOn(held: ReadonlySet<Permission>, item: PermissionSwitch): boolean {
  return item.permissions.every((permission) => held.has(permission));
}

/** Whether the role's defaults alone would switch it on. */
export function switchIsDefault(role: Role, item: PermissionSwitch): boolean {
  return switchIsOn(new Set(ROLE_DEFAULT_PERMISSIONS[role]), item);
}

/** The state a switch shows: the draft's answer if it has one, else what is stored. */
export function switchState(
  current: UserPermissions,
  draft: Draft,
  item: PermissionSwitch,
): boolean {
  return draft.get(item.id) ?? switchIsOn(new Set(current.effective), item);
}

/**
 * The stored exception, as a word the row can show.
 *
 * "Granted" and "Revoked" name a decision somebody made about this person; "Default" says
 * nobody has. It is read from the stored overrides rather than from the draft, so the badge
 * describes what is saved while the switch describes what is about to be.
 */
export function switchException(
  current: UserPermissions,
  item: PermissionSwitch,
): 'granted' | 'revoked' | null {
  const stored = current.overrides.filter((override) =>
    item.permissions.includes(override.permission),
  );

  if (stored.length === 0) {
    return null;
  }

  return stored.every((override) => override.granted) ? 'granted' : 'revoked';
}

/**
 * The changes to send for a draft.
 *
 * One per capability behind each flipped switch. A switch put back to what the role gives by
 * default becomes `granted: null` -- an override forgotten, not one written -- so the stored
 * table stays the set of genuine exceptions.
 */
export function changesFor(
  current: UserPermissions,
  draft: Draft,
  switches: readonly PermissionSwitch[],
): PermissionChange[] {
  const defaults = new Set(ROLE_DEFAULT_PERMISSIONS[current.role]);
  const changes: PermissionChange[] = [];

  for (const item of switches) {
    const wanted = draft.get(item.id);

    if (wanted === undefined) {
      continue;
    }

    for (const permission of item.permissions) {
      changes.push({
        permission,
        granted: wanted === defaults.has(permission) ? null : wanted,
      });
    }
  }

  return changes;
}

/** Everything back to the role: one `null` per stored override. */
export function resetChanges(current: UserPermissions): PermissionChange[] {
  return current.overrides.map((override) => ({ permission: override.permission, granted: null }));
}
