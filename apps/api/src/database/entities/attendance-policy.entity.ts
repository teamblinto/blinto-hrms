import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { AttendancePolicyVersionEntity } from './attendance-policy-version.entity';

/**
 * A named set of attendance rules. Carries identity only -- every rule that could change
 * over time lives on {@link AttendancePolicyVersionEntity}.
 *
 * One default policy covers the whole organisation today; the table exists so a second
 * shift or a department-specific schedule needs no migration.
 */
@Entity({ name: 'attendance_policies' })
export class AttendancePolicyEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 100, unique: true })
  name!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  /** Applied to any user with no explicit policy. Exactly one row should hold this. */
  @Column({ type: 'boolean', default: false })
  isDefault!: boolean;

  @Column({ type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  @OneToMany(() => AttendancePolicyVersionEntity, (version) => version.policy)
  versions!: AttendancePolicyVersionEntity[];
}
