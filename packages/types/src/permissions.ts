import type { Role } from './auth';

/**
 * Fine-grained capabilities, checked by the API's `PermissionsGuard` and read by the web
 * client to decide what to draw.
 *
 * This is the one runtime value in an otherwise type-only package, and it is here on purpose:
 * the server enforces these strings, the client gates screens on them, and the permission
 * editor lists them -- three readers of one catalogue, which is only a catalogue if there is
 * one copy of it. Values are namespaced strings to keep audit logs and override rows readable.
 *
 * Capabilities ending in `:self` are held by every role and cover a person acting on their
 * own record. The `:any` variants, and everything under `config:`, are what a role's defaults
 * and a per-user override decide.
 */
export const Permission = {
  /** Read your own profile. Held by every role. */
  USER_READ_SELF: 'user:read:self',
  /** Update your own profile fields. */
  USER_UPDATE_SELF: 'user:update:self',
  /** Read any user's profile. */
  USER_READ_ANY: 'user:read:any',
  /** List and page through users. */
  USER_LIST: 'user:list',
  /**
   * See the signup queue, and approve or reject what is in it.
   *
   * Which access level the approval may grant is a separate question, answered by the role
   * bounds -- so HR can admit somebody as an employee or as HR, but not as an administrator.
   */
  SIGNUP_APPROVE: 'signup:approve',
  /**
   * Create an employee outright, without waiting for them to sign up.
   *
   * Bounded the same way every account-shaped power is, by the role bounds: whoever holds it
   * can create an account at or below their own level, never above it.
   */
  USER_CREATE: 'user:create',
  /** Change another user's profile fields. */
  USER_UPDATE_ANY: 'user:update:any',
  /**
   * Choose who each employee reports to.
   *
   * Kept apart from {@link Permission.USER_UPDATE_ANY}, which covers the ordinary details of
   * an employee record, because naming somebody's manager decides who signs off their leave.
   * That hands out an approval queue, which is closer to changing somebody's access than to
   * correcting their phone number.
   */
  USER_MANAGE_MANAGER: 'user:manage:manager',
  /**
   * Promote or demote a user, and choose the access level when approving a signup.
   *
   * The capability says whether levels may be changed at all; the role bounds say *to what*.
   * Never check it without the bound, or the capability alone would be the whole store.
   */
  USER_MANAGE_ROLES: 'user:manage:roles',
  /**
   * Disable an account, or switch it back on.
   *
   * Bounded by seniority rather than by the capability: the target's level must sit strictly
   * below the caller's, so nobody can switch off a peer.
   */
  USER_MANAGE_STATUS: 'user:manage:status',
  /**
   * Offboard an employee, and restore one who was offboarded by mistake.
   *
   * A soft delete, bounded like a level change: whoever may not grant a level may not remove
   * somebody who holds it.
   */
  USER_DELETE: 'user:delete',
  /**
   * Delete a removed employee for good, with every record that belongs to them.
   *
   * Administrators only, and never delegable. It cannot be undone, and it takes attendance
   * and leave history with it -- the one action in the application that changes the past.
   */
  USER_PURGE: 'user:purge',
  /** Issue a new temporary password for another user. */
  USER_RESET_PASSWORD: 'user:reset:password',
  /** Force-logout another user's sessions. */
  SESSION_REVOKE_ANY: 'session:revoke:any',

  /** Clock in and out, and read your own attendance. */
  ATTENDANCE_SELF: 'attendance:self',
  /**
   * See the workforce board: who is in, out, or on leave right now.
   *
   * Held by every role, because the dashboard shows it to everyone. It is an aggregate view
   * of the present moment and carries no history, which is what makes it safe to give an
   * employee -- and why it is deliberately separate from {@link Permission.ATTENDANCE_READ_ANY}.
   */
  ATTENDANCE_BOARD: 'attendance:board',
  /** Read another person's attendance records: their arrival times, day by day. */
  ATTENDANCE_READ_ANY: 'attendance:read:any',
  /**
   * See who arrived late today, and the monthly late report.
   *
   * Split from {@link Permission.ATTENDANCE_READ_ANY} so the dashboard's late card can be
   * given to a team lead without handing them everybody's full history. Somebody holding the
   * history capability sees the same names anyway, so it is the narrower of the two.
   */
  ATTENDANCE_LATE_REPORT: 'attendance:late-report',
  /** Correct an attendance record on someone's behalf, and work the review queue. */
  ATTENDANCE_CORRECT: 'attendance:correct',

  /** Create, submit, and cancel your own leave requests, and read your own balance. */
  LEAVE_SELF: 'leave:self',
  /** Read anyone's leave requests and balances. */
  LEAVE_READ_ANY: 'leave:read:any',
  /** Approve or reject a pending request, and a request to cancel approved leave. */
  LEAVE_APPROVE: 'leave:approve',
  /**
   * The same decisions, but only for the people who report to this person.
   *
   * Never granted by an administrator and absent from the editor, because it is not a
   * decision anybody makes about a person: it follows from being somebody's manager, and
   * naming a manager is where that decision is actually taken. Handing it out on its own
   * would give somebody an approval queue with nothing in it.
   *
   * Implied by {@link Permission.LEAVE_APPROVE}, so the endpoints can require the narrow
   * capability and let HR through on the strength of the broad one. Which requests the holder
   * then sees is decided by the scope, not by the guard -- see `leaveApprovalScope`.
   */
  LEAVE_APPROVE_REPORTS: 'leave:approve:reports',
  /** Grant or adjust a leave balance by a few days. */
  LEAVE_MANAGE_BALANCE: 'leave:manage:balance',
  /**
   * Record leave somebody took before this system existed.
   *
   * Separate from {@link Permission.LEAVE_MANAGE_BALANCE} on purpose: an adjustment corrects an
   * entitlement and is ordinary HR work; this states that days were already taken, which
   * silently reduces what somebody has left and is checkable against nothing.
   */
  LEAVE_SET_OPENING_BALANCE: 'leave:set:opening-balance',
  /**
   * Set an employee's leave allowance by hand, overriding the rule that would apply.
   *
   * A question about their terms of employment rather than about their leave, which is why
   * it is a third thing distinct from the two either side of it.
   */
  LEAVE_SET_ALLOCATION: 'leave:set:allocation',

  /** Add, edit, or retire leave types, and recalculate entitlements. */
  CONFIG_LEAVE_TYPES: 'config:leave-types',
  /** Add, edit, or retire holidays. */
  CONFIG_HOLIDAYS: 'config:holidays',
  /** Change the attendance policy and the reminder timings, which writes a new version. */
  CONFIG_ATTENDANCE_POLICY: 'config:attendance-policy',
  /** Add, edit, or retire departments and designations. */
  CONFIG_ORGANIZATION: 'config:organization',
  /**
   * Create, rename and retire teams, and move employees between them.
   *
   * Separate from {@link Permission.CONFIG_ORGANIZATION}, which HR does not hold: teams are
   * what leave conflicts are judged within, so keeping them current is day-to-day HR work
   * rather than a decision about the organisation's structure.
   */
  TEAM_MANAGE: 'team:manage',
  /** Change the organisation's own details: its name, timezone, and the like. */
  CONFIG_SETTINGS: 'config:settings',
  /**
   * Connect the Telegram bot and its groups, and replace the bot token.
   *
   * Once part of {@link Permission.CONFIG_SETTINGS}. Split out because a bot token is a
   * credential that can message every employee who has connected a chat, and "may rename
   * the organisation" and "may speak as the bot" are not one decision.
   */
  CONFIG_TELEGRAM: 'config:telegram',

  /**
   * Compose, schedule, edit, and withdraw announcements.
   *
   * Reading them needs no capability: every signed-in employee sees the broadcasts addressed
   * to them.
   */
  ANNOUNCEMENT_MANAGE: 'announcement:manage',
  /** Open a poll, edit one nobody has voted in yet, close it, and withdraw it. */
  POLL_MANAGE: 'poll:manage',
  /** Cast or change your own vote. Held by every role. */
  POLL_VOTE: 'poll:vote',

  /**
   * Create, edit, and cancel company events on the shared calendar.
   *
   * Public holidays are covered by {@link Permission.CONFIG_HOLIDAYS} instead, since they are
   * a configuration fact that leave counting and absence detection also read.
   */
  EVENT_MANAGE: 'event:manage',

  /** Read the audit trail. */
  AUDIT_READ: 'audit:read',

  /**
   * Create and revoke API keys for other systems.
   *
   * A key is a standing credential that calls the API as no particular person, so minting one
   * is closer to granting access than to changing a setting. Administrators by default. The
   * capabilities a key may carry are bounded twice over: by {@link API_KEY_PERMISSIONS}, which
   * is read-only, and by what the person minting it holds themselves.
   */
  API_KEY_MANAGE: 'api-key:manage',

  /**
   * Grant and revoke other people's permissions.
   *
   * Administrators only, and never delegable: the editor refuses to hand it out, because a
   * capability that can grant itself is not a capability but a second administrator role
   * under another name.
   */
  PERMISSION_MANAGE: 'permission:manage',

  /**
   * Correct an employee's attendance or leave score by overriding one of its deductions.
   *
   * Administrators only, and never delegable. A score is what people are judged by, so the
   * power to change one without changing the records behind it stays with the role that
   * already answers for everything -- every adjustment names who made it and why.
   */
  SCORE_ADJUST: 'score:adjust',
} as const;

