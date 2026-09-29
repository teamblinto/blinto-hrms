import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { AUDIENCE_SCOPE_VALUES, AudienceScope } from '../enums';
import { DepartmentEntity } from './department.entity';
import { UserEntity } from './user.entity';

/**
 * Company events: the one calendar layer that has no other home.
 *
 * The calendar in the design shows four kinds of entry, and three of them are already
 * owned elsewhere -- approved leave lives in `leave_requests`, public holidays in
 * `holidays`, and work anniversaries are computable from `users.joined_on`. Only meetings,
 * socials, and similar organisation-declared occasions need storing, so that is all this
 * table holds. Copying the other three here would mean re-syncing on every leave approval
 * and cancellation, and the copies would diverge the first time a sync failed.
 */
@Entity({ name: 'company_events' })
// The month view asks which events overlap a date range, so both bounds are indexed
// together rather than only the start.
@Index('idx_company_event_range', ['startDate', 'endDate'])
@Check('chk_company_event_date_order', '"end_date" >= "start_date"')
// A time range is optional -- an all-day event has neither bound -- but a half-specified
// one is meaningless, and an end before a start is always a mistake.
@Check(
  'chk_company_event_time_order',
  '("start_time" IS NULL AND "end_time" IS NULL) OR ("start_time" IS NOT NULL AND "end_time" IS NOT NULL AND "end_time" > "start_time")',
)
// Audience and department have to agree: departmental scope needs a department, and
// organisation-wide scope must not carry one that the interface would then ignore.
@Check(
  'chk_company_event_audience',
  '("visibility_scope" = \'DEPARTMENT\' AND "department_id" IS NOT NULL) OR ("visibility_scope" = \'ALL\' AND "department_id" IS NULL)',
)
export class CompanyEventEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 200 })
  title!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'date' })
  startDate!: string;

  /**
   * Always set, equal to `startDate` for a single-day event.
   *
   * Not nullable on purpose: the month query is an overlap test, and a nullable end would
   * force `coalesce(end_date, start_date)` into the predicate, which cannot use the
   * index. Writing the start date twice costs nothing and keeps the query sargable.
   */
  @Column({ type: 'date' })
  endDate!: string;

  /** Null on both time columns means an all-day event. */
  @Column({ type: 'time', nullable: true })
  startTime!: string | null;

  @Column({ type: 'time', nullable: true })
  endTime!: string | null;

  /** Free text, because the design's example is a meeting link rather than a place. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  location!: string | null;

  @Column({
    type: 'enum',
    enum: AUDIENCE_SCOPE_VALUES,
    enumName: 'company_events_visibility_scope_enum',
    default: AudienceScope.ALL,
  })
  visibilityScope!: AudienceScope;

  @Column({ type: 'uuid', nullable: true })
  departmentId!: string | null;

  @ManyToOne(() => DepartmentEntity, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'department_id' })
  department?: DepartmentEntity | null;

  @Column({ type: 'uuid' })
  createdById!: string;

  @ManyToOne(() => UserEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: UserEntity;

  /**
   * Cancelled rather than deleted, so that an event people already saw on the calendar
   * leaves a trace of having existed instead of vanishing without explanation.
   */
  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  /**
   * When the event was claimed for the Telegram group, or null if it has not been. The same
   * claim-before-send guard as an announcement's; events that existed before the group feed
   * were stamped by the migration.
   */
  @Column({ type: 'timestamptz', nullable: true })
  telegramPostedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
