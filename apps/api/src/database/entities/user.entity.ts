import type { EmploymentType, Role } from '@repo/types';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  JoinTable,
  ManyToMany,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { DepartmentEntity } from './department.entity';
import { SessionEntity } from './session.entity';

export type UserStatus = 'ACTIVE' | 'SUSPENDED' | 'PENDING';

/** V2 columns of `users` only (SPEC §1.1). Dead V1 columns stay in the table, unmapped. */
@Entity({ name: 'users' })
export class UserEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 30, unique: true })
  employeeCode!: string;

  /** Integration only (`employee.employeeId`); never shown or edited by V2. */
  @Column({ type: 'varchar', length: 30, nullable: true, update: false })
  employeeId!: string | null;

  @Column({ type: 'varchar', length: 255, unique: true })
  email!: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  passwordHash!: string | null;

  @Column({ type: 'varchar', length: 255, unique: true, nullable: true })
  googleSub!: string | null;

  @Column({ type: 'varchar', length: 100 })
  firstName!: string;

  @Column({ type: 'varchar', length: 100 })
  lastName!: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone!: string | null;

  @Column({ type: 'date' })
  joinedOn!: string;

  @Column({ type: 'varchar', length: 20, default: 'EMPLOYEE' })
  role!: Role;

  @Column({ type: 'varchar', length: 20, default: 'ACTIVE' })
  status!: UserStatus;

  @Column({ type: 'boolean', default: false })
  isSystemAccount!: boolean;

  @Column({ type: 'varchar', length: 12, default: 'FULL_TIME' })
  employmentType!: EmploymentType;

  @Column({ type: 'date' })
  employmentTypeSince!: string;

  @Column({ type: 'date', nullable: true })
  trialEndsOn!: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  jobTitle!: string | null;

  @Column({ type: 'uuid', nullable: true })
  departmentId!: string | null;

  @Column({ type: 'uuid', nullable: true })
  avatarFileId!: string | null;

  /** Other departments this person works in, besides the main one. */
  @ManyToMany(() => DepartmentEntity)
  @JoinTable({
    name: 'user_departments',
    joinColumn: { name: 'user_id' },
    inverseJoinColumn: { name: 'department_id' },
  })
  otherDepartments?: DepartmentEntity[];

  /** What colleagues call this person; shown instead of the full name. */
  @Column({ type: 'varchar', length: 60, nullable: true })
  nickname!: string | null;

  /** A new employee who has not finished the first day items; the HRMS stays closed for them. */
  @Column({ type: 'boolean', default: false })
  firstDayLock!: boolean;

  /** Offboarding: sign-in stops after this day. */
  @Column({ type: 'date', nullable: true })
  lastWorkingDay!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  offboardNote!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  offboardedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  offboardedById!: string | null;

  @Column({ type: 'boolean', default: false })
  mustChangePassword!: boolean;

  @Column({ type: 'int', default: 0 })
  failedLoginAttempts!: number;

  @Column({ type: 'timestamptz', nullable: true })
  lockedUntil!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastLoginAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  @ManyToOne(() => DepartmentEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'department_id' })
  department?: DepartmentEntity | null;

  @OneToMany(() => SessionEntity, (session) => session.user)
  sessions?: SessionEntity[];
}

export type User = UserEntity;
