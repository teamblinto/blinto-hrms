/**
 * Authentication, authorization, and identity contracts shared between the API and
 * clients.
 *
 * These are type-only. Runtime values such as the entity enums stay inside the API and are
 * checked against these types at compile time. The one exception is the permission
 * catalogue in `permissions.ts`, which both the server and the client have to read as a
 * value; the package is built as ESM and CommonJS side by side so that either can.
 *
 * Identity lives here rather than in `hrms.ts` because attendance and leave both refer
 * to a person, while nothing here needs to know what a leave request is.
 */

import type { Permission } from './permissions';

export type Role = 'ADMIN' | 'HR' | 'EMPLOYEE';

/**
 * `PENDING` is a Google signup nobody has decided on yet. Such an account can be looked at
 * by an approver and by nothing else -- it holds no session, so it never appears as the
 * caller of a request.
 */
export type UserStatus = 'PENDING' | 'ACTIVE' | 'SUSPENDED';

/**
 * A person as rendered in a list, a table row, or beside an avatar.
 *
 * `designation` is the job title -- "UI/UX Designer" -- and is unrelated to {@link Role},
 * which is the access level. The designs label the job title "Role", which is why the
 * two are kept visibly distinct here.
 */
export interface PersonSummary {
  id: string;
  /** Null while a signup is pending: the number is issued on approval, not on arrival. */
  /**
   * The company's own identifier for this person, entered by HR. What screens display.
   *
   * Null on an account created before the field existed, and on a signup nobody has approved
   * yet. A screen shows a dash rather than falling back to {@link employeeCode}: a generated
   * number presented as the company's own is worse than a visible gap.
   */
  employeeId: string | null;
  /**
   * Generated from a sequence (`BLT-0007`). Retained because it is guaranteed present and
   * unique for every approved account, and referenced by audit and offboarding records -- but
   * deliberately not displayed. Use {@link employeeId} for anything a person reads.
   */
  employeeCode: string | null;
  firstName: string;
  lastName: string;
  fullName: string;
  designation: string | null;
  department: string | null;
  avatarUrl: string | null;
}

/** The authenticated principal as returned to clients. Never includes credentials. */
/** Sent to delete a removed employee for good. */
export interface PurgeEmployeeInput {
  /** The employee's full name, typed out, so a stray click or script cannot do this. */
  confirmName: string;
}

/** What a permanent deletion did. */
export interface PurgeEmployeeResult {
  id: string;
  fullName: string;
  /** Announcements, events and polls they wrote, now credited to whoever deleted them. */
  reassigned: { announcements: number; events: number; polls: number };
}

export interface AuthenticatedUser extends PersonSummary {
  email: string;
  phone: string | null;
  role: Role;
  status: UserStatus;
  departmentId: string | null;
  designationId: string | null;
  /**
   * Who signs off this person's leave, or null when nobody has been named and it falls to HR.
   *
   * Carried on the profile because it is the answer to "who do I ask", which is a question
   * every employee has and which nothing else on the record answers. Equal to their own id
   * for somebody set as their own manager.
   */
  managerUserId: string | null;
  /** The manager's name, for the screens that show the reporting line without a second call. */
  managerName: string | null;
  joinedOn: string | null;
  /** The kind of employment. Decides annual leave, and which leave can be applied for. */
  employeeTypeId: string | null;
  employeeTypeName: string | null;
  /** Months of probation, internship, or contract. Null when the type needs none. */
  employmentDurationMonths: number | null;
  /**
   * Last day of that period.
   *
   * Computed from the joining date and the duration for a type that has one, so the two
   * cannot disagree -- only the duration is typed. For a permanent type there is no duration
   * to compute from, and this is the day HR states a probation ended: the case of an
   * organisation entering staff who served theirs before this system existed.
   */
  employmentPeriodEndDate: string | null;
  /**
   * The day annual leave starts counting from, or null when this employment earns none.
   *
   * Derived on the server from the type and the period, and published because it is the
   * answer HR is actually checking after recording somebody's history -- the entitlement is
   * counted in office working days from this date, so a wrong one is a wrong balance. Equal
   * to the joining date for somebody permanent from day one, and to the period end for
   * anybody who served a probation or an internship first.
   */
  annualLeaveEligibleFrom: string | null;
  /**
   * Whether shift reminders reach this person on Telegram.
   *
   * The chat id itself is deliberately not published: it is of no use to any screen, and it
   * is the address somebody's phone notifications are delivered to. What the profile needs
   * is whether a chat is connected and which account it is, which is these two.
   */
  telegramLinked: boolean;
  /** The connected account's @username, when Telegram exposes one. Display only. */
  telegramUsername: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  /** Shift start from the attendance policy in force, e.g. "08:30". */
  shiftStartTime: string | null;
  /**
   * True only for the seeded administrator, until the password from the environment file
   * has been replaced.
   */
  mustChangePassword: boolean;
  /**
   * Whether a password has ever been set. False for an account that has only signed in
   * through Google, which is what the profile screen reads to offer "set" rather than
   * "change".
   */
  hasPassword: boolean;
  /** Whether a Google account is linked. Both can be true; at least one always is. */
  hasGoogle: boolean;
  /**
   * When this employee was offboarded, or null while they still work here.
   *
   * A soft delete, so the row outlives the employment: attendance records and leave
   * history refer to it, and removing it would either fail on those references or change
   * what a month that has already been reported on looks like.
   *
   * Carried on the profile rather than inferred from a status, because the two answer
   * different questions -- a suspended account is still an employee, and a removed one is
   * not -- and a single field could not be both at once.
   */
  deletedAt: string | null;
}

