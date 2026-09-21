import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import {
  LEAVE_POLICY_VERDICT_VALUES,
  LEAVE_REQUEST_STATUS_VALUES,
  LEAVE_URGENCY_VALUES,
  LeavePolicyVerdict,
  LeaveProposalKind,
  LeaveRequestStatus,
  LeaveUrgency,
} from '../enums';
import { LeaveRequestDayEntity } from './leave-request-day.entity';
import { LeaveTypeEntity } from './leave-type.entity';
import { UserEntity } from './user.entity';

/**
 * One application for leave.
 *
 * There is no assigned approver: any HR user or administrator may act on a pending
 * request, so the reviewer is only known once a decision is made. A single `reviewedAt`
 * rather than separate approved and rejected timestamps makes the contradictory state of
 * both being set unrepresentable.
 *
 * `startDate` and `endDate` are the calendar span the employee asked for, while
 * `requestedDays` counts only the working days inside it, which is why the interface can
 * say "5 Days (July 01 - July 07)". The individual dates live in
 * {@link LeaveRequestDayEntity}.
 */
@Entity({ name: 'leave_requests' })
@Check('chk_leave_request_range', '"end_date" >= "start_date"')
@Check('chk_leave_request_days', '"requested_days" >= 0')
@Index(['userId', 'status'])
@Index(['status'])
// The cancellation queue reads "asked for, not yet decided", so that pair is the index.
@Index('idx_leave_request_cancellation', ['cancellationRequestedAt', 'cancellationReviewedAt'])
@Index(['startDate', 'endDate'])
export class LeaveRequestEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'uuid' })
  leaveTypeId!: string;

  /**
   * The leave year the days are charged to.
   *
   * A single value is enough because a request may not span two leave years: one that
   * would, such as 28 December to 3 January, is refused and filed as two requests. That
   * keeps every request chargeable to exactly one balance, which is what makes a balance
   * reconstructable from the ledger without splitting requests across years.
   */
  @Column({ type: 'int' })
  leaveYear!: number;

  @Column({ type: 'date' })
  startDate!: string;

  @Column({ type: 'date' })
  endDate!: string;

  /** Sum of the day fractions actually charged against the balance. */
  @Column({ type: 'numeric', precision: 5, scale: 2 })
  requestedDays!: string;

  /**
   * Both values follow the same approval path; urgency only decides how prominently the
   * request is surfaced in the HR queue.
   */
  @Column({
    type: 'enum',
    enum: LEAVE_URGENCY_VALUES,
    enumName: 'leave_urgency_enum',
    default: LeaveUrgency.REGULAR,
  })
  urgency!: LeaveUrgency;

  @Column({ type: 'text' })
  reason!: string;

  @Column({
    type: 'enum',
    enum: LEAVE_REQUEST_STATUS_VALUES,
    enumName: 'leave_request_status_enum',
    default: LeaveRequestStatus.DRAFT,
  })
  status!: LeaveRequestStatus;

  /** Set when the draft is submitted, which is when the balance is reserved. */
  @Column({ type: 'timestamptz', nullable: true })
  appliedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  reviewedById!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt!: Date | null;

  /** Optional when approving, required when rejecting. Matches the 200-character field. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  reviewComment!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  /*
   * Cancelling approved leave is a request, not an act.
   *
   * The status stays `APPROVED` while one is outstanding, because that is what the leave
   * still is: its days are still spent, it still shows on the calendar, and the person is
   * still away. Everything that asks "is this leave approved" therefore keeps working
   * without knowing this exists, and the state a client reads is derived from these columns.
   */

  /** When the employee asked to cancel. Null when nobody has asked. */
  @Column({ type: 'timestamptz', nullable: true })
  cancellationRequestedAt!: Date | null;

  /** Why, in their words. Optional -- giving days back rarely needs justifying. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  cancellationReason!: string | null;

  @Column({ type: 'uuid', nullable: true })
  cancellationReviewedById!: string | null;

  /**
   * When HR decided. Null alongside a request means it is still waiting.
   *
   * A refusal leaves the row approved with all three review fields set, which is how the
   * employee can be shown that they asked and were told no. Asking again overwrites them; the
   * audit trail is what keeps the history of every attempt.
   */
  @Column({ type: 'timestamptz', nullable: true })
  cancellationReviewedAt!: Date | null;

  /** Optional when allowing the cancellation, required when refusing it. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  cancellationReviewComment!: string | null;

  /**
   * Where the request stood against its leave type's notice policy when it was filed.
   *
   * Frozen rather than recomputed on read, and that is the point: it is a statement about
   * what the employee did with the rules in force at the time. Widening the casual-leave
   * bands in March must not retroactively turn February's late requests into good ones, nor
   * refund the ten points they cost.
   */
  @Column({
    type: 'enum',
    enum: LEAVE_POLICY_VERDICT_VALUES,
    enumName: 'leave_policy_verdict_enum',
    default: LeavePolicyVerdict.NOT_ASSESSED,
  })
  policyVerdict!: LeavePolicyVerdict;

  /** Which rule was missed, in the sentence the employee is shown. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  outOfPolicyReason!: string | null;

  /** Whether the policy approved it rather than a person. `reviewedById` stays null. */
  @Column({ type: 'boolean', default: false })
  autoApproved!: boolean;

  /**
   * Filed before the notice policy existed, and so outside the leave score.
   *
   * Set once, by the migration that introduced the policy, on every request that already
   * existed. Nothing sets it afterwards: the policy is for future requests, and this is how
   * the score knows which those are without a cutoff date that would differ per deployment.
   */
  @Column({ type: 'boolean', default: false })
  policyExempt!: boolean;

  /*
   * The handover, and the manager's proposed change.
   *
   * Both are columns here rather than child tables, matching the cancellation above: neither
   * has an identity anything links to, and both are one current answer plus who gave it. The
   * audit trail keeps every earlier answer.
   */

  /**
   * Whether the work was handed over, as the manager recorded it.
   *
   * False until a manager says otherwise, deliberately: the question is asked of the manager
   * and "nobody has confirmed the work was covered" is the honest reading of an unanswered
   * one. It costs ten points on the leave score for as long as it stands, and a manager can
   * change it at any time, which is what makes that recoverable.
   */
  @Column({ type: 'boolean', default: false })
  handoverDone!: boolean;

  @Column({ type: 'uuid', nullable: true })
  handoverMarkedById!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  handoverMarkedAt!: Date | null;

  /**
   * What the manager asked for: `CHANGE` (the dates below) or `CANCEL` (no dates; the note
   * is the reason). Null when nobody has asked for anything.
   */
  @Column({ type: 'varchar', length: 10, nullable: true })
  proposalKind!: LeaveProposalKind | null;

  /** The dates the manager suggested instead. Null on a cancellation, or when nobody has asked. */
  @Column({ type: 'date', nullable: true })
  proposedStartDate!: string | null;

  @Column({ type: 'date', nullable: true })
  proposedEndDate!: string | null;

  /** Why the manager is asking. Optional for a change of dates, required for a cancellation. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  proposedNote!: string | null;

  @Column({ type: 'uuid', nullable: true })
  proposedById!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  proposedAt!: Date | null;

  /** When the employee answered. Null alongside a proposal means it is still waiting. */
  @Column({ type: 'timestamptz', nullable: true })
  proposalDecidedAt!: Date | null;

  /** The employee's answer. Null until they give one. */
  @Column({ type: 'boolean', nullable: true })
  proposalAccepted!: boolean | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: UserEntity;

  @ManyToOne(() => LeaveTypeEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'leave_type_id' })
  leaveType!: LeaveTypeEntity;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'reviewed_by_id' })
  reviewedBy!: UserEntity | null;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'cancellation_reviewed_by_id' })
  cancellationReviewedBy!: UserEntity | null;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'handover_marked_by_id' })
  handoverMarkedBy!: UserEntity | null;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'proposed_by_id' })
  proposedBy!: UserEntity | null;

  @OneToMany(() => LeaveRequestDayEntity, (day) => day.leaveRequest)
  days!: LeaveRequestDayEntity[];
}
