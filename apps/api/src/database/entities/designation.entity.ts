import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { UserEntity } from './user.entity';

/**
 * Job titles -- "UI/UX Designer", "Senior Developer".
 *
 * A table rather than free text because the designs present it as a dropdown on both the
 * Add Employee and Profile forms, and because it is rendered beside a person's name on
 * nearly every screen. Note this is the *designation*, entirely separate from
 * `users.role`, which is the access level.
 */
@Entity({ name: 'designations' })
export class DesignationEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 100, unique: true })
  name!: string;

  @Column({ type: 'boolean', default: true })
  isActive!: boolean;

  @Column({ type: 'int', default: 0 })
  displayOrder!: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  @OneToMany(() => UserEntity, (user) => user.designation)
  users!: UserEntity[];
}
