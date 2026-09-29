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
// Only checkable when both are stated; an end with no start is measured against the release
// day, which the service checks because the database cannot see the timezone.
@Check(
  'chk_announcement_effective_order',
  '"effective_from" IS NULL OR "effective_until" IS NULL OR "effective_until" >= "effective_from"',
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
   * The first day this announcement is about. Null means the day it is released.
   *
   * What decides whether it is upcoming, current or past, and so whether the dashboard still
   * shows it. Separate from `publishAt` because the two answer different questions: "Office
   * closed on Friday", released on Monday, is about Friday. Most announcements are news on
   * the day they go out, which is why null -- the release day -- is the default rather than
   * a date every author has to type.
   */
  @Column({ type: 'date', nullable: true })
  effectiveFrom!: string | null;

  /** The last day it is about, for something that runs over several. Null means one day. */
  @Column({ type: 'date', nullable: true })
  effectiveUntil!: string | null;

  /**
   * When the announcement was claimed for the Telegram group, or null if it has not been.
   *
   * The claim is taken before sending, by an update that only succeeds while this is null,
   * so a release and a retry sweep arriving together cannot both post it. A transient
   * failure releases it again for the next sweep. Rows that existed before the group feed
   * were stamped by the migration, so switching the feed on does not replay the archive.
   */
  @Column({ type: 'timestamptz', nullable: true })
  telegramPostedAt!: Date | null;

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