export type Permission = (typeof Permission)[keyof typeof Permission];

/**
 * Capabilities that stay with administrators: never granted to anybody else, in either
 * direction. The permission editor refuses to store an override for any of them.
 */
export const ADMIN_ONLY_PERMISSIONS: readonly Permission[] = [
  Permission.PERMISSION_MANAGE,
  Permission.SCORE_ADJUST,
  Permission.USER_PURGE,
];

export const ALL_PERMISSIONS: readonly Permission[] = Object.values(Permission);

export function isPermission(value: string): value is Permission {
  return (ALL_PERMISSIONS as readonly string[]).includes(value);
}

/**
 * The capabilities an API key may carry: every read-only one, and nothing else.
 *
 * A key authenticates a system rather than a person, and the difference matters the moment
 * something is written: an audit line, a notification, an approval all name the person who
 * acted, and a key has no such person. Keeping keys to reads means no row is ever written by
 * a principal that no `users` row backs, and the allowlist is the mechanism -- a capability
 * missing from this list cannot reach a key however the request is shaped.
 *
 * Deliberately a hand-written list rather than "everything ending in `:read`": the board and
 * the late report are reads without that suffix, and `attendance:self` is not a read a system
 * has any use for. Adding a capability here is a review, which is the point.
 */
export const API_KEY_PERMISSIONS: readonly Permission[] = [
  Permission.ATTENDANCE_READ_ANY,
  Permission.ATTENDANCE_LATE_REPORT,
  Permission.ATTENDANCE_BOARD,
  Permission.LEAVE_READ_ANY,
  Permission.USER_LIST,
  Permission.USER_READ_ANY,
  Permission.AUDIT_READ,
];

