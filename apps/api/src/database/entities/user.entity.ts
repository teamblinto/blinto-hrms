import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { Role, ROLE_VALUES, UserStatus, USER_STATUS_VALUES } from '../enums';
import { AttendancePolicyEntity } from './attendance-policy.entity';
import { DepartmentEntity } from './department.entity';
import { EmployeeTypeEntity } from './employee-type.entity';
import { DesignationEntity } from './designation.entity';
import { SessionEntity } from './session.entity';
import { TeamEntity } from './team.entity';
import { UserPermissionOverrideEntity } from './user-permission-override.entity';

/**
 * Every person who can sign in. There is no separate employee table: an employee, an HR
 * user, and an administrator are the same record with a different {@link Role}.
 *
 * Rows arrive by self-signup through Google and start `PENDING`: they hold an identity and
 * nothing else -- no employee code, no role that means anything, no password. An
 * administrator or HR turns one into a real account by approving it, which is where the
 * role, department, designation and code are decided. Rejection deletes the row outright,
 * which is safe precisely because a pending row owns no history.
 *
 * The one exception is the seeded administrator, who is created with a password so there
 * is somebody to approve the first signup.
 */
@Entity({ name: 'users' })
@Index(['role'])
@Index(['departmentId'])
@Index(['teamId'])
@Index(['managerUserId'])
// A unique index rather than a unique constraint, because PostgreSQL allows any number of
// NULLs in one: the accounts still waiting for an identifier must not collide with each other.
@Index('uq_users_employee_id', ['employeeId'], { unique: true })
export class UserEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /**
   * Human-facing identifier, generated as prefix + sequence (`BLT-0001`). Stored without
   * the leading `#`, which the interface adds for readability.
   *
   * Null until approval. A signup that is never approved must not consume a number, or the
   * sequence would develop gaps that look like deleted employees.
   */
  @Column({ type: 'varchar', length: 30, unique: true, nullable: true })
  employeeCode!: string | null;

  /**
   * The identifier the company itself uses for this person, as HR typed it.
   *
   * Distinct from all three of the other identifiers on this row, and the difference is worth
   * stating because they are easy to confuse:
   *
   * - {@link id} is the database key. Never shown to anybody.
   * - {@link employeeCode} is generated from a sequence (`BLT-0007`). Guaranteed present and
   *   unique for every approved account, which is why audit entries and offboarding records
   *   keep using it -- but it is not what the company calls anybody, so it is no longer
   *   displayed.
   * - This is what the company calls them, and the application never invents it. HR enters it
   *   when onboarding, by either route in, and it is what every screen shows.
   *
   * Nullable because every account that predates the field has no correct value to guess at.
   * Those show a dash until HR fills them in; they are not silently given their generated
   * code, because a number nobody chose masquerading as the company's own is worse than an
   * obvious gap.
   */
  @Column({ type: 'varchar', length: 30, nullable: true })
  employeeId!: string | null;

  /**
   * Always persisted lowercase and trimmed, which makes the unique index
   * case-insensitive without needing a functional index.
   */
  @Column({ type: 'varchar', length: 255, unique: true })
  email!: string;

  /**
   * Null for an account that has only ever signed in through Google.
   *
   * Setting one is optional and entirely the user's choice; it adds a second way in
   * rather than replacing the first.
   */
  @Column({ type: 'varchar', length: 255, nullable: true })
  passwordHash!: string | null;

  /**
   * Google's subject claim -- the stable per-account identifier.
   *
   * Sign-in matches on this rather than the email address, because a Workspace address can
   * be renamed while `sub` never changes. Matching on email alone would turn a rename into
   * a duplicate account and orphan the person's history.
   */
  @Column({ type: 'varchar', length: 255, unique: true, nullable: true })
  googleSub!: string | null;

  @Column({ type: 'varchar', length: 100 })
  firstName!: string;

  @Column({ type: 'varchar', length: 100 })
  lastName!: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone!: string | null;

  /**
   * Optional profile photo, held as an absolute URL.
   *
   * Nothing in the application uploads or stores an image: the value is expected to come
   * from an external identity provider, so a user without one simply renders as initials.
   */
  @Column({ type: 'varchar', length: 500, nullable: true })
  avatarUrl!: string | null;

  @Column({ type: 'date', nullable: true })
  joinedOn!: string | null;

  /**
   * What kind of employment this is: full-time, probation, intern, and whatever else the
   * organisation has defined.
   *
   * Decides annual leave entitlement, and which leave types can be applied for at all.
   * Nullable because every account predating the field has one, and because a type can be
   * retired without stranding the people who were on it.
   */
  @Column({ type: 'uuid', nullable: true })
  employeeTypeId!: string | null;

  /**
   * How long the probation, internship, or contract runs, in whole months.
   *
   * Required by types that say so, and the reason it is months rather than an end date is
   * that a duration and an end date entered separately can disagree. Only one of them is
   * typed; {@link employmentPeriodEndDate} is worked out from it.
   */
  @Column({ type: 'int', nullable: true })
  employmentDurationMonths!: number | null;

  /** Normally the joining date. Kept separately so a period can start later than the job. */
  @Column({ type: 'date', nullable: true })
  employmentPeriodStartDate!: string | null;

  /**
   * The last day of the probation, internship, or contract. Computed, never typed.
   *
   * Three months from 1 April is 30 June, not 1 July -- the period ends the day before the
   * same date recurs. Annual leave eligibility then begins the day after this one.
   */
  @Column({ type: 'date', nullable: true })
  employmentPeriodEndDate!: string | null;

  /**
   * The day annual leave starts counting from. Null when this employment carries none.
   *
   * Stored rather than derived, and that is the whole point of it. Derived from the current
   * type it would read correctly until somebody changed type, and then be wrong in the one
   * direction that matters: an intern promoted to Full-Time would suddenly count from their
   * joining date, granting a year of leave for months the internship carried none.
   *
   * The answer depends on employment that has already ended and this row no longer describes,
   * so it is moved forward at each transition instead -- set to the joining date for somebody
   * hired permanently, to the end of a probation for somebody who served one, and left where
   * it is when a period finishes and a permanent type takes over.
   */
  @Column({ type: 'date', nullable: true })
  annualLeaveEligibleFrom!: string | null;

  /**
   * The Telegram chat this person's reminders are sent to, or null when they have not
   * connected one.
   *
   * A chat id rather than a username: usernames are optional on Telegram, changeable by
   * their owner, and cannot be messaged by a bot at all. The id is what the API accepts, and
   * a bot only learns it once the person has messaged the bot -- which is the whole reason
   * linking is a deliberate step and not something HR can fill in.
   *
   * Its presence is the opt-in. Nobody is messaged without a chat id here, and disconnecting
   * clears it, so there is no separate preference to keep in step with it. Unique, because
   * one Telegram account belonging to two employees would send both people's reminders to
   * one phone.
   *
   * Text, not a number. Telegram's ids exceed the safe integer range for channels and are
   * documented as being allowed to grow, and nothing here does arithmetic on one.
   */
  @Column({ type: 'varchar', length: 32, nullable: true, unique: true })
  telegramChatId!: string | null;

  /** For showing them which account is connected. Display only; may be null on Telegram. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  telegramUsername!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  telegramLinkedAt!: Date | null;

  /** Access level. Distinct from {@link designation}, which is the job title. */
  @Column({ type: 'enum', enum: ROLE_VALUES, enumName: 'users_role_enum', default: Role.EMPLOYEE })
  role!: Role;

  @Column({
    type: 'enum',
    enum: USER_STATUS_VALUES,
    enumName: 'users_status_enum',
    default: UserStatus.ACTIVE,
  })
  status!: UserStatus;

  @Column({ type: 'uuid', nullable: true })
  departmentId!: string | null;

  @Column({ type: 'uuid', nullable: true })
  designationId!: string | null;

  /**
   * The team this person belonged to, from the arrangement managers replaced.
   *
   * Nothing reads it. Kept because the rows are somebody's work and the column costs nothing;
   * {@link managerUserId} is what decides anything now.
   *
   * @deprecated Superseded by {@link managerUserId}.
   */
  @Column({ type: 'uuid', nullable: true })
  teamId!: string | null;

  /**
   * Who signs off this person's leave.
   *
   * One column on the person rather than a container they belong to, which is what lets one
   * manager hold any number of reports without anybody creating a team for them, and makes
   * moving somebody an edit to their own record rather than to two others.
   *
   * May point at this row: somebody set as their own manager approves their own leave, which
   * is how the people nobody sits above are recorded. Null is the ordinary state for most of
   * an organisation and is not a gap to be filled -- it means HR decides, which is what
   * happens for anybody with no manager named.
   */
  @Column({ type: 'uuid', nullable: true })
  managerUserId!: string | null;

  /** Null means the organisation's default policy applies. */
  @Column({ type: 'uuid', nullable: true })
  attendancePolicyId!: string | null;

  /**
   * Forces a password change at next sign-in.
   *
   * Only the seeded administrator is created this way: its password comes from an
   * environment variable that has been sitting in a file, so it has to be replaced by
   * something only the holder knows. Self-signed-up accounts never set this -- they have no
   * password to be compromised in the first place.
   */
  @Column({ type: 'boolean', default: false })
  mustChangePassword!: boolean;

  /** Who approved the signup, and when. Null while pending, and for the seeded admin. */
  @Column({ type: 'uuid', nullable: true })
  approvedById!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  approvedAt!: Date | null;

  @Column({ type: 'int', default: 0 })
  failedLoginAttempts!: number;

  @Column({ type: 'timestamptz', nullable: true })
  lockedUntil!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastLoginAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  /** Soft delete. Attendance and leave history must outlive an offboarded employee. */
  @DeleteDateColumn({ type: 'timestamptz', nullable: true })
  deletedAt!: Date | null;

  @ManyToOne(() => DepartmentEntity, (department) => department.users, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'department_id' })
  department!: DepartmentEntity | null;

  @ManyToOne(() => DesignationEntity, (designation) => designation.users, {
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'designation_id' })
  designation!: DesignationEntity | null;

  @ManyToOne(() => AttendancePolicyEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'attendance_policy_id' })
  attendancePolicy!: AttendancePolicyEntity | null;

  @ManyToOne(() => EmployeeTypeEntity, (type) => type.users, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'employee_type_id' })
  employeeType!: EmployeeTypeEntity | null;

  @ManyToOne(() => TeamEntity, (team) => team.members, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'team_id' })
  team!: TeamEntity | null;

  @ManyToOne(() => UserEntity, (user) => user.reports, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'manager_user_id' })
  manager!: UserEntity | null;

  /**
   * The people who report to this person.
   *
   * Loaded with the session principal, because managing anybody confers
   * `leave:approve:reports` and a capability resolved from a stale copy of the reporting line
   * would be a queue that outlives the appointment. Optional because most loads do not ask
   * for it, and a missing relation has to mean "manages nobody" rather than crash.
   */
  @OneToMany(() => UserEntity, (user) => user.manager)
  reports?: UserEntity[];

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'approved_by_id' })
  approvedBy!: UserEntity | null;

  @OneToMany(() => SessionEntity, (session) => session.user)
  sessions!: SessionEntity[];

  /**
   * The exceptions to this role's defaults. Optional because most loads do not ask for it,
   * and a missing relation means "on the defaults", which is what most people are.
   */
  @OneToMany(() => UserPermissionOverrideEntity, (override) => override.user)
  permissionOverrides?: UserPermissionOverrideEntity[];
}

/** Alias kept so call sites read as domain code rather than persistence code. */
export type User = UserEntity;
