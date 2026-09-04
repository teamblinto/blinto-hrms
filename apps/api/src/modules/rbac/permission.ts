/**
 * Fine-grained capabilities checked by {@link PermissionsGuard}.
 *
 * Controllers depend on permissions rather than roles so that adding a role, or moving a
 * capability between roles, never requires touching an endpoint. Values are namespaced
 * strings to keep audit logs readable.
 *
 * Capabilities ending in `:self` are held by every role and cover a person acting on
 * their own record; the `:any` variants are what separate HR and administrators from
 * everyone else.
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
   * Held by HR as well as administrators. Which access level the approval may grant is a
   * separate question, answered by `assignableRoles` -- so HR can admit somebody as an
   * employee or as HR, but not as an administrator.
   */
  SIGNUP_APPROVE: 'signup:approve',
  /**
   * Create an employee outright, without waiting for them to sign up.
   *
   * The other way in is {@link SIGNUP_APPROVE}, where somebody presents a Google identity
   * and is admitted. This is the reverse order: HR enters the person first and their Google
   * account attaches itself on their first sign-in, matched on the address.
   *
   * Held by HR as well as administrators, and bounded the same way every account-shaped
   * power here is -- by `assignableRoles`, so HR can create an employee or another HR user
   * but not an administrator. Without that bound this capability would be a way to mint one.
   */
  USER_CREATE: 'user:create',
  /** Change another user's profile fields. */
  USER_UPDATE_ANY: 'user:update:any',
  /**
   * Promote or demote a user, and choose the access level when approving a signup.
   *
   * Held by HR as well as administrators, but it does not say *which* levels: that is
   * `assignableRoles`, which lets HR grant up to HR and reserves ADMIN for administrators.
   * The capability alone would be the whole store, so never check it without the bound.
   */
  USER_MANAGE_ROLES: 'user:manage:roles',
  /**
   * Disable an account, or switch it back on.
   *
   * Held by HR as well as administrators, and bounded by `outranks` rather than by the
   * capability: the target's level must sit strictly below the caller's. So HR may disable
   * an employee but not another HR account, and no administrator may disable another.
   *
   * Distinct from offboarding. A disabled account is still an employee who cannot sign in
   * right now; a removed one has left. Keeping them apart is what lets somebody come back
   * from leave without their history being restored from a deletion.
   */
  USER_MANAGE_STATUS: 'user:manage:status',
  /**
   * Offboard an employee, and restore one who was offboarded by mistake.
   *
   * A soft delete: the row survives so that attendance records and leave history keep
   * meaning something, and the person simply stops appearing in the directory and stops
   * being able to sign in.
   *
   * Held by HR as well as administrators, because offboarding is HR's job. What HR may
   * not do is remove an account that outranks an employee -- that check lives in the
   * controller, where the target's role is known -- since otherwise this capability would
   * be a way for HR to disable an administrator.
   */
  USER_DELETE: 'user:delete',
  /** Issue a new temporary password for another user. */
  USER_RESET_PASSWORD: 'user:reset:password',
  /** Force-logout another user's sessions. */
  SESSION_REVOKE_ANY: 'session:revoke:any',

  /** Clock in and out, and read your own attendance. */
  ATTENDANCE_SELF: 'attendance:self',
  /**
   * See the workforce board: who is in, out, or on leave right now.
   *
   * Held by every role, because the dashboard shows it to everyone. It is an aggregate
   * view of the present moment and carries no history, which is what makes it safe to
   * give an employee -- and why it is deliberately separate from
   * {@link Permission.ATTENDANCE_READ_ANY}.
   */
  ATTENDANCE_BOARD: 'attendance:board',
  /**
   * Read another person's attendance records: their arrival times, day by day.
   *
   * HR and administrators only. This was once the same capability as the board above, and
   * because the board is shown to everyone, that made every employee able to read a
   * colleague's history. Splitting them is what closes that.
   */
  ATTENDANCE_READ_ANY: 'attendance:read:any',
  /** Correct an attendance record on someone's behalf. */
  ATTENDANCE_CORRECT: 'attendance:correct',

  /** Create, submit, and cancel your own leave requests, and read your own balance. */
  LEAVE_SELF: 'leave:self',
  /** Read anyone's leave requests and balances. */
  LEAVE_READ_ANY: 'leave:read:any',
  /** Approve or reject a pending request. */
  LEAVE_APPROVE: 'leave:approve',
  /** Grant or adjust a leave balance. */
  LEAVE_MANAGE_BALANCE: 'leave:manage:balance',
  /**
   * Record leave somebody took before this system existed.
   *
   * Administrators only, and separate from {@link LEAVE_MANAGE_BALANCE} on purpose. An
   * adjustment grants or corrects an entitlement and is HR's ordinary work; this states that
   * days were already taken, which silently reduces what somebody has left, can be derived
   * from nothing, and is not checkable against any record in the system. It belongs to one
   * desk.
   *
   * Held by administrators without being listed anywhere, because ADMIN is `ALL_PERMISSIONS`
   * and HR's set is written out explicitly -- so a capability is withheld from HR by not
   * adding it, which is the safe direction for the mistake to run in.
   */
  LEAVE_SET_OPENING_BALANCE: 'leave:set:opening-balance',
  /**
   * Set an employee's leave allowance by hand, overriding the rule that would apply.
   *
   * Administrators only, and a third thing distinct from the two either side of it. An
   * adjustment corrects an entitlement by a few days and is HR's ordinary work; an opening
   * figure states what somebody had already taken. This replaces the allowance itself -- what
   * this person is entitled to for the year, whatever the leave type says -- which is a
   * question about their terms of employment rather than about their leave.
   *
   * Withheld from HR by omission, like the opening figure: ADMIN is `ALL_PERMISSIONS` and
   * HR's set is written out by hand, so a new capability reaches the administrator alone.
   */
  LEAVE_SET_ALLOCATION: 'leave:set:allocation',

  /** Add, edit, or retire leave types. */
  CONFIG_LEAVE_TYPES: 'config:leave-types',
  /** Add, edit, or retire holidays. */
  CONFIG_HOLIDAYS: 'config:holidays',
  /** Change the attendance policy, which writes a new version. */
  CONFIG_ATTENDANCE_POLICY: 'config:attendance-policy',
  /** Add, edit, or retire departments and designations. */
  CONFIG_ORGANIZATION: 'config:organization',
  /** Change organisation-wide settings such as the timezone. */
  CONFIG_SETTINGS: 'config:settings',

  /**
   * Compose, schedule, edit, and withdraw announcements.
   *
   * Reading them needs no capability: every signed-in employee sees the broadcasts
   * addressed to them, and the audience filter is applied in the service rather than by a
   * guard, because it depends on the reader's department rather than their role.
   */
  ANNOUNCEMENT_MANAGE: 'announcement:manage',
  /**
   * Open a poll, edit one nobody has voted in yet, close it, and withdraw it.
   *
   * Reading a poll and voting in it are separate: voting is {@link POLL_VOTE}, held by every
   * role, because a poll whose audience could not answer it would measure nothing. This is
   * the capability for *asking*, and it sits with HR for the same reason announcements do.
   */
  POLL_MANAGE: 'poll:manage',
  /**
   * Cast or change your own vote.
   *
   * Held by every role, like the other `:self` capabilities. Stated rather than left implicit
   * so the endpoint says what it needs, and so withdrawing the ability to vote from a role
   * later is a change to one list rather than to a controller.
   */
  POLL_VOTE: 'poll:vote',

  /**
   * Create, edit, and cancel company events on the shared calendar.
   *
   * Public holidays are covered by CONFIG_HOLIDAYS instead, since they are a
   * configuration fact that leave counting and absence detection also read.
   */
  EVENT_MANAGE: 'event:manage',

  /** Read the audit trail. */
  AUDIT_READ: 'audit:read',
} as const;

export type Permission = (typeof Permission)[keyof typeof Permission];

export const ALL_PERMISSIONS: readonly Permission[] = Object.values(Permission);
