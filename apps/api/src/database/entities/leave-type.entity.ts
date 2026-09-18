import type { LeavePolicyTier } from '@repo/types';
import {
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
   * How a request of this type reaches a decision.
   *
   * `NEVER` is the default because it is what every type did before the notice policy
   * existed: the request goes to a manager. A type opts into approving itself by being given
   * `ALWAYS` -- sick leave, which cannot be planned around -- or `BY_NOTICE`, which measures
   * each request against {@link policyTiers}.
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
   * unit every time. Casual leave is `[{"upToDays":1,"noticeDays":3},{"upToDays":3,
   * "noticeDays":10}]`, which also says that four days at a time is past every band and so
   * always needs a decision.
   */
  @Column({ type: 'jsonb', default: () => `'[]'::jsonb` })
  policyTiers!: LeavePolicyTier[];

  /**
   * Whether leave of this type needs the employee's work handing over.
   *
   * False for sick leave, which nobody can prepare for. True everywhere else, which is what
   * puts the manager's handover question on the approved leave and what makes an unanswered
   * one cost ten points on the leave score.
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
