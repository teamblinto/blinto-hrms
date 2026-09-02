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

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
