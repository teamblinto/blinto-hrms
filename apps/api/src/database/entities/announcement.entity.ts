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

import {
  ANNOUNCEMENT_CATEGORY_VALUES,
  AnnouncementCategory,
  AUDIENCE_SCOPE_VALUES,
  AudienceScope,
} from '../enums';
import { DepartmentEntity } from './department.entity';
import { UserEntity } from './user.entity';

/**
 * Broadcast messages, as composed in the "Broadcast Announcement" dialog.
 *
 * The screen shows a Draft / Scheduled / Live status, but that status is *not* stored:
 * `publishAt` alone decides it, and the reading is taken at query time.
 *
 *   publishAt IS NULL  -> draft
 *   publishAt > now()  -> scheduled
 *   publishAt <= now() -> live
 *
 * A stored status would be wrong from the instant a scheduled release time passed until
 * something got round to correcting it, which would mean running a job whose only purpose
 * is to fix a column this database can already derive. "Broadcast Now" is simply
 * `publishAt = now()`.
 */
@Entity({ name: 'announcements' })
// The list is ordered by release time and filtered on it for everyone who is not a
// manager, so it is the column worth indexing.
@Index('idx_announcement_publish_at', ['publishAt'])
// Audience and department have to agree; see the same constraint on company events.
@Check(
  'chk_announcement_audience',
  '("audience_scope" = \'DEPARTMENT\' AND "department_id" IS NOT NULL) OR ("audience_scope" = \'ALL\' AND "department_id" IS NULL)',
)
export class AnnouncementEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 200 })
  title!: string;

  @Column({
    type: 'enum',
    enum: ANNOUNCEMENT_CATEGORY_VALUES,
    enumName: 'announcements_category_enum',
    default: AnnouncementCategory.GENERAL,
  })
  category!: AnnouncementCategory;

  /**
   * The message itself, as plain text.
   *
   * The formatting toolbar in the design is presentational -- no rich-text editor is
   * wired to it -- so nothing yet produces markup. Kept as `text` so that switching to
   * markdown or sanitised HTML later needs no migration, only a decision about how to
   * render it. The list's second line is truncated from this rather than stored
   * separately, which is what stops a summary drifting from the body it describes.
   */
  @Column({ type: 'text' })
  body!: string;

  @Column({
    type: 'enum',
    enum: AUDIENCE_SCOPE_VALUES,
    enumName: 'announcements_audience_scope_enum',
    default: AudienceScope.ALL,
  })
  audienceScope!: AudienceScope;

  @Column({ type: 'uuid', nullable: true })
  departmentId!: string | null;

  @ManyToOne(() => DepartmentEntity, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'department_id' })
  department?: DepartmentEntity | null;

  /** Null while it is a draft. In the future when scheduled, in the past once live. */
  @Column({ type: 'timestamptz', nullable: true })
  publishAt!: Date | null;

  /**
   * When the audience was notified that this went out.
   *
   * The status is derived from `publishAt` and needs nothing to run, but a notification
   * is a push: something has to be awake at the moment of release to send it. This is
   * what stops the sweep that does so from announcing the same item on every pass.
   */
  @Column({ type: 'timestamptz', nullable: true })
  notifiedAt!: Date | null;

  /**
   * Withdrawn rather than deleted. An announcement is something staff have already read,
   * so removing the row would erase the record of what the organisation told them.
   */
  @Column({ type: 'timestamptz', nullable: true })
  archivedAt!: Date | null;

  @Column({ type: 'uuid' })
  createdById!: string;

  @ManyToOne(() => UserEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: UserEntity;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