export function isApiKeyPermission(value: string): value is Permission {
  return (API_KEY_PERMISSIONS as readonly string[]).includes(value);
}

/** Held by every role: acting on your own record. */
const SELF_PERMISSIONS: readonly Permission[] = [
  Permission.USER_READ_SELF,
  Permission.USER_UPDATE_SELF,
  Permission.ATTENDANCE_SELF,
  Permission.LEAVE_SELF,
  // Answering a poll is acting on your own record in the same sense: it is your own vote,
  // and a poll the workforce could not answer would measure nothing.
  Permission.POLL_VOTE,
];

/**
 * What each role holds before anybody adjusts it.
 *
 * A role is a starting bundle, not a ceiling. A new account gets exactly this for its role;
 * an administrator then grants or revokes individual capabilities on top, and only the
 * differences are stored. Keeping the bundles in code means the defaults are reviewed and
 * versioned like any other behaviour, while the per-person exceptions live in the database
 * where they belong.
 *
 * `ADMIN` is every capability and cannot be narrowed: the editor locks an administrator's
 * switches on. Otherwise an administrator could revoke their own `permission:manage` and
 * leave the organisation with nobody able to undo it.
 */
export const ROLE_DEFAULT_PERMISSIONS: Record<Role, readonly Permission[]> = {
  ADMIN: ALL_PERMISSIONS,
  // HR runs the day-to-day: the whole workforce, attendance, leave decisions, and the
  // configuration those depend on. What it deliberately lacks is the organisation's own
  // structure, the Telegram credentials, the entitlement overrides, and permission
  // management itself, which stay with administrators.
  HR: [
    ...SELF_PERMISSIONS,
    Permission.USER_READ_ANY,
    Permission.USER_LIST,
    Permission.USER_UPDATE_ANY,
    Permission.SIGNUP_APPROVE,
    Permission.USER_CREATE,
    Permission.USER_MANAGE_ROLES,
    Permission.USER_DELETE,
    Permission.USER_MANAGE_STATUS,
    Permission.ATTENDANCE_BOARD,
    Permission.ATTENDANCE_READ_ANY,
    Permission.ATTENDANCE_LATE_REPORT,
    Permission.ATTENDANCE_CORRECT,
    Permission.LEAVE_READ_ANY,
    Permission.LEAVE_APPROVE,
    Permission.LEAVE_MANAGE_BALANCE,
    Permission.CONFIG_LEAVE_TYPES,
    Permission.CONFIG_HOLIDAYS,
    Permission.CONFIG_ATTENDANCE_POLICY,
    Permission.TEAM_MANAGE,
    Permission.ANNOUNCEMENT_MANAGE,
    Permission.POLL_MANAGE,
    Permission.EVENT_MANAGE,
    Permission.AUDIT_READ,
  ],
  // Employees can also see the workforce board, which the dashboard shows to everyone.
  EMPLOYEE: [...SELF_PERMISSIONS, Permission.ATTENDANCE_BOARD],
};

