import type { LeavePolicyTier } from '@repo/types';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { LEAVE_AUTO_APPROVAL_VALUES, LeaveAutoApproval } from '../enums';

/**
 * Configurable leave categories. Never hard-code a check against one of these.
 *
 * Retired types are deactivated rather than deleted so that historical requests and
 * balances keep rendering the category they were filed under.
 */
@Entity({ name: 'leave_types' })
@Check('chk_leave_type_monthly_limit', '"monthly_limit_days" IS NULL OR "monthly_limit_days" > 0')
@Check(
  'chk_leave_type_half_day_order',
  '"half_day_funding_order" IS NULL OR "half_day_funding_order" > 0',
)
export class LeaveTypeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** Stable machine identifier, e.g. `ANNUAL`. Never shown to users. */
  @Column({ type: 'varchar', length: 40, unique: true })
  code!: string;

  @Column({ type: 'varchar', length: 100 })
  name!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'boolean', default: true })
  isPaid!: boolean;

  /** Days granted per leave year when a balance is opened for a new user. */
  @Column({ type: 'numeric', precision: 5, scale: 2, default: 0 })
  defaultDays!: string;

  /**
   * The allocation for an employee still serving a qualifying period, when it differs.
   *
   * Sick leave is the case this exists for: three days while somebody is on probation or an
   * internship, the full allowance once they are confirmed. Null -- every other type -- means
   * the type makes no distinction and {@link defaultDays} applies to everybody.
   *
   * Which employees it applies to is not decided here, and deliberately not by name: it is
   * whoever their employee type restricts to a subset of the leave types, which is the same
   * rule that limits a probationer to sick leave in the first place. One definition of "still
   * qualifying", so the allowance and the eligibility cannot come apart.
   */
  @Column({ type: 'numeric', precision: 5, scale: 2, nullable: true })
  probationDefaultDays!: string | null;

  /**
   * Reserved. Nothing enforces this yet because there is no way to attach a document, so
   * supporting evidence is optional for every leave type. Enforcement waits on a file
   * storage decision.
   */
  @Column({ type: 'boolean', default: false })
  requiresAttachment!: boolean;

  /**
   * Hex colour used by the progress bars and calendar chips. Stored because the palette
   * has to extend to leave types added after the front end ships.
   */
  @Column({ type: 'varchar', length: 7, default: '#0048b5' })
  color!: string;

  @Column({ type: 'int', default: 0 })
  displayOrder!: number;

  /**
   * Office working days that must elapse before one day of this type is earned.
   *
   * Null -- the default, and what every type had before earned leave existed -- means the
   * type is granted flat: {@link defaultDays} for the leave year, the same for everybody,
   * from the moment the balance is read. A number turns the type into an earned one:
   * nobody starts with anything and {@link LeaveAccrualProgressEntity} counts the office's
   * working days until the next one is credited.
   *
   * A column on the leave type rather than an organisation-wide setting, for the reason
   * stated at the top of this file: nothing should have to test `code` to know how a leave
   * type behaves. "Annual Leave accrues, Sick Leave does not" is then two rows, not a
   * branch in the service.
   */
  @Column({ type: 'int', nullable: true })
  accrualWorkingDays!: number | null;

  /**
   * How a request of this type is measured against the notice policy.
   *
   * The column's name predates mandatory HR approval: nothing approves itself any more, and
   * every request waits for HR whatever this says. What it still decides is the verdict --
   * `ALWAYS` is in policy however short the notice (sick leave), `BY_NOTICE` measures each
   * request against {@link policyTiers}, and `NEVER` is not assessed.
   *
   * A column rather than a check on `code`, for the reason at the top of this file: "sick
   * leave needs no notice" is a row an administrator can edit, not a branch in the service.
   */
  @Column({
    type: 'enum',
    enum: LEAVE_AUTO_APPROVAL_VALUES,
    enumName: 'leave_auto_approval_enum',
    default: LeaveAutoApproval.NEVER,
  })
  autoApproval!: LeaveAutoApproval;

  /**
   * Length bands and the notice each one requires. Only read for `BY_NOTICE`.
   *
   * JSON rather than a child table because a band has no identity of its own: nothing links
   * to one, nothing is audited against one, and the whole policy is read and written as a
   * unit every time. Casual leave is `[{"upToDays":1,"noticeDays":3},{"upToDays":2,
   * "noticeDays":10}]`, which also says that three days at a time is past every band and so
   * always needs a decision.
   */
  @Column({ type: 'jsonb', default: () => `'[]'::jsonb` })
  policyTiers!: LeavePolicyTier[];

  /**
   * The most full-day-equivalent days of this type one employee may request per calendar
   * month, or null for no monthly cap.
   *
   * Casual leave carries 2. Counted from the leave dates themselves, month by month in the
   * organisation's calendar, so it resets by itself on the first of the month with no job to
   * run. Pending requests count against it as well as approved ones, which is what stops a
   * queue of requests that would each fit on its own from exceeding it together.
   */
  @Column({ type: 'numeric', precision: 4, scale: 2, nullable: true })
  monthlyLimitDays!: string | null;

  /**
   * Where this type sits in the order a half day is paid from, or null when it neither allows
   * half-day requests nor pays for them.
   *
   * Casual leave is 1 and Annual Leave 2, which is the whole of the half-day rule: a half day
   * of either comes out of casual leave while there is half a day of it to spend, and out of
   * annual leave otherwise -- never split between them. A column rather than a check on
   * `code`, for the reason at the top of this file.
   */
  @Column({ type: 'int', nullable: true })
  halfDayFundingOrder!: number | null;

  /**
   * Whether leave of this type needs the employee's work handing over.
   *
   * Kept for configuration, but nothing reads it while handover tracking is disabled: no
   * question is asked and no points are deducted for a missing handover.
   */
  @Column({ type: 'boolean', default: true })
  requiresHandover!: boolean;

  @Column({ type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
