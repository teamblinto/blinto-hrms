import type { EmploymentType } from '@repo/types';
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** SPEC §1.4. One row per employment type change; trial periods are derived from these. */
@Entity({ name: 'employment_type_changes' })
export class EmploymentTypeChangeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'varchar', length: 12 })
  fromType!: EmploymentType;

  @Column({ type: 'varchar', length: 12 })
  toType!: EmploymentType;

  @Column({ type: 'date' })
  previousSince!: string;

  @Column({ type: 'date', nullable: true })
  previousEndsOn!: string | null;

  @Column({ type: 'uuid', nullable: true })
  changedById!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  changedAt!: Date;

  @Column({ type: 'date' })
  effectiveOn!: string;
}