/** One stored exception to a role's defaults. */
export interface PermissionOverride {
  permission: Permission;
  /** True adds the capability to the role's defaults; false takes it away. */
  granted: boolean;
}

/** Facts about a person that grant a capability without anybody deciding to. */
export interface PermissionContext {
  /**
   * Whether anybody reports to them -- themselves included, for somebody set as their own
   * manager.
   *
   * A fact about the reporting line rather than a stored grant, so naming a manager is the
   * single act that gives them their queue, and moving their last report elsewhere takes it
   * away again. Nothing to keep in step, and no override row left behind pointing at a
   * report they no longer have.
   */
  managesAnyone?: boolean;
}

/**
 * What a person may actually do: their role's defaults with their overrides applied.
 *
 * An administrator's overrides are ignored rather than forbidden, so a row left behind by an
 * earlier role can never narrow an administrator, and a demotion followed by a promotion
 * lands on the full set again.
 *
 * Two capabilities are then implied rather than granted. Anybody who may approve leave at
 * all may approve their own reports', which is what lets one guard cover both HR and a
 * manager; and managing anybody confers exactly that narrow capability. Implications are
 * applied after the overrides on purpose -- revoking `leave:approve` from an HR user who
 * manages people should narrow them to their reports, not silently leave them with
 * everything.
 */
export function effectivePermissions(
  role: Role,
  overrides: readonly PermissionOverride[],
  context: PermissionContext = {},
): Permission[] {
  if (role === 'ADMIN') {
    return [...ALL_PERMISSIONS];
  }

  const held = new Set(ROLE_DEFAULT_PERMISSIONS[role]);

  for (const override of overrides) {
    if (override.granted) {
      held.add(override.permission);
    } else {
      held.delete(override.permission);
    }
  }

  if (held.has(Permission.LEAVE_APPROVE) || context.managesAnyone) {
    held.add(Permission.LEAVE_APPROVE_REPORTS);
  }

  // In catalogue order, so two people with the same access list it the same way.
  return ALL_PERMISSIONS.filter((permission) => held.has(permission));
}

/**
 * How much of the organisation's leave one person may decide on.
 *
 * `ALL` is HR and administrators, who keep the full queue -- a lead goes on leave, leaves the
 * company, or is simply slow, and a request that nobody senior can reach would be stuck.
 * `TEAM` is a team lead, who sees their own members and nobody else. `NONE` is everybody
 * else, for whom the queue does not exist.
 *
 * Derived from the capabilities rather than stored, so it cannot disagree with them, and read
 * by both sides: the server to filter the queue and refuse a decision out of scope, the
 * client to decide whether to draw the page at all.
 */
export type LeaveApprovalScope = 'ALL' | 'TEAM' | 'NONE';

export function leaveApprovalScope(permissions: readonly Permission[]): LeaveApprovalScope {
  if (permissions.includes(Permission.LEAVE_APPROVE)) {
    return 'ALL';
  }

  return permissions.includes(Permission.LEAVE_APPROVE_REPORTS) ? 'TEAM' : 'NONE';
}

/**
 * One switch in the permission editor.
 *
 * A switch bundles the capabilities that only make sense together -- "view the workforce"
 * is both listing people and opening one -- so the editor asks the question a person would
 * ask rather than one per string.
 */
