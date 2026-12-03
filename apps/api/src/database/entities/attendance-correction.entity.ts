import type { CorrectionKind, CorrectionStatus } from '@repo/types';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { UserEntity } from './user.entity';

/** SPEC §1.9. One request per person per day, ever. */
@Entity({ name: 'attendance_corrections' })
export class AttendanceCorrectionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'date' })
  attendanceDate!: string;

  @Column({ type: 'varchar', length: 10 })
  kind!: CorrectionKind;

  @Column({ type: 'smallint', nullable: true })
  requestedInMinute!: number | null;

  @Column({ type: 'smallint', nullable: true })
  requestedOutMinute!: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  recordedInAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  recordedOutAt!: Date | null;

  @Column({ type: 'varchar', length: 500 })
  reason!: string;

  @Column({ type: 'uuid', nullable: true })
  evidenceFileId!: string | null;

  @Column({ type: 'varchar', length: 10, default: 'PENDING' })
  status!: CorrectionStatus;

  @Column({ type: 'boolean', default: false })
  approvedAsException!: boolean;

  @Column({ type: 'uuid', nullable: true })
  decidedById!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt!: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  decisionNote!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: UserEntity;
}
