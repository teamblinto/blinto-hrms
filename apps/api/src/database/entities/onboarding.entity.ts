import type { HrPhase, TaskKind } from '@repo/types';
import { Column, CreateDateColumn, Entity, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';

/** What finishing a task means; HR can add and rename types. */
@Entity({ name: 'onboarding_task_types' })
export class OnboardingTaskTypeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 40 })
  name!: string;

  @Column({ type: 'varchar', length: 4 })
  kind!: TaskKind;

  @Column({ type: 'int' })
  position!: number;
}

/** A checklist new employees get a copy of. Both matches empty = everyone else. */
@Entity({ name: 'onboarding_templates' })
export class OnboardingTemplateEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 60 })
  name!: string;

  @Column({ type: 'uuid', nullable: true })
  departmentId!: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  jobTitle!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}

@Entity({ name: 'onboarding_template_tasks' })
export class OnboardingTemplateTaskEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  templateId!: string;

  @Column({ type: 'uuid' })
  typeId!: string;

  @Column({ type: 'varchar', length: 100 })
  title!: string;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  note!: string | null;

  @Column({ type: 'varchar', length: 4, nullable: true })
  builtin!: 'TEAM' | null;

  /** Does not keep the HRMS locked, like the welcome cake. */
  @Column({ type: 'boolean', default: false })
  free!: boolean;

  @Column({ type: 'int', default: 0 })
  dueDays!: number;

  @Column({ type: 'int' })
  position!: number;
}

/** HR's own list: what HR prepares and explains. The general one always stays. */
@Entity({ name: 'hr_checklists' })
export class HrChecklistEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 60 })
  name!: string;

  @Column({ type: 'uuid', nullable: true })
  departmentId!: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  jobTitle!: string | null;

  @Column({ type: 'boolean', default: false })
  general!: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}

@Entity({ name: 'hr_checklist_items' })
export class HrChecklistItemEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  checklistId!: string;

  @Column({ type: 'varchar', length: 80 })
  title!: string;

  @Column({ type: 'smallint' })
  phase!: HrPhase;

  @Column({ type: 'int' })
  position!: number;
}

/** One new employee's onboarding. */
@Entity({ name: 'onboarding_records' })
export class OnboardingRecordEntity {
  @PrimaryColumn({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'uuid', nullable: true })
  templateId!: string | null;

  @Column({ type: 'varchar', length: 60 })
  templateName!: string;

  @Column({ type: 'date' })
  startsOn!: string;

  @Column({ type: 'uuid', nullable: true })
  hrChecklistId!: string | null;

  /** HR chose the list by hand, so changes to the matching rules leave it. */
  @Column({ type: 'boolean', default: false })
  hrPicked!: boolean;

  @Column({ type: 'uuid', nullable: true })
  createdById!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}

/** An employee's copy of a task; later template changes leave it alone. */
@Entity({ name: 'onboarding_tasks' })
export class OnboardingTaskEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'uuid' })
  typeId!: string;

  @Column({ type: 'varchar', length: 100 })
  title!: string;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  note!: string | null;

  @Column({ type: 'varchar', length: 4, nullable: true })
  builtin!: 'TEAM' | null;

  @Column({ type: 'boolean', default: false })
  free!: boolean;

  @Column({ type: 'date' })
  dueOn!: string;

  @Column({ type: 'int' })
  position!: number;

  @CreateDateColumn({ type: 'timestamptz' })
  givenAt!: Date;

  @Column({ type: 'uuid', nullable: true })
  givenById!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  doneAt!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  doneById!: string | null;

  @Column({ type: 'int', default: 0 })
  followUps!: number;

  @Column({ type: 'timestamptz', nullable: true })
  followedUpAt!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  followedUpById!: string | null;
}

@Entity({ name: 'onboarding_hr_items' })
export class OnboardingHrItemEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'uuid', nullable: true })
  sourceItemId!: string | null;

  @Column({ type: 'varchar', length: 80 })
  title!: string;

  @Column({ type: 'smallint' })
  phase!: HrPhase;

  @Column({ type: 'int' })
  position!: number;

  @Column({ type: 'timestamptz', nullable: true })
  doneAt!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  doneById!: string | null;
}
