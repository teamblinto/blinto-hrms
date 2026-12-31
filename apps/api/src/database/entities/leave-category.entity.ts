import type { EmploymentType, LeaveCategory, LeaveType } from '@repo/types';
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { numericColumn } from './numeric-column';

/** A leave type HR can edit. `code` never changes; "Leave without pay" is not a category. */
@Entity({ name: 'leave_categories' })
export class LeaveCategoryEntity {
  @PrimaryColumn({ type: 'varchar', length: 20 })
  code!: LeaveType;

  @Column({ type: 'varchar', length: 30 })
  name!: string;

  @Column({ type: 'numeric', precision: 5, scale: 1, transformer: numericColumn })
  days!: number;

  @Column({ type: 'varchar', length: 5 })
  per!: LeaveCategory['per'];

  @Column({ type: 'varchar', length: 4 })
  count!: LeaveCategory['count'];

  @Column({ type: 'text', array: true })
  employmentTypes!: EmploymentType[];

  @Column({ type: 'int', default: 0 })
  monthsOfService!: number;

  @Column({ type: 'boolean', default: false })
  assignedOnly!: boolean;

  @Column({ type: 'boolean', default: false })
  core!: boolean;

  @Column({ type: 'boolean', default: true })
  active!: boolean;

  @Column({ type: 'int' })
  position!: number;

  @Column({ type: 'uuid', nullable: true })
  createdById!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

/** People HR added to a category. */
@Entity({ name: 'leave_category_members' })
export class LeaveCategoryMemberEntity {
  @PrimaryColumn({ type: 'varchar', length: 20 })
  categoryCode!: LeaveType;

  @PrimaryColumn({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'uuid', nullable: true })
  addedById!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  addedAt!: Date;
}

/** Every time HR gave or took a category, for the person's Inbox. */
@Entity({ name: 'leave_category_member_changes' })
export class LeaveCategoryMemberChangeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 20 })
  categoryCode!: LeaveType;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'boolean' })
  added!: boolean;

  @Column({ type: 'uuid', nullable: true })
  changedById!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  changedAt!: Date;
}
