import {
  Column,
  CreateDateColumn,
  Entity,
  JoinTable,
  ManyToMany,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { LeaveTypeEntity } from './leave-type.entity';
import { UserEntity } from './user.entity';

/**
 * What kind of employment somebody is on: full-time, probation, intern, contractual.
 *
 * A table rather than an enum, and the requirement is explicit about why -- an organisation
 * will invent types this codebase has never heard of, and adding one must not be a migration.
 * Nothing in the application tests a type by name; every behaviour that depends on the type
 * is one of the flags below, which is what stops "Probation" being special-cased somewhere
 * and then meaning nothing when a company renames it.
 *
 * Deactivated rather than deleted, like every other piece of master data here: a former
 * employee's record still says what they were employed as.
 */
@Entity({ name: 'employee_types' })
export class EmployeeTypeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 60, unique: true })
  name!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  /**
   * Whether this kind of employment earns annual leave at all.
   *
   * False is not the same as {@link eligibleAfterPeriod}: an intern who never accrues is a
   * different arrangement from a probationer who starts accruing once probation ends, and
   * collapsing them would make one of the two unrepresentable.
   */
  @Column({ type: 'boolean', default: true })
  annualLeaveEligible!: boolean;

  /**
   * Whether annual leave starts only once the employment period has finished.
   *
   * The probation case. With this set, entitlement is counted from the day after
   * `users.employment_period_end_date` rather than from the joining date -- so somebody who
   * joins in April and finishes probation in June is entitled to the July-to-December share
   * of a year, and nothing for the months they were on probation.
   */
  @Column({ type: 'boolean', default: false })
  eligibleAfterPeriod!: boolean;

  /**
   * Whether HR must state a duration in months when putting somebody on this type.
   *
   * The duration is what lets the period end date be computed instead of typed, which is the
   * point: an end date entered by hand is an end date that can silently disagree with the
   * duration beside it.
   */
  @Column({ type: 'boolean', default: false })
  requiresDuration!: boolean;

  @Column({ type: 'int', default: 0 })
  displayOrder!: number;

  @Column({ type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  /**
   * The leave types somebody on this employment may apply for.
   *
   * **Empty means every active leave type**, which is the case for ordinary full-time staff
   * and is why the common case needs no rows at all. Listing types narrows it: a probationer
   * or an intern is given Sick Leave alone, so that is one row rather than a flag somewhere
   * saying "sick only" that would need extending the first time somebody also wanted unpaid
   * leave.
   */
  @ManyToMany(() => LeaveTypeEntity)
  @JoinTable({
    name: 'employee_type_leave_types',
    joinColumn: { name: 'employee_type_id', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'leave_type_id', referencedColumnName: 'id' },
  })
  allowedLeaveTypes!: LeaveTypeEntity[];

  @OneToMany(() => UserEntity, (user) => user.employeeType)
  users!: UserEntity[];
}
