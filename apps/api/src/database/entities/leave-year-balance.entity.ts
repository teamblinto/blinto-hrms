import type { BalanceType } from '@repo/types';
import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

import { numericColumn } from './numeric-column';

/** SPEC §1.15. Opening (2026, from V1) and carry-forward rows; unique per (user, year, type). */
@Entity({ name: 'leave_year_balances' })
export class LeaveYearBalanceEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'int' })
  leaveYear!: number;

  @Column({ type: 'varchar', length: 20 })
  leaveType!: BalanceType;

  /** Null = use the current rules. */
  @Column({ type: 'numeric', precision: 6, scale: 2, nullable: true, transformer: numericColumn })
  entitledDays!: number | null;

  @Column({ type: 'numeric', precision: 6, scale: 2, default: 0, transformer: numericColumn })
  openingUsedDays!: number;

  @Column({ type: 'numeric', precision: 6, scale: 2, default: 0, transformer: numericColumn })
  carriedDays!: number;

  @Column({ type: 'varchar', length: 12 })
  source!: 'V1_OPENING' | 'ROLLOVER';

  @Column({ type: 'timestamptz' })
  computedAt!: Date;
}