export interface PermissionSwitch {
  id: string;
  label: string;
  description: string;
  permissions: readonly Permission[];
}

export interface PermissionModule {
  id: string;
  label: string;
  description: string;
  switches: readonly PermissionSwitch[];
}

/**
 * The editor's layout: every grantable capability, grouped the way the product is.
 *
 * The `:self` capabilities, voting, and the workforce board are absent on purpose. They are
 * held by everyone and are not a decision anybody makes about a person; a switch that could
 * not be turned off would only invite the question of why it is there.
 *
 * {@link Permission.LEAVE_APPROVE_REPORTS} is absent for the opposite reason: it is decided,
 * but not here. It follows from being named somebody's manager, and a switch that a change on
 * an employee's profile could silently contradict is worse than no switch.
 */
export const PERMISSION_MODULES: readonly PermissionModule[] = [
  {
    id: 'attendance',
    label: 'Attendance',
    description: "Other people's attendance, and the corrections to it.",
    switches: [
      {
        id: 'attendance-history',
        label: "View others' attendance history",
        description: 'Pick any employee on the Attendance page, open their history, and export it.',
        permissions: [Permission.ATTENDANCE_READ_ANY],
      },
      {
        id: 'attendance-late',
        label: "Today's late arrivals",
        description: 'The late card on the dashboard and the monthly late report.',
        permissions: [Permission.ATTENDANCE_LATE_REPORT],
      },
      {
        id: 'attendance-correct',
        label: 'Correct attendance records',
        description: 'Edit a recorded day and work the review queue of auto-closed days.',
        permissions: [Permission.ATTENDANCE_CORRECT],
      },
    ],
  },
  {
    id: 'leave',
    label: 'Leave management',
    description: "Everyone's leave: reading it, deciding on it, and the balances behind it.",
    switches: [
      {
        id: 'leave-read',
        label: "View everyone's leave",
        description: 'The Leave History page and any employee’s balances.',
        permissions: [Permission.LEAVE_READ_ANY],
      },
      {
        id: 'leave-approve',
        label: 'Approve and reject requests',
        description:
          'Team Operations, the pending applications on the dashboard, and cancellation requests. Also receives the notifications about them.',
        permissions: [Permission.LEAVE_APPROVE],
      },
      {
        id: 'leave-balance',
        label: 'Adjust balances',
        description: 'Add or remove a few days from an employee’s balance, with a reason.',
        permissions: [Permission.LEAVE_MANAGE_BALANCE],
      },
      {
        id: 'leave-override',
        label: 'Override entitlements',
        description: 'Set an allowance by hand, and record leave taken before this system existed.',
        permissions: [Permission.LEAVE_SET_ALLOCATION, Permission.LEAVE_SET_OPENING_BALANCE],
      },
    ],
  },
  {
    id: 'workforce',
    label: 'Workforce',
    description: 'The people directory and the accounts behind it.',
    switches: [
      {
        id: 'workforce-view',
        label: 'View the directory and profiles',
        description: 'The Workforce page and every employee’s details page.',
        permissions: [Permission.USER_LIST, Permission.USER_READ_ANY],
      },
      {
        id: 'workforce-edit',
        label: 'Edit employee details',
        description: 'Names, contact details, department, designation, and employment terms.',
        permissions: [Permission.USER_UPDATE_ANY],
      },
      {
        id: 'workforce-onboard',
        label: 'Onboard people',
        description:
          'Create employees and approve Google signups. Also receives the notifications about new signups.',
        permissions: [Permission.USER_CREATE, Permission.SIGNUP_APPROVE],
      },
      {
        id: 'workforce-managers',
        label: 'Assign managers',
        description:
          'Choose who each employee reports to. Naming somebody’s manager gives that manager the approval queue for their leave.',
        permissions: [Permission.USER_MANAGE_MANAGER],
      },
      {
        id: 'workforce-level',
        label: 'Change access levels',
        description:
          'Move somebody between Employee, HR, and Admin -- never above the holder’s own level.',
        permissions: [Permission.USER_MANAGE_ROLES],
      },
      {
        id: 'workforce-state',
        label: 'Deactivate, offboard, and restore',
        description:
          'Switch an account off or on, remove somebody, and bring them back. Only for accounts below the holder’s own level.',
        permissions: [Permission.USER_MANAGE_STATUS, Permission.USER_DELETE],
      },
      {
        id: 'workforce-credentials',
        label: 'Reset passwords and end sessions',
        description: 'Issue a temporary password, and sign somebody out everywhere.',
        permissions: [Permission.USER_RESET_PASSWORD, Permission.SESSION_REVOKE_ANY],
      },
    ],
  },
  {
    id: 'organisation',
    label: 'Organisation',
    description: 'The shape of the company and its own details.',
    switches: [
      {
        id: 'organisation-structure',
        label: 'Edit departments and designations',
        description: 'Add, rename, and retire the departments and job titles.',
        permissions: [Permission.CONFIG_ORGANIZATION],
      },
      {
        id: 'organisation-teams',
        label: 'Manage teams',
        description:
          'Create and retire teams and move employees between them. Leave conflicts are judged within a team.',
        permissions: [Permission.TEAM_MANAGE],
      },
      {
        id: 'organisation-details',
        label: 'Edit organisation details',
        description: 'The company name, timezone, and the rest of the Organisation tab.',
        permissions: [Permission.CONFIG_SETTINGS],
      },
    ],
  },
  {
    id: 'telegram',
    label: 'Telegram',
    description: 'The bot that delivers reminders and announces arrivals.',
    switches: [
      {
        id: 'telegram-manage',
        label: 'Manage the bot and its groups',
        description:
          'Replace the bot token, and connect or disconnect the attendance and leave groups.',
        permissions: [Permission.CONFIG_TELEGRAM],
      },
    ],
  },
  {
    id: 'integrations',
    label: 'Integrations',
    description: 'Other systems that read from HRMS.',
    switches: [
      {
        id: 'api-keys',
        label: 'Manage API keys',
        description:
          'Create and revoke read-only keys for other systems. A key can only carry capabilities the holder has themselves.',
        permissions: [Permission.API_KEY_MANAGE],
      },
    ],
  },
  {
    id: 'leave-config',
    label: 'Leave configuration',
    description: 'The rules leave is counted by.',
    switches: [
      {
        id: 'leave-types',
        label: 'Leave types',
        description: 'Add and edit leave types, and recalculate entitlements.',
        permissions: [Permission.CONFIG_LEAVE_TYPES],
      },
      {
        id: 'holidays',
        label: 'Holidays',
        description: 'The public holidays that leave counting and absences skip.',
        permissions: [Permission.CONFIG_HOLIDAYS],
      },
    ],
  },
  {
    id: 'attendance-policy',
    label: 'Attendance policy',
    description: 'The working day and the reminders measured from it.',
    switches: [
      {
        id: 'attendance-policy',
        label: 'Shift, working days, and reminder timings',
        description: 'Changing any of these writes a new policy version.',
        permissions: [Permission.CONFIG_ATTENDANCE_POLICY],
      },
    ],
  },
  {
    id: 'communications',
    label: 'Communications',
    description: 'What the organisation is told, and asked.',
    switches: [
      {
        id: 'announcements',
        label: 'Publish announcements',
        description: 'Compose, schedule, edit, and withdraw announcements.',
        permissions: [Permission.ANNOUNCEMENT_MANAGE],
      },
      {
        id: 'polls',
        label: 'Run polls',
        description: 'Open a poll, close it, and withdraw it. Everybody can vote regardless.',
        permissions: [Permission.POLL_MANAGE],
      },
      {
        id: 'events',
        label: 'Manage calendar events',
        description: 'Create, edit, and cancel company events on the shared calendar.',
        permissions: [Permission.EVENT_MANAGE],
      },
    ],
  },
  {
    id: 'audit',
    label: 'Audit',
    description: 'The record of who changed what.',
    switches: [
      {
        id: 'audit-read',
        label: 'Read the audit log',
        description: 'Every recorded change, by whom and when.',
        permissions: [Permission.AUDIT_READ],
      },
    ],
  },
];

/** The current state of one person's access, as the editor reads it. */
export interface UserPermissions {
  userId: string;
  role: Role;
  /** Everything they may do right now: role defaults with overrides applied. */
  effective: Permission[];
  /** The stored exceptions. Empty for somebody on their role's defaults. */
  overrides: PermissionOverride[];
}

/**
 * One change the editor sends. `granted: null` removes the override, returning the
 * capability to whatever the role's defaults say.
 */
export interface PermissionChange {
  permission: Permission;
  granted: boolean | null;
}

export interface SetPermissionsInput {
  changes: PermissionChange[];
}
