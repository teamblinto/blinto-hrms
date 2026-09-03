import { Check, Column, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

import { LEAVE_ROUNDING_POLICY_VALUES, LeaveRoundingPolicy } from '../enums';

/**
 * Single-row table holding organisation-wide configuration.
 *
 * The timezone lives here rather than on the attendance policy because it decides what
 * "today" means for every module -- attendance business dates, leave day counting, the
 * calendar -- not just for clock-in classification.
 */
@Entity({ name: 'organization_settings' })
@Check('chk_leave_year_start_month', '"leave_year_start_month" BETWEEN 1 AND 12')
export class OrganizationSettingsEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 200 })
  organizationName!: string;

  /** IANA identifier, e.g. `Asia/Dhaka`. Never hard-coded in business logic. */
  @Column({ type: 'varchar', length: 64, default: 'Asia/Dhaka' })
  timezone!: string;

  /**
   * Prefix for generated employee codes. The `#` seen in the interface is display-only.
   *
   * The number itself comes from the `employee_code_seq` PostgreSQL sequence rather than
   * a column here: a counter would have to be read and written by the application, and
   * two administrators adding an employee at the same moment would both read the same
   * value. A sequence hands out each number exactly once without any locking.
   */
  @Column({ type: 'varchar', length: 10, default: 'BLT' })
  employeeCodePrefix!: string;

  /**
   * Month the leave year starts in, 1-12. Defaults to January, so a leave year runs
   * 1 January - 31 December. A fiscal year becomes a settings change, not a migration.
   */
  @Column({ type: 'smallint', default: 1 })
  leaveYearStartMonth!: number;

  @Column({ type: 'varchar', length: 3, default: 'BDT' })
  currencyCode!: string;

  /**
   * What to do with the fraction when eligible working days do not divide evenly by the
   * leave cycle.
   *
   * Organisation-wide rather than per leave type: it is a rounding convention, and having
   * two leave types round differently would be a difference nobody could explain to the
   * employee holding both. Stored rather than assumed, because 17.14 becoming 17 or 18 is
   * worth real money and is the organisation's decision.
   */
  @Column({
    type: 'enum',
    enum: LEAVE_ROUNDING_POLICY_VALUES,
    enumName: 'leave_rounding_policy_enum',
    default: LeaveRoundingPolicy.FLOOR,
  })
  leaveRoundingPolicy!: LeaveRoundingPolicy;

  /**
   * Whether the shift reminders go out at all.
   *
   * One switch for the whole feature rather than one per kind of reminder. The four are a
   * single arrangement -- clock in, you did not clock in, clock out, you did not clock out --
   * and an organisation that wants three of them has a different problem than a settings
   * screen can solve. What it does need to be is switchable: the reminders reach people on
   * their phones, and a bad shift time or a mistaken holiday would otherwise be untellable
   * until somebody redeployed.
   */
  @Column({ type: 'boolean', default: true })
  remindersEnabled!: boolean;

  /**
   * Minutes after the shift starts before somebody who has not clocked in is chased.
   *
   * Stored rather than fixed at thirty because it is a judgement about the office, not about
   * the software: an organisation with a fifteen-minute grace period wants the nudge sooner
   * than one that expects the commute to vary by an hour. It is deliberately independent of
   * the policy's own grace window -- being told you have not clocked in is a favour, and the
   * moment it stops being useful is not the moment lateness begins.
   */
  @Column({ type: 'smallint', default: 30 })
  clockInReminderMinutes!: number;

  /** The same, after the shift ends, for a session still left open. */
  @Column({ type: 'smallint', default: 30 })
  clockOutReminderMinutes!: number;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