/** The same shape, named for the context it is read in. */
export type EmployeeProfile = AuthenticatedUser;

/** Returned once when an administrator resets somebody's password. */
export interface ProvisionedCredentials {
  employee: EmployeeProfile;
  /** Shown exactly once and never retrievable again. */
  temporaryPassword: string;
}

/**
 * What Google sign-in returns when the account is not usable yet.
 *
 * A pending account is given no session at all, so this is the whole response: there is
 * nothing to render but a message, and no token the client could misuse into the app.
 */
export interface PendingApprovalResponse {
  status: 'PENDING_APPROVAL';
  email: string;
  fullName: string;
}

/** Google sign-in either seats you or tells you to wait. */
export type GoogleSignInResponse = AuthSessionResponse | PendingApprovalResponse;

/** A signup waiting on a decision, as shown in the approvals queue. */
export interface PendingSignup {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  fullName: string;
  avatarUrl: string | null;
  /** When they signed up -- how long the queue has kept them waiting. */
  createdAt: string;
}

/**
 * Onboarding somebody from the HR portal, before they have ever signed in.
 *
 * The other way an account appears is {@link ApproveSignupInput}, where the person arrives
 * first and is admitted. Here it is the reverse: the record exists first and the Google
 * identity attaches on first sign-in, matched on `email` -- so the address has to be the one
 * their Google account actually uses.
 *
 * No password and no avatar. Google supplies the credential and the photo, and neither is
 * anything for HR to type.
 */
export interface CreateEmployeeInput {
  /** The kind of employment. Required: annual leave cannot be computed without it. */
  employeeTypeId: string;
  /** Months of probation, internship, or contract. Required by the types that say so. */
  employmentDurationMonths?: number;
  /**
   * The day a probation or internship ended, for somebody who served one before this system
   * existed. Only read for a permanent type, which derives no period of its own.
   */
  employmentPeriodEndDate?: string;
  firstName: string;
  lastName: string;
  email: string;
  /** The company's own identifier for this person. Required, and unique across staff. */
  employeeId: string;
  /** Required: earned leave counts office working days from this date. */
  joinedOn: string;
  role?: Role;
  phone?: string;
  departmentId?: string;
  designationId?: string;
}

/** The decision an approver makes, which is also where the account is configured. */
export interface ApproveSignupInput {
  /** The company's own identifier for this person. Required, and unique across staff. */
  employeeId: string;
  /** The kind of employment. Required: annual leave cannot be computed without it. */
  employeeTypeId: string;
  /** Months of probation, internship, or contract. Required by the types that say so. */
  employmentDurationMonths?: number;
  /**
   * The day a probation or internship ended, for somebody who served one before this system
   * existed. Only read for a permanent type, which derives no period of its own.
   */
  employmentPeriodEndDate?: string;

  role: Role;
  departmentId: string | null;
  designationId: string | null;
  /**
   * Required, unlike the two fields above.
   *
   * Earned leave is counted from this date, so an account approved without one would accrue
   * nothing and look broken rather than look unconfigured. It is the one thing an approver
   * cannot postpone.
   */
  joinedOn: string;
}

/**
 * Tokens travel in `httpOnly` cookies, so the body carries only the profile plus the
 * access-token lifetime, which lets a client schedule a refresh before expiry.
 */
export interface AuthSessionResponse {
  user: SessionUser;
  expiresIn: number;
}

/**
 * The signed-in person, as `/auth/me` and the sign-in responses describe them.
 *
 * The profile plus what they may do. Permissions ride on the session rather than on every
 * `AuthenticatedUser` because they are the one thing the client needs about *itself* on
 * every screen, and the one thing it does not need about everybody in a directory listing.
 * They are effective permissions -- the role's defaults with any per-person overrides
 * applied -- so a client never has to know the rule that combined them.
 */
export interface SessionUser extends AuthenticatedUser {
  permissions: Permission[];
}

export interface LogoutResponse {
  success: true;
  revokedSessions: number;
}

export interface PaginatedResponse<TItem> {
  items: TItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/** Uniform error body emitted by the global exception filter. */
export interface ApiErrorResponse {
  statusCode: number;
  code: string;
  message: string;
  path: string;
  timestamp: string;
  requestId?: string;
  details?: Record<string, string[]>;
}
