import type { Half, LeaveStatus, LeaveType, ReviewState, Urgency } from '@repo/types';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { numericColumn } from './numeric-column';
import { UserEntity } from './user.entity';

/** SPEC §1.14. V2 columns only; dead V1 columns stay unmapped and nullable/defaulted. */
@Entity({ name: 'leave_requests' })
export class LeaveRequestEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'varchar', length: 20 })
  leaveType!: LeaveType;

  @Column({ type: 'int' })
  leaveYear!: number;

  @Column({ type: 'date' })
  startDate!: string;

  @Column({ type: 'date' })
  endDate!: string;

  @Column({ type: 'varchar', length: 2, nullable: true })
  half!: Half | null;

  @Column({ type: 'numeric', precision: 5, scale: 2, transformer: numericColumn })
  requestedDays!: number;

  @Column({ type: 'varchar', length: 10, default: 'REGULAR' })
  urgency!: Urgency;

  @Column({ type: 'text' })
  reason!: string;

  @Column({ type: 'text', nullable: true })
  handover!: string | null;

  @Column({ type: 'uuid', nullable: true })
  attachmentFileId!: string | null;

  /** Requests from before January 2027; newer certificates are the attachment. */
  @Column({ type: 'uuid', nullable: true })
  certificateFileId!: string | null;

  @Column({ type: 'varchar', length: 20 })
  status!: LeaveStatus;

  @Column({ type: 'date', nullable: true })
  appliedOn!: string | null;

  @Column({ type: 'boolean', default: false })
  autoApproved!: boolean;

  @Column({ type: 'uuid', nullable: true })
  managerId!: string | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  managerDecision!: 'APPROVED' | 'REJECTED' | null;

  @Column({ type: 'timestamptz', nullable: true })
  managerDecidedAt!: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  managerNote!: string | null;

  /** The line manager confirmed that the work is handed over. */
  @Column({ type: 'uuid', nullable: true })
  handoverConfirmedById!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  handoverConfirmedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  finalById!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  finalAt!: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  finalNote!: string | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  reviewState!: ReviewState | null;

  @Column({ type: 'uuid', nullable: true })
  rulesVersionId!: string | null;

  @Column({ type: 'uuid', nullable: true })
  excusedById!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  excusedAt!: Date | null;

  @Column({ type: 'text', nullable: true })
  excusedReason!: string | null;

  @Column({ type: 'uuid', nullable: true })
  excusedEvidenceFileId!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  withdrawnAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: UserEntity;
}
