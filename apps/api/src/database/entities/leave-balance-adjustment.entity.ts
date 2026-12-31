import type { BalanceType, EmploymentType } from '@repo/types';
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

import { numericColumn } from './numeric-column';

/** HR changed one person's allocated days. Rows are never deleted; a removed one stays listed. */
@Entity({ name: 'leave_balance_adjustments' })
export class LeaveBalanceAdjustmentEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'varchar', length: 20 })
  categoryCode!: BalanceType;

  @Column({ type: 'numeric', precision: 5, scale: 1, transformer: numericColumn })
  beforeDays!: number;

  @Column({ type: 'numeric', precision: 5, scale: 1, transformer: numericColumn })
  afterDays!: number;

  @Column({ type: 'date' })
  startsOn!: string;

  @Column({ type: 'varchar', length: 12 })
  employmentType!: EmploymentType;

  @Column({ type: 'varchar', length: 500 })
  reason!: string;

  @Column({ type: 'uuid', nullable: true })
  changedById!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  changedAt!: Date;

  @Column({ type: 'uuid', nullable: true })
  removedById!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  removedAt!: Date | null;
}
